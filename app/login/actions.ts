"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { cleanCode, cleanEmail, CODE_MINUTES } from "@/lib/crew-signin/rules";
import { codeAttempt, sendPasswordReset, sendSigninCode } from "@/lib/crew-signin/server";
import { safeNext } from "@/lib/safe-next";
import { signinSiteUrl } from "@/lib/site-url";

// Crew sign-in by email. The office uses the Google button; these are for
// crew, whose addresses are their own. Nothing here says whether an address
// is on the crew list: a stranger typing addresses learns nothing.

export type SigninState = { ok: boolean; message: string; step?: "code"; email?: string } | null;

const NOT_ON = "Email sign-in is not switched on yet. Please tell the office.";

export async function signInWithPassword(_prev: SigninState, form: FormData): Promise<SigninState> {
  const email = cleanEmail(form.get("email"));
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { ok: false, message: "Enter your email and password." };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "email_provider_disabled") return { ok: false, message: NOT_ON };
    return { ok: false, message: "That email and password did not match. Try again, or use Forgot password.", email };
  }
  redirect(safeNext(form.get("next")));
}

export async function emailCode(_prev: SigninState, form: FormData): Promise<SigninState> {
  const email = cleanEmail(form.get("email"));
  if (!email) return { ok: false, message: "Enter your email address." };
  try {
    await sendSigninCode(email);
  } catch {
    // Said the same way as a success, so the page gives nothing away.
  }
  return {
    ok: true,
    step: "code",
    email,
    message: `If ${email} is on the crew list, a code is on its way. It works for ${CODE_MINUTES} minutes. No email after a minute or two? Check the address, then ask again.`,
  };
}

export async function checkCode(_prev: SigninState, form: FormData): Promise<SigninState> {
  const email = cleanEmail(form.get("email"));
  const code = cleanCode(form.get("code"));
  const again = "That code did not work. Check it, or ask for a new one.";
  if (!email) return { ok: false, message: "Enter your email address." };
  if (!code) return { ok: false, step: "code", email, message: "Enter the code from the email." };
  const attempt = await codeAttempt(email).catch(() => null);
  if (!attempt) return { ok: false, step: "code", email, message: again };
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
  await attempt.record(!error).catch(() => {});
  if (error) return { ok: false, step: "code", email, message: again };
  redirect(safeNext(form.get("next")));
}

export async function emailReset(_prev: SigninState, form: FormData): Promise<SigninState> {
  const email = cleanEmail(form.get("email"));
  if (!email) return { ok: false, message: "Enter your email address." };
  try {
    await sendPasswordReset(email, signinSiteUrl(await headers()));
  } catch {
    // As above.
  }
  return { ok: true, email, message: `If ${email} is on the crew list, a link to choose a new password is on its way.` };
}
