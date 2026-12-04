import type { Metadata } from "next";
import Link from "next/link";
import { peekSigninLink } from "@/lib/crew-signin/server";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "Choose a password", robots: { index: false } };

// Where a crew member's invite or password reset link lands. Opening the page
// changes nothing; the link is used when they save a password.
export default async function WelcomePage({ params }: PageProps<"/welcome/[token]">) {
  const { token } = await params;
  const link = await peekSigninLink(token).catch(() => null);

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Photo Day Platform</p>
        {link ? (
          <>
            <h1 className="mt-2 font-display text-4xl font-semibold uppercase">
              {link.kind === "invite" ? `Welcome${link.firstName ? `, ${link.firstName}` : ""}` : "New password"}
            </h1>
            <p className="mt-2 text-sm text-muted">
              Choose a password for <span className="text-text">{link.email}</span>. You will sign in with this email and password from now on.
            </p>
            <PasswordForm token={token} email={link.email} />
          </>
        ) : (
          <>
            <h1 className="mt-2 font-display text-4xl font-semibold uppercase">Link expired</h1>
            <p className="mt-2 text-sm text-muted">
              This link has been used or has run out. If you already chose a password, sign in with it. Otherwise use Forgot password on the
              sign-in page, or ask the office to send a new invite.
            </p>
            <Link href="/login" className="mt-6 inline-block rounded-lg border border-line px-4 py-2 text-sm hover:bg-surface-2">
              Go to sign in
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
