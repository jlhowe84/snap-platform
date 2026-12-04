"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { passwordProblem } from "@/lib/crew-signin/rules";
import { redeemSigninLink } from "@/lib/crew-signin/server";

export type WelcomeState = { ok: boolean; message: string } | null;

// The crew member chose a password on their invite or reset link. The link is
// only read here, when they press the button, so a mail scanner that opens
// links does not use it up.
export async function choosePassword(token: string, _prev: WelcomeState, form: FormData): Promise<WelcomeState> {
  const password = String(form.get("password") ?? "");
  const problem = passwordProblem(password, String(form.get("again") ?? ""));
  if (problem) return { ok: false, message: problem };

  const done = await redeemSigninLink(token, password).catch(() => null);
  if (!done) return { ok: false, message: "This link no longer works. Ask the office for a new invite, or use Forgot password on the sign-in page." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: done.email, password });
  if (error) redirect("/login?set=1");
  redirect("/");
}
