import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill, cx } from "@/components/ui";
import { cookies } from "next/headers";
import { SUPPORT_KINDS, SUPPORT_KIND_COOKIE, SUPPORT_ROLES, SUPPORT_STATUS_LABEL, SUPPORT_STATUS_TONE, SUPPORT_VIEWS, supportHref, supportKind, supportView } from "@/lib/support/labels";
import { RememberKind } from "./remember-kind";
import { messagePreview, searchTerm, waitingSince } from "@/lib/support/preview";
import { CheckMail } from "./check-mail";

export const metadata: Metadata = { title: "Support" };
// Checking for mail reads the mailbox a day at a time.
export const maxDuration = 60;

export default async function SupportPage({ searchParams }: PageProps<"/support">) {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const sp = await searchParams;
  const view = supportView(typeof sp.view === "string" ? sp.view : undefined);
  // Two desks: customer support and planning mail. Support opens on the one this person used last.
  const kind = supportKind(typeof sp.kind === "string" ? sp.kind : undefined, (await cookies()).get(SUPPORT_KIND_COOKIE)?.value);
  const planning = kind === "planning";
  const term = searchTerm(typeof sp.q === "string" ? sp.q : undefined);
  const supabase = await createClient();

  let q = supabase
    .from("support_conversations")
    .select("id, subject, customer_name, customer_email, status, category, sentiment, kind, assignee_id, last_message_at, last_inbound_at, organizations(name), jobs(name)")
    .is("blocked_at", null)
    .order("last_message_at", { ascending: !term && view.key !== "closed", nullsFirst: false })
    .limit(100);
  if (term) {
    // A search looks through every list, closed ones included.
    q = q.or(`subject.ilike.%${term}%,customer_name.ilike.%${term}%,customer_email.ilike.%${term}%`);
  } else {
    q = q.eq("kind", kind).in("status", [...view.statuses]);
    if (view.key === "mine") q = q.eq("assignee_id", viewer.id);
    if (view.key === "unassigned") q = q.is("assignee_id", null);
  }

  // How many conversations sit in each list, shown beside its name.
  const countFor = (v: (typeof SUPPORT_VIEWS)[number]) => {
    let c = supabase.from("support_conversations").select("id", { count: "exact", head: true }).eq("kind", kind).is("blocked_at", null).in("status", [...v.statuses]);
    if (v.key === "mine") c = c.eq("assignee_id", viewer.id);
    if (v.key === "unassigned") c = c.is("assignee_id", null);
    return c;
  };
  // How many wait on a reply at each desk, shown on the switch between them.
  const deskNeeds = (k: string) =>
    supabase.from("support_conversations").select("id", { count: "exact", head: true }).eq("kind", k).in("status", ["new", "open"]);
  const [{ data: rows }, { data: people }, { count: customerNeeds }, { count: planningNeeds }, ...counts] = await Promise.all([
    q,
    supabase.from("profiles").select("id, full_name"),
    deskNeeds("customer"),
    deskNeeds("planning"),
    ...SUPPORT_VIEWS.map(countFor),
  ]);
  const countOf = new Map(SUPPORT_VIEWS.map((v, i) => [v.key, counts[i]?.count ?? 0]));
  const needs = countOf.get("needs") ?? 0;
  // The opening of each customer's latest message, so rows with the same
  // subject can be told apart without opening them.
  const lastIn = [...new Set((rows ?? []).map((r) => r.last_inbound_at).filter((x): x is string => !!x))];
  const rowIds = (rows ?? []).map((r) => r.id);
  const [{ data: latest }, { data: asked }] = await Promise.all([
    lastIn.length
      ? supabase.from("support_messages").select("conversation_id, body_text").eq("direction", "in").in("conversation_id", rowIds).in("sent_at", lastIn)
      : Promise.resolve({ data: [] as { conversation_id: string; body_text: string }[] }),
    // Notes left for a teammate that nobody has answered yet.
    rowIds.length
      ? supabase.from("support_messages").select("conversation_id, for_profile_id").in("conversation_id", rowIds).not("for_profile_id", "is", null).is("answered_at", null)
      : Promise.resolve({ data: [] as { conversation_id: string; for_profile_id: string | null }[] }),
  ]);
  const waitingOn = new Map<string, Set<string>>();
  for (const m of asked ?? []) {
    if (!m.for_profile_id) continue;
    waitingOn.set(m.conversation_id, (waitingOn.get(m.conversation_id) ?? new Set()).add(m.for_profile_id));
  }
  const preview = new Map((latest ?? []).map((m) => [m.conversation_id, messagePreview(m.body_text)]));
  const now = new Date();
  const nameOf = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone: viewer.timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });

  return (
    <>
      <RememberKind kind={kind} />
      <PageHeader eyebrow={planning ? "Leagues · Planning mail" : "Customers · Support"} title={needs ? `${needs} need a reply` : "All answered"}>
        {planning && (
          <Link href="/support/new" className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink hover:brightness-110">
            New email
          </Link>
        )}
        <Link href="/support/reports" className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent">
          Reports
        </Link>
        <Link href="/support/replies" className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent">
          Saved replies
        </Link>
        <Link href="/support/blocked" className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent">
          Blocked
        </Link>
        <CheckMail />
      </PageHeader>

      <nav className="mb-4 inline-flex rounded-lg border border-line p-1" aria-label="Desk">
        {SUPPORT_KINDS.map((k) => {
          const waiting = (k.key === "planning" ? planningNeeds : customerNeeds) ?? 0;
          return (
            <Link
              key={k.key}
              href={supportHref(k.key)}
              aria-current={k.key === kind ? "page" : undefined}
              className={cx("rounded-md px-4 py-2 text-sm font-semibold", k.key === kind ? "bg-accent text-accent-ink" : "text-muted hover:text-accent")}
            >
              {k.label}
              {waiting > 0 && <span className="ml-1.5 tabular-nums opacity-80">({waiting})</span>}
            </Link>
          );
        })}
      </nav>

      <form action="/support" className="mb-4 flex gap-2">
        <input type="hidden" name="kind" value={kind} />
        <input
          type="search"
          name="q"
          defaultValue={term}
          placeholder="Search by name, email or subject"
          aria-label="Search support conversations"
          className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2.5 text-base focus:border-accent focus:outline-none"
        />
        <button className="rounded-lg border border-line px-4 py-2.5 text-sm font-semibold hover:border-accent hover:text-accent">Search</button>
      </form>
      {term && (
        <p className="mb-4 text-sm text-muted">
          {rows?.length ?? 0} found for &ldquo;{term}&rdquo; across every list, planning and customer support.{" "}
          <Link href={supportHref(kind)} className="text-accent hover:underline">Clear search</Link>
        </p>
      )}

      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Lists">
        {SUPPORT_VIEWS.map((v) => (
          <Link
            key={v.key}
            href={supportHref(kind, v.key)}
            aria-current={!term && v.key === view.key ? "page" : undefined}
            className={cx(
              "rounded-lg border px-3 py-1.5 text-sm font-medium",
              !term && v.key === view.key ? "border-accent bg-accent text-accent-ink" : "border-line text-muted hover:border-accent hover:text-accent",
            )}
          >
            {v.label} <span className="tabular-nums opacity-80">({countOf.get(v.key) ?? 0})</span>
          </Link>
        ))}
      </nav>

      <Card>
        {rows?.length ? (
          <ul className="divide-y divide-line">
            {rows.map((c) => {
              const league = (c.organizations as { name: string } | null)?.name;
              const job = (c.jobs as { name: string } | null)?.name;
              const waits = c.status === "new" || c.status === "open" ? waitingSince(c.last_inbound_at, now) : null;
              // Planning mail has no reply-time target, so its wait is shown without a warning color.
              const waitTone = c.kind === "planning" ? null : waits?.tone;
              const first = preview.get(c.id);
              return (
                <li key={c.id}>
                  <Link href={`/support/${c.id}`} className="flex flex-wrap items-start justify-between gap-3 py-3 hover:text-accent">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm">
                        <Pill tone={SUPPORT_STATUS_TONE[c.status]}>{SUPPORT_STATUS_LABEL[c.status]}</Pill>
                        {term && <Pill tone="muted">{c.kind === "planning" ? "Planning" : "Customer"}</Pill>}
                        {c.sentiment === "upset" && <Pill tone="risk">Upset</Pill>}
                        {[...(waitingOn.get(c.id) ?? [])].map((pid) => (
                          <Pill key={pid} tone="warn">Waiting on {pid === viewer.id ? "you" : (nameOf.get(pid) ?? "a teammate")}</Pill>
                        ))}
                        <span className="truncate font-medium">{c.subject}</span>
                      </p>
                      <p className="mt-0.5 text-sm text-muted">
                        {c.customer_name ?? c.customer_email ?? "Unknown sender"}
                        {league ? ` · ${league}` : ""}
                        {c.kind === "planning" && job ? ` · ${job}` : ""}
                        {c.category ? ` · ${c.category}` : ""}
                      </p>
                      {first && <p className="mt-0.5 line-clamp-2 text-sm text-muted/80">{first}</p>}
                    </div>
                    <div className="text-right text-xs text-muted">
                      {waits && (
                        <p className={cx("font-semibold", waitTone === "risk" ? "text-risk" : waitTone === "warn" ? "text-warn" : "")}>{waits.label}</p>
                      )}
                      <p>{c.last_message_at ? when.format(new Date(c.last_message_at)) : ""}</p>
                      <p>{c.assignee_id ? (nameOf.get(c.assignee_id) ?? "Assigned") : "Unassigned"}</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>{term ? "No conversation matches that search." : view.key === "needs" ? "Nothing is waiting on a reply." : "Nothing in this list."}</Empty>
        )}
      </Card>
    </>
  );
}
