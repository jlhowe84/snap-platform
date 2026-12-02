import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { SUPPORT_ROLES } from "@/lib/support/labels";
import { unblockSender } from "../actions";

export const metadata: Metadata = { title: "Blocked senders" };

export default async function BlockedSendersPage({ searchParams }: PageProps<"/support/blocked">) {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const done = (await searchParams).done === "1";
  const supabase = await createClient();
  const [{ data: blocks }, { data: people }] = await Promise.all([
    supabase.from("support_blocked_senders").select("id, kind, value, blocked_by, blocked_at, hidden_count").order("blocked_at", { ascending: false }),
    supabase.from("profiles").select("id, full_name"),
  ]);
  const nameOf = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  const when = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, month: "short", day: "numeric", year: "numeric" });

  return (
    <>
      <PageHeader eyebrow="Customers · Support" title="Blocked senders">
        <Link href="/support" className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent">
          Back to the desk
        </Link>
      </PageHeader>
      {done && (
        <p role="status" className="mb-4 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm">
          Blocked. Their mail will no longer be brought in. Unblock below if that was a mistake.
        </p>
      )}
      <Card>
        <p className="mb-3 text-sm text-muted">
          Mail from these senders stays in the Gmail mailbox and is not brought into the platform. Their earlier conversations are closed and
          hidden. Block a sender from the &ldquo;Who wrote&rdquo; card on a conversation. Unblocking brings the hidden conversations back, closed.
          Mail they sent while blocked is not brought in afterwards; it is still in Gmail.
        </p>
        {blocks?.length ? (
          <ul className="divide-y divide-line text-sm">
            {blocks.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium [overflow-wrap:anywhere]">{b.kind === "domain" ? `Everyone at ${b.value}` : b.value}</p>
                  <p className="text-xs text-muted">
                    Blocked {when.format(new Date(b.blocked_at))}
                    {b.blocked_by && nameOf.get(b.blocked_by) ? ` by ${nameOf.get(b.blocked_by)}` : ""}
                    {` · ${b.hidden_count} ${b.hidden_count === 1 ? "conversation" : "conversations"} hidden`}
                  </p>
                </div>
                <form action={unblockSender.bind(null, b.id)}>
                  <SubmitButton className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent">Unblock</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No sender is blocked.</Empty>
        )}
      </Card>
    </>
  );
}
