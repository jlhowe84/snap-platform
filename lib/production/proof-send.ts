import "server-only";

import { firstName } from "@/lib/clock/drafts";
import { formatDate } from "@/lib/dates";
import { sendPlanningEmail } from "@/lib/mail/compose";
import { isPlainAddress } from "@/lib/mail/mime";
import { renderMessage } from "@/lib/messages/catalog";
import { savedMessages } from "@/lib/messages/server";
import { hashPortalToken, looksLikePortalToken, newPortalToken } from "@/lib/portal/token";
import { createAdminClient } from "@/lib/supabase/admin";
import { COMP_IMAGE_BUCKET, filesOf, teamsFromGallery } from "./comp-board";
import { proofCopy } from "./proof-image";
import {
  daysSetting,
  PROOF_LINK_DAYS,
  PROOF_LINK_DAYS_SETTING,
  PROOF_MAX_ITEMS,
  proofCanAnswer,
  proofCanView,
  teamList,
  type ProofAnswer,
  type ProofRequest,
  type ProofRosterName,
} from "./proofs";
import type { z } from "zod";

// Sending a composite proof, and what its link opens. The server does all of
// it with the service role: the sender's desk role is checked by the action
// that calls sendCompProof, and the recipient has no account at all, only the
// link. A link opens its own proof and nothing else.

type Admin = ReturnType<typeof createAdminClient>;

export type ProofSendResult = { ok: true; testMode: boolean; sentTo: string; teams: number } | { ok: false; message: string };

const key = (s: string) => s.trim().toLowerCase();

/** The names of each team as Captura has them now; an empty map when Captura cannot be read. */
async function rosters(companyId: string, galleryId: string | null | undefined): Promise<Map<string, ProofRosterName[]>> {
  const out = new Map<string, ProofRosterName[]>();
  if (!galleryId) return out;
  try {
    const { createCapturaClient, loadCapturaCredentials } = await import("@/lib/captura/client");
    const creds = await loadCapturaCredentials(companyId);
    if (!creds) return out;
    for (const t of teamsFromGallery(await createCapturaClient(creds).getGallery(galleryId))) {
      const people = t.roster.map((p) => ({ name: p.name, type: p.type })).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "player" ? -1 : 1));
      out.set(key(t.name), people.slice(0, 200));
    }
  } catch {
    // The proof still goes, without the names beside the picture.
  }
  return out;
}

async function removeProof(admin: Admin, companyId: string, proofId: string, paths: string[]) {
  if (paths.length) await admin.storage.from(COMP_IMAGE_BUCKET).remove(paths);
  await admin.from("comp_proofs").delete().eq("id", proofId).eq("company_id", companyId);
}

export async function sendCompProof(input: {
  companyId: string;
  authorId: string;
  jobId: string;
  request: z.infer<typeof ProofRequest>;
  /** The live site, where the link opens. */
  baseUrl: string;
}): Promise<ProofSendResult> {
  const { email, name, message } = input.request;
  if (!isPlainAddress(email)) return { ok: false, message: "That is not an email address." };
  const admin = createAdminClient();
  const [{ data: job }, { data: teams }, { data: pictures }, { data: settings }, { data: author }, { data: company }, saved] = await Promise.all([
    admin.from("jobs").select("id, name, organizations(name), job_links(captura_gallery_id)").eq("id", input.jobId).eq("company_id", input.companyId).maybeSingle(),
    admin.from("job_comp_teams").select("id, name, files").eq("job_id", input.jobId).eq("company_id", input.companyId).in("id", input.request.teams),
    admin.from("job_comp_images").select("name, path").eq("job_id", input.jobId).eq("company_id", input.companyId).limit(5000),
    admin.from("settings").select("key, value").eq("company_id", input.companyId).eq("key", PROOF_LINK_DAYS_SETTING),
    admin.from("profiles").select("full_name").eq("id", input.authorId).eq("company_id", input.companyId).maybeSingle(),
    admin.from("companies").select("name").eq("id", input.companyId).maybeSingle(),
    savedMessages(admin, input.companyId),
  ]);
  if (!job) return { ok: false, message: "That job was not found." };

  const pathOf = new Map((pictures ?? []).map((p) => [p.name, p.path]));
  const ordered = [...(teams ?? [])].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }));
  const wanted = ordered.flatMap((t) => filesOf(t.files).filter((f) => pathOf.has(f.name)).map((f) => ({ team: t, file: f.name, from: pathOf.get(f.name)! })));
  if (wanted.length === 0) return { ok: false, message: "None of the teams picked has a composite picture on the board yet." };
  if (wanted.length > PROOF_MAX_ITEMS) return { ok: false, message: `A proof holds ${PROOF_MAX_ITEMS} composites at most. Send the rest in a second proof.` };

  const links = Array.isArray(job.job_links) ? job.job_links[0] : job.job_links;
  const names = await rosters(input.companyId, links?.captura_gallery_id);

  const { token, hash } = newPortalToken();
  const days = daysSetting(settings?.[0]?.value, PROOF_LINK_DAYS, 90);
  const expires = new Date(Date.now() + days * 86_400_000);
  const { data: proof, error } = await admin
    .from("comp_proofs")
    .insert({ company_id: input.companyId, job_id: job.id, token_hash: hash, recipient_email: email, recipient_name: name || null, message: message || null, sent_by: input.authorId, expires_at: expires.toISOString() })
    .select("id")
    .single();
  if (error || !proof) return { ok: false, message: "The proof could not be made." };

  // Each composite gets its own watermarked copy; the board's picture is never what the link shows.
  const made: string[] = [];
  const items = [];
  for (const [position, w] of wanted.entries()) {
    const id = crypto.randomUUID();
    const path = `${input.companyId}/${job.id}/proofs/${proof.id}/${id}.jpg`;
    const { data: file } = await admin.storage.from(COMP_IMAGE_BUCKET).download(w.from);
    let copy: Buffer | null = null;
    try {
      copy = file ? await proofCopy(new Uint8Array(await file.arrayBuffer())) : null;
    } catch {
      copy = null;
    }
    const up = copy ? await admin.storage.from(COMP_IMAGE_BUCKET).upload(path, copy, { contentType: "image/jpeg", upsert: true }) : null;
    if (!copy || !up || up.error) {
      await removeProof(admin, input.companyId, proof.id, made);
      return { ok: false, message: `The proof copy of ${w.file} could not be made, so nothing was sent.` };
    }
    made.push(path);
    items.push({ id, company_id: input.companyId, proof_id: proof.id, job_id: job.id, team_id: w.team.id, team_name: w.team.name, file_name: w.file, path, position, roster: names.get(key(w.team.name)) ?? [] });
  }
  if ((await admin.from("comp_proof_items").insert(items)).error) {
    await removeProof(admin, input.companyId, proof.id, made);
    return { ok: false, message: "The proof could not be made." };
  }

  const org = (Array.isArray(job.organizations) ? job.organizations[0] : job.organizations) as { name: string } | null;
  const words = {
    contact: firstName(name) ?? "there",
    league: org?.name ?? job.name,
    teams: teamList(wanted.map((w) => w.team.name)),
    note: message,
    proof_link: `${input.baseUrl.replace(/\/+$/, "")}/proof/${token}`,
    link_expires: formatDate(expires.toISOString(), { weekday: true }),
    sender: firstName(author?.full_name) ?? "",
    company: company?.name ?? "",
  };
  const mail = renderMessage("proofs.send", words, saved);
  const result = await sendPlanningEmail({ companyId: input.companyId, authorId: input.authorId, jobId: job.id, to: [email], subject: mail.subject, body: mail.body });
  if (!result.ok && !result.sent) {
    // Nothing left, so the link was never handed to anyone: take it all back.
    await removeProof(admin, input.companyId, proof.id, made);
    return { ok: false, message: result.message };
  }
  await admin
    .from("comp_proofs")
    .update({ emailed_test: result.ok ? result.testMode : false, conversation_id: result.ok ? result.conversationId : null })
    .eq("id", proof.id)
    .eq("company_id", input.companyId);
  if (!result.ok) return { ok: false, message: result.message };
  return { ok: true, testMode: result.testMode, sentTo: email, teams: new Set(wanted.map((w) => w.team.id)).size };
}

const PROOF_COLUMNS = "id, company_id, job_id, recipient_name, message, sent_at, expires_at, revoked_at, first_opened_at, decision, decided_at, decision_note";

/** The proof a link opens, or null when the link is not one of ours. Says nothing about why. */
export async function proofByToken(token: string) {
  if (!looksLikePortalToken(token)) return null;
  const admin = createAdminClient();
  const { data: proof } = await admin.from("comp_proofs").select(PROOF_COLUMNS).eq("token_hash", hashPortalToken(token)).maybeSingle();
  return proof ? { admin, proof } : null;
}

/** Everything the proof page shows. Marks the proof opened. */
export async function loadProofPage(token: string) {
  const found = await proofByToken(token);
  if (!found) return null;
  const { admin, proof } = found;
  const [{ data: items }, { data: job }, { data: company }] = await Promise.all([
    admin.from("comp_proof_items").select("id, team_name, file_name, path, roster, note, position").eq("proof_id", proof.id).order("position"),
    admin.from("jobs").select("name, organizations(name)").eq("id", proof.job_id).maybeSingle(),
    admin.from("companies").select("name, slug").eq("id", proof.company_id).maybeSingle(),
  ]);
  if (proofCanView(proof)) {
    const now = new Date().toISOString();
    await admin.from("comp_proofs").update({ last_opened_at: now, ...(proof.first_opened_at ? {} : { first_opened_at: now }) }).eq("id", proof.id);
  }
  const org = (Array.isArray(job?.organizations) ? job?.organizations[0] : job?.organizations) as { name: string } | null | undefined;
  return { proof, items: items ?? [], league: org?.name ?? job?.name ?? "", company };
}

/** One proof picture's bytes, only while its link still shows pictures. */
export async function proofPicture(token: string, itemId: string): Promise<Blob | null> {
  const found = await proofByToken(token);
  if (!found || !proofCanView(found.proof)) return null;
  const { data: item } = await found.admin.from("comp_proof_items").select("path").eq("id", itemId).eq("proof_id", found.proof.id).maybeSingle();
  if (!item?.path) return null;
  const { data } = await found.admin.storage.from(COMP_IMAGE_BUCKET).download(item.path);
  return data ?? null;
}

/** Records the recipient's answer, once. */
export async function answerProof(token: string, answer: z.infer<typeof ProofAnswer>): Promise<{ ok: boolean; jobId?: string }> {
  const found = await proofByToken(token);
  if (!found || !proofCanAnswer(found.proof)) return { ok: false };
  const { admin, proof } = found;
  // Only while still unanswered, so two presses cannot both land.
  const { data: taken } = await admin
    .from("comp_proofs")
    .update({ decision: answer.decision, decided_at: new Date().toISOString(), decision_note: answer.note || null })
    .eq("id", proof.id)
    .is("decision", null)
    .is("revoked_at", null)
    .select("id");
  if (!taken?.length) return { ok: false };
  for (const [itemId, note] of Object.entries(answer.notes)) {
    if (note) await admin.from("comp_proof_items").update({ note }).eq("id", itemId).eq("proof_id", proof.id);
  }
  return { ok: true, jobId: proof.job_id };
}
