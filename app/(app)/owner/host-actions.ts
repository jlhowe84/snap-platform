"use server";

import { createHash } from "node:crypto";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { serverEnv } from "@/lib/env";
import { hostBriefResult, hostRefusal, hostTokenRequest, isHostPersona, DEFAULT_HOST_PERSONA, type HostBrief } from "@/lib/brief/host";

const NUANCE_API = "https://api.nuancelabs.ai";

export type HostStart = { ok: true; token: string } | { ok: false; message: string };

/**
 * Mints the one-call token for the brief host. Owner and admin only. The API
 * key stays on the server; the page gets a token that starts one call with
 * the settings fixed here. Nuance is told a hash of the person's id, never
 * their name or email.
 */
export async function startBriefHost(persona: string): Promise<HostStart> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const key = serverEnv().NUANCE_API_KEY;
  if (!key) return { ok: false, message: "The host is not connected yet. It needs NUANCE_API_KEY added in Vercel." };
  const endUserId = `u_${createHash("sha256").update(viewer.id).digest("hex").slice(0, 40)}`;
  try {
    const res = await fetch(`${NUANCE_API}/session-tokens`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(hostTokenRequest(isHostPersona(persona) ? persona : DEFAULT_HOST_PERSONA, endUserId)),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { code?: unknown; detail?: { code?: unknown } } | null;
      const code = typeof body?.code === "string" ? body.code : typeof body?.detail?.code === "string" ? body.detail.code : null;
      console.error("brief host: token refused", res.status, code);
      return { ok: false, message: hostRefusal(res.status, code) };
    }
    const data = (await res.json()) as { token?: unknown; warnings?: unknown };
    if (Array.isArray(data.warnings) && data.warnings.length) console.warn("brief host: token warnings", data.warnings);
    if (typeof data.token !== "string") return { ok: false, message: hostRefusal(502, null) };
    return { ok: true, token: data.token };
  } catch {
    return { ok: false, message: "Nuance did not answer. Try again in a minute." };
  }
}

/**
 * What the host's one tool returns: the newest saved brief and its saved
 * figures, read as the signed-in person so RLS decides. Nothing is gathered
 * fresh and nothing is written.
 */
export async function briefForHost(): Promise<HostBrief> {
  await requireStaff(ADMIN_ROLES);
  const supabase = await createClient();
  const { data } = await supabase
    .from("owner_briefs")
    .select("brief_date, headline, body, facts")
    .order("brief_date", { ascending: false })
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  return hostBriefResult(data ?? null);
}

export type HostCredits = { used: number; left: number } | null;

/**
 * Today's Nuance credits, so the owner can see what a call cost. Null when
 * it cannot be read; the host still works without it.
 */
export async function briefHostCredits(): Promise<HostCredits> {
  await requireStaff(ADMIN_ROLES);
  const key = serverEnv().NUANCE_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`${NUANCE_API}/usage`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { credits?: { used?: unknown }; available_credits?: unknown };
    const used = Number(data.credits?.used);
    const left = Number(data.available_credits);
    return Number.isFinite(used) && Number.isFinite(left) ? { used, left } : null;
  } catch {
    return null;
  }
}
