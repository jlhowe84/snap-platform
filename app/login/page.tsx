import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";
import { safeNext } from "@/lib/safe-next";
import { CrewSignin } from "./crew-signin";
import { BrandLogo } from "@/components/brand-logo";
import { GoogleButton } from "./google-button";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const failed = params.error === "signin";
  const passwordSet = params.set === "1";

  if (await getViewer()) redirect(next);

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8">
        <BrandLogo companyName={null} className="h-10" />
        <p className="mt-4 text-xs font-semibold uppercase tracking-[0.2em] text-muted">Photo Day Platform</p>
        <h1 className="mt-2 font-display text-4xl font-semibold uppercase">Sign in</h1>
        <p className="mt-2 text-sm text-muted">Office: use your work Google account.</p>
        {failed && (
          <p className="mt-4 rounded-lg border border-risk/40 p-3 text-sm text-risk">
            That sign-in did not go through. Please try again.
          </p>
        )}
        {passwordSet && (
          <p className="mt-4 rounded-lg border border-line p-3 text-sm">Your password is saved. Sign in with it below.</p>
        )}
        <div className="mt-6">
          <GoogleButton next={next} />
        </div>
        <div className="my-6 flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.2em] text-muted">
          <span className="h-px flex-1 bg-line" />
          Crew
          <span className="h-px flex-1 bg-line" />
        </div>
        <p className="mb-4 text-sm text-muted">Crew: use the email address the office has for you.</p>
        <CrewSignin next={next} />
      </div>
    </main>
  );
}
