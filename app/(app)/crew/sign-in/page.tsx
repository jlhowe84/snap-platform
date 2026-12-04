import type { Metadata } from "next";
import Link from "next/link";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader } from "@/components/ui";
import { formatDate, todayIn } from "@/lib/dates";
import { mailSettingsFrom } from "@/lib/mail/guard";
import { canInvite, signinStatus, SIGNIN_STATUS_LABEL } from "@/lib/crew-signin/rules";
import { InviteManyForm, type InviteRow } from "../sign-in-forms";

export const metadata: Metadata = { title: "Crew sign-in" };
// Invites go out one email at a time, so a full crew list takes a little while.
export const maxDuration = 120;

export default async function CrewSigninPage() {
  const viewer = await requireStaff(OFFICE_ROLES);
  const supabase = await createClient();
  const [{ data: crew }, { data: settings }] = await Promise.all([
    supabase
      .from("crew_members")
      .select("id, full_name, email, active, profile_id, login_invited_at, login_invite_test")
      .eq("active", true)
      .order("full_name"),
    supabase.from("settings").select("key, value").in("key", ["mail.test_mode", "mail.test_recipient"]),
  ]);
  const mail = mailSettingsFrom(settings ?? []);
  const all = crew ?? [];
  const day = (iso: string) => formatDate(todayIn(viewer.timeZone, new Date(iso)));

  const rows: InviteRow[] = all.filter(canInvite).map((c) => {
    const status = signinStatus(c);
    return {
      id: c.id,
      name: c.full_name,
      email: c.email ?? "",
      status: status === "not_invited" ? SIGNIN_STATUS_LABEL[status] : `${SIGNIN_STATUS_LABEL[status]} (${day(c.login_invited_at!)})`,
      // Ticked to start with: everyone who has not had a real invite yet.
      ticked: status !== "invited",
    };
  });
  const signedIn = all.filter((c) => signinStatus(c) === "signed_in");
  const noEmail = all.filter((c) => signinStatus(c) === "no_email");

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/crew" className="text-muted hover:text-text">Crew</Link>
      </p>
      <PageHeader eyebrow="People" title="Crew sign-in" />
      <p className="-mt-3 mb-6 max-w-2xl text-sm text-muted">
        Crew sign in with their own email address. An invite emails them a link to choose a password; the link works for 7 days. After that
        they sign in with their email and password, or ask the sign-in page to email them a code. Only people on this list can sign in.
      </p>
      {mail.testMode && (
        <p className="mb-6 max-w-2xl rounded-lg border border-warn/40 p-3 text-sm">
          Mail is in test mode, so every invite here goes to {mail.testRecipient ?? "the test address"} and not to the crew member. The links
          in those emails work, so you can try one yourself or forward it. Once someone is invited, a sign-in code or password reset they
          ask for goes to their own address.
        </p>
      )}

      <div className="space-y-4">
        <Card title={`Can be invited (${rows.length})`}>
          {rows.length ? <InviteManyForm rows={rows} /> : <Empty>Everyone active with an email has signed in.</Empty>}
        </Card>
        {noEmail.length > 0 && (
          <Card title={`No email on file (${noEmail.length})`}>
            <ul className="space-y-1 text-sm">
              {noEmail.map((c) => (
                <li key={c.id}>
                  <Link href={`/crew/${c.id}`} className="hover:text-accent">{c.full_name}</Link>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">Add an email on their record, then invite them.</p>
          </Card>
        )}
        <Card title={`Have signed in (${signedIn.length})`}>
          {signedIn.length ? (
            <ul className="space-y-1 text-sm">
              {signedIn.map((c) => (
                <li key={c.id}>
                  <Link href={`/crew/${c.id}`} className="hover:text-accent">{c.full_name}</Link>
                  <span className="text-muted"> · {c.email}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nobody yet.</Empty>
          )}
        </Card>
      </div>
    </>
  );
}
