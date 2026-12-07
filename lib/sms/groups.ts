import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { todayIn } from "@/lib/dates";
import { addDays } from "@/lib/makeups/schedule";
import { planGroup, smsSettingsFrom } from "./guard";
import { freeNumber, officeLine, replyBody } from "./group-text";
import { replyIntent } from "./keywords";
import { toUsMobile } from "./phone";
import {
  addPhone,
  closeConversation,
  createConversation,
  deleteConversation,
  joinAsCompany,
  removeParticipant,
  sayInConversation,
  serviceNumbers,
  twilioKeys,
  watchConversation,
} from "./twilio";

// The carrier side of a photo day's group text. The office starts, posts to
// and closes a group through database functions that check who they are and
// pick the crew (supabase/migrations/…_crew_group_texts.sql); the jobs here
// run as the server afterwards and record what happened. Every group passes
// the guard (lib/sms/guard.ts, planGroup): nothing opens while texts are off,
// and in test mode the group is the test numbers, never the crew.

type Admin = ReturnType<typeof createAdminClient>;
export type GroupResult = { ok: true; test: boolean; count: number } | { ok: false; reason: string };

/** How long after its photo day a group stays open. */
export const GROUP_OPEN_DAYS = 2;

async function fail(admin: Admin, groupId: string, reason: string): Promise<GroupResult> {
  await admin.from("text_groups").update({ status: "failed", note: reason, closed_at: new Date().toISOString() }).eq("id", groupId).eq("status", "pending");
  return { ok: false, reason };
}

/** Open a waiting group with the carrier and send its first message. */
export async function openGroup(companyId: string, groupId: string, webhookUrl: string, admin: Admin = createAdminClient()): Promise<GroupResult> {
  const [{ data: group }, { data: members }, { data: rows }] = await Promise.all([
    admin.from("text_groups").select("id, status, first_body, note, photo_days(date, jobs(name))").eq("company_id", companyId).eq("id", groupId).maybeSingle(),
    admin.from("text_group_members").select("id, name, phone").eq("group_id", groupId).order("name"),
    admin.from("settings").select("key, value").eq("company_id", companyId).like("key", "sms.%"),
  ]);
  if (!group || group.status !== "pending") return { ok: false, reason: "that group text is not waiting to open" };

  const keys = twilioKeys();
  const plan = planGroup(members ?? [], group.first_body, smsSettingsFrom(rows ?? []), keys !== null);
  if (!plan.send || !keys) return fail(admin, groupId, plan.send ? "the carrier keys are not set" : plan.reason);

  // Claim it, so two presses cannot open two groups.
  const { data: claimed } = await admin.from("text_groups").update({ note: "opening" }).eq("id", groupId).eq("status", "pending").is("note", null).select("id");
  if (!claimed?.length) return { ok: false, reason: "that group text is already being opened" };

  const pool = await serviceNumbers(keys);
  if (!pool.ok) return fail(admin, groupId, pool.error);
  if (!pool.numbers.length) return fail(admin, groupId, "the text service has no phone number");
  const { data: open } = await admin.from("text_groups").select("sender_phone, sent_to").eq("company_id", companyId).eq("status", "open");
  const from = freeNumber(pool.numbers, plan.phones, open ?? []);
  if (!from) {
    return fail(
      admin,
      groupId,
      "the same people are already in an open group text for another day, and a phone keeps one group per set of people on each company number. Close that group, or add another number to the text service",
    );
  }

  const day = group.photo_days;
  const made = await createConversation(keys, [day?.jobs?.name, day?.date].filter(Boolean).join(" ") || "Crew group");
  if (!made.ok) return fail(admin, groupId, made.error);
  const undo = async (reason: string) => {
    await deleteConversation(keys, made.sid);
    return fail(admin, groupId, reason);
  };

  const us = await joinAsCompany(keys, made.sid, from);
  if (!us.ok) return undo(us.error);
  const joined = new Map<string, string>();
  for (const phone of plan.phones) {
    const added = await addPhone(keys, made.sid, phone);
    if (!added.ok) return undo(added.error);
    joined.set(phone, added.sid);
  }
  // Replies are read through this. Without it the group would work on the
  // phones but the office would see nothing, so it counts as a failure.
  const watching = await watchConversation(keys, made.sid, webhookUrl);
  if (!watching.ok) return undo(watching.error);
  const first = await sayInConversation(keys, made.sid, plan.firstBody);
  if (!first.ok) return undo(first.error);

  const now = new Date().toISOString();
  await admin
    .from("text_groups")
    .update({ status: "open", provider_id: made.sid, sender_phone: from, sent_to: plan.phones, test: plan.test, opened_at: now, note: plan.test ? "sent to the test group" : null })
    .eq("id", groupId);
  if (!plan.test) {
    for (const m of members ?? []) {
      const sid = joined.get(m.phone);
      if (sid) await admin.from("text_group_members").update({ participant_id: sid }).eq("id", m.id);
    }
  }
  await admin.from("text_group_messages").insert({
    company_id: companyId,
    group_id: groupId,
    direction: "out",
    status: "sent",
    body: plan.firstBody,
    provider_id: first.sid,
    sent_at: now,
  });
  return { ok: true, test: plan.test, count: plan.phones.length };
}

export type GroupSendResult = { sent: number; failed: number };

/** Send what the office logged for an open group. */
export async function sendGroupMessages(companyId: string, ids: string[], admin: Admin = createAdminClient()): Promise<GroupSendResult> {
  const result: GroupSendResult = { sent: 0, failed: 0 };
  if (!ids.length) return result;
  const [{ data: messages }, { data: rows }] = await Promise.all([
    admin
      .from("text_group_messages")
      .select("id, body, author_name, text_groups!inner(status, provider_id)")
      .eq("company_id", companyId)
      .eq("direction", "out")
      .eq("status", "logged")
      .in("id", ids)
      .order("created_at"),
    admin.from("settings").select("key, value").eq("company_id", companyId).like("key", "sms.%"),
  ]);
  const keys = twilioKeys();
  const settings = smsSettingsFrom(rows ?? []);
  for (const m of messages ?? []) {
    // Claim the row first so two runs cannot both send it.
    const { data: claimed } = await admin.from("text_group_messages").update({ status: "failed", note: "sending" }).eq("id", m.id).eq("status", "logged").select("id");
    if (!claimed?.length) continue;
    const group = m.text_groups;
    const why = !settings.enabled ? "texts are off" : !keys ? "the carrier keys are not set" : group.status !== "open" || !group.provider_id ? "the group is not open" : null;
    const sent = why || !keys || !group.provider_id ? { ok: false as const, error: why ?? "not sent" } : await sayInConversation(keys, group.provider_id, officeLine(m.author_name, m.body));
    if (sent.ok) {
      await admin.from("text_group_messages").update({ status: "sent", provider_id: sent.sid, sent_at: new Date().toISOString(), note: null }).eq("id", m.id);
      result.sent++;
    } else {
      await admin.from("text_group_messages").update({ note: sent.error }).eq("id", m.id);
      result.failed++;
    }
  }
  return result;
}

/** Close a group with the carrier once the office (or the daily run) has closed it here. Says a last line first when given one. */
export async function closeGroupAtCarrier(companyId: string, groupId: string, lastLine?: string | null, admin: Admin = createAdminClient()): Promise<void> {
  const { data: group } = await admin.from("text_groups").select("id, status, provider_id").eq("company_id", companyId).eq("id", groupId).maybeSingle();
  const keys = twilioKeys();
  if (!group?.provider_id || group.status !== "closed" || !keys) return;
  if (lastLine) {
    const said = await sayInConversation(keys, group.provider_id, lastLine);
    if (said.ok) {
      await admin.from("text_group_messages").insert({
        company_id: companyId,
        group_id: groupId,
        direction: "out",
        status: "sent",
        body: lastLine,
        provider_id: said.sid,
        sent_at: new Date().toISOString(),
      });
    }
  }
  const closed = await closeConversation(keys, group.provider_id);
  if (!closed.ok) await admin.from("text_groups").update({ note: `closed here, but the carrier did not close it: ${closed.error}` }).eq("id", groupId);
}

/** The daily sweep: a group closes on its own a couple of days after its photo day. */
export async function closePastGroups(): Promise<number> {
  const admin = createAdminClient();
  const { data: companies } = await admin.from("companies").select("id, time_zone");
  let closed = 0;
  for (const c of companies ?? []) {
    const before = addDays(todayIn(c.time_zone), -GROUP_OPEN_DAYS);
    const { data: old } = await admin
      .from("text_groups")
      .select("id, photo_days!inner(date)")
      .eq("company_id", c.id)
      .eq("status", "open")
      .lt("photo_days.date", before);
    for (const g of old ?? []) {
      const { data: done } = await admin
        .from("text_groups")
        .update({ status: "closed", closed_at: new Date().toISOString(), note: "closed on its own after the photo day" })
        .eq("id", g.id)
        .eq("status", "open")
        .select("id");
      if (!done?.length) continue;
      await closeGroupAtCarrier(c.id, g.id, null, admin);
      closed++;
    }
  }
  return closed;
}

/**
 * A message someone in a group sent from their phone, as the carrier posts it.
 * It is kept for the office to read. A STOP-type reply from a crew member is
 * also their "no" to texts, and takes them out of the group.
 */
export async function receiveGroupMessage(params: Record<string, string>, admin: Admin = createAdminClient()): Promise<"kept" | "ignored"> {
  if (params.EventType !== "onMessageAdded" || !params.ConversationSid || !params.MessageSid) return "ignored";
  // What the platform said itself comes back here too.
  if ((params.Source ?? "").toUpperCase() !== "SMS") return "ignored";
  const from = toUsMobile(params.Author);
  if (!from) return "ignored";
  const { data: group } = await admin.from("text_groups").select("id, company_id, test, provider_id").eq("provider_id", params.ConversationSid).maybeSingle();
  if (!group) return "ignored";
  const { data: member } = group.test
    ? { data: null }
    : await admin.from("text_group_members").select("id, crew_member_id, name, participant_id").eq("group_id", group.id).eq("phone", from).maybeSingle();

  const { error } = await admin.from("text_group_messages").insert({
    company_id: group.company_id,
    group_id: group.id,
    direction: "in",
    status: "received",
    author_name: member?.name ?? (group.test ? "Test number" : null),
    from_phone: from,
    crew_member_id: member?.crew_member_id ?? null,
    body: replyBody(params.Body, !!params.Media && params.Media !== "[]"),
    provider_id: params.MessageSid,
  });
  // The carrier may post the same message twice; the second one is dropped.
  if (error) return "ignored";

  if (member?.crew_member_id && replyIntent(params.Body) === "stop") {
    const { data: latest } = await admin
      .from("sms_consents")
      .select("opted_in, phone")
      .eq("crew_member_id", member.crew_member_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latest?.opted_in && latest.phone === from) {
      await admin.from("sms_consents").insert({ company_id: group.company_id, crew_member_id: member.crew_member_id, phone: null, opted_in: false, source: "reply_stop", wording_version: "reply" });
    }
    await admin.from("text_group_members").update({ left_at: new Date().toISOString() }).eq("id", member.id).is("left_at", null);
    const keys = twilioKeys();
    if (keys && group.provider_id && member.participant_id) await removeParticipant(keys, group.provider_id, member.participant_id);
  }
  return "kept";
}
