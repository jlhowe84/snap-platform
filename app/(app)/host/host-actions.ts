"use server";

import { createHash } from "node:crypto";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { serverEnv } from "@/lib/env";
import { formatDate, todayIn } from "@/lib/dates";
import { HOST_TOOL_NAME, hostBriefResult, hostRefusal, hostTokenRequest, isHostPersona, DEFAULT_HOST_PERSONA } from "@/lib/brief/host";
import { runHostLookup } from "@/lib/brief/host-lookups";

const NUANCE_API = "https://api.nuancelabs.ai";

export type HostStart = { ok: true; token: string; today: string } | { ok: false; message: string };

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
    const today = todayIn(viewer.timeZone);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(new Date(`${today}T00:00:00Z`));
    return { ok: true, token: data.token, today: `${weekday}, ${formatDate(today)} (${today})` };
  } catch {
    return { ok: false, message: "Nuance did not answer. Try again in a minute." };
  }
}

/**
 * Answers one of the host's tool calls: the newest saved brief, or one of the
 * read-only lookups. Owner and admin only, read as the signed-in person so
 * RLS decides, and nothing is written. The result goes to Nuance to be
 * spoken, so the lookups leave out contact details and family names.
 */
export async function hostLookup(name: string, args: unknown): Promise<Record<string, unknown>> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const supabase = await createClient();
  if (name === HOST_TOOL_NAME) {
    const { data } = await supabase
      .from("owner_briefs")
      .select("brief_date, headline, body, facts")
      .order("brief_date", { ascending: false })
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    return { ...hostBriefResult(data ?? null) };
  }
  return runHostLookup(name, args, { supabase, today: todayIn(viewer.timeZone) });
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
