import { formatSize, readAttachments, showsInPlace } from "@/lib/support/files";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { Card, PageHeader, Pill, cx } from "@/components/ui";
import { SUPPORT_ROLES, SUPPORT_STATUS_LABEL, SUPPORT_STATUS_TONE, isSupportKind, supportHref } from "@/lib/support/labels";
import { markNoteAnswered, moveConversation, takeConversation } from "../actions";
import { labeledMailboxes } from "@/lib/gmail/labeled";
import { bodyPieces, linkSite } from "@/lib/support/display";
import { cleanHtml } from "@/lib/mail/rich";
import { categoriesFrom, isSentiment, SENTIMENT_LABEL } from "@/lib/support/file-read";
import { savedFrom } from "@/lib/mail/from";
import { NoteForm, ReplyForm, WorkForm } from "./work";
import { BlockSender } from "./block";
import { AttachJob } from "./job";
import { blockableDomain } from "@/lib/support/blocked";
import { SubmitButton } from "@/components/submit-button";
import { ADMIN_ROLES, hasAnyRole, requireStaff } from "@/lib/auth";
import { AddToTestSet } from "../../settings/test-set/add-case";

export const metadata: Metadata = { title: "Support conversation" };

// Drafting a reply waits on the model; give the server action room to finish.
export const maxDuration = 60;

export default async function ConversationPage({ params }: PageProps<"/support/[id]">) {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const supabase = await createClient();

  // Everything that needs only the address of the page is asked for at once.
  const [{ data: c }, { data: messages }, { data: people }, { data: settings }, { data: saved }, { data: me }, { count: caseCount }, { data: orders }] = await Promise.all([
    supabase
      .from("support_conversations")
      .select("id, subject, customer_name, customer_email, status, blocked_at, category, category_by, sentiment, order_numbers, file_status, assignee_id, mailbox, organization_id, job_id, kind, first_response_at, last_message_at, organizations(name), jobs(name)")
      .eq("id", id.data)
      .maybeSingle(),
    supabase
      .from("support_messages")
      .select("id, direction, gmail_message_id, from_name, from_address, to_addresses, body_text, author_id, sent_at, attachments, for_profile_id, task_id, answered_at, answered_by")
      .eq("conversation_id", id.data)
      .order("sent_at"),
    supabase.from("profiles").select("id, full_name, active, profile_roles(role)").order("full_name"),
    supabase.from("settings").select("key, value").in("key", ["support.categories", "mail.test_mode", "mail.mailboxes", "mail.label_mailboxes", "mail.from_planning"]),
    supabase.from("support_saved_replies").select("id, title, body").eq("active", true).order("title"),
    supabase.from("profiles").select("signature_html").eq("id", viewer.id).maybeSingle(),
    // Only an owner or admin can read the test set, so for anyone else this stays at none.
    supabase.from("eval_cases").select("id", { count: "exact", head: true }).eq("source_conversation_id", id.data),
    // Orders this conversation concerns: the numbers the customer wrote, and orders bought with their address.
    supabase.rpc("support_conversation_orders", { p_conversation: id.data }),
  ]);
  if (!c) notFound();
  // Cleaned again on the way out: what is stored is never trusted as it stands.
  const signature = me?.signature_html ? cleanHtml(me.signature_html) : "";
  const inTestSet = (caseCount ?? 0) > 0;

  // Previous and Next walk the "Needs a reply" list in its own order (longest
  // waiting first), so the desk can work down it without going back to the list.
  const neighbour = (older: boolean) => {
    const q = supabase.from("support_conversations").select("id").eq("kind", c.kind).in("status", ["new", "open"]).neq("id", c.id);
    if (!c.last_message_at) return Promise.resolve({ data: null });
    return (older ? q.lt("last_message_at", c.last_message_at) : q.gt("last_message_at", c.last_message_at))
      .order("last_message_at", { ascending: !older })
      .limit(1)
      .maybeSingle();
  };
  const step = "inline-flex min-h-12 items-center rounded-lg border border-line px-3 text-sm font-medium sm:min-h-9";

  // Earlier conversations with the same person, newest first.
  const earlierAsk = c.customer_email
    ? supabase
        .from("support_conversations")
        .select("id, subject, status, category, kind, last_message_at")
        .ilike("customer_email", c.customer_email.replace(/[\\%_]/g, "\\$&"))
        .neq("id", c.id)
        .is("blocked_at", null)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(6)
    : Promise.resolve({ data: null });
  const [{ data: prev }, { data: next }, { data: earlier }] = await Promise.all([neighbour(true), neighbour(false), earlierAsk]);

  const nameOf = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  const desk = (people ?? [])
    .filter((p) => p.active && (p.profile_roles as { role: string }[]).some((r) => (SUPPORT_ROLES as readonly string[]).includes(r.role)))
    .map((p) => ({ id: p.id, name: p.full_name ?? "Unnamed" }));
  const listed = settings?.find((r) => r.key === "support.categories")?.value;
  // Missing means on, the same rule the mail guard uses.
  const testMode = settings?.find((r) => r.key === "mail.test_mode")?.value !== false;
  const categories = categoriesFrom(listed);
  const unknownOrders = c.order_numbers.filter((n) => !(orders ?? []).some((o) => String(o.order_id) === n));
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const orderDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
  const wholeBoxes = settings?.find((r) => r.key === "mail.mailboxes")?.value;
  const viaLabel = labeledMailboxes(settings ?? [], Array.isArray(wholeBoxes) ? wholeBoxes.filter((x): x is string => typeof x === "string") : [])
    .find((l) => l.mailbox === c.mailbox.toLowerCase());
  const planningFrom = savedFrom(settings ?? [], "planning");
  // Notes left for a teammate that nobody has answered yet.
  const waitingOn = [...new Set((messages ?? []).filter((m) => m.for_profile_id && !m.answered_at).map((m) => nameOf.get(m.for_profile_id!) ?? "a teammate"))];
  const league = (c.organizations as { name: string } | null)?.name;
  const jobName = (c.jobs as { name: string } | null)?.name;
  const kind = isSupportKind(c.kind) ? c.kind : "customer";
  const planning = kind === "planning";
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone: viewer.timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });

  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link href={supportHref(kind)} className="text-muted hover:text-accent">← {planning ? "Planning mail" : "Customer support"}</Link>
        <nav aria-label="Conversations that need a reply" className="flex gap-2">
          {prev ? (
            <Link href={`/support/${prev.id}`} className={cx(step, "hover:border-accent hover:text-accent")}>← Previous</Link>
          ) : (
            <span aria-disabled className={cx(step, "text-muted opacity-50")}>← Previous</span>
          )}
          {next ? (
            <Link href={`/support/${next.id}`} className={cx(step, "hover:border-accent hover:text-accent")}>Next →</Link>
          ) : (
            <span aria-disabled className={cx(step, "text-muted opacity-50")}>Next →</span>
          )}
        </nav>
      </div>
      <PageHeader eyebrow={c.customer_name ?? c.customer_email ?? "Unknown sender"} title={c.subject}>
        <Pill tone={planning ? "info" : "muted"}>{planning ? "Planning" : "Customer support"}</Pill>
        <Pill tone={SUPPORT_STATUS_TONE[c.status]}>{SUPPORT_STATUS_LABEL[c.status]}</Pill>
      </PageHeader>

      {c.blocked_at && (
        <p className="mb-4 rounded-lg border border-risk/40 bg-risk/5 px-3 py-2 text-sm">
          This sender is blocked, so this conversation is hidden from the lists and reports.{" "}
          <Link href="/support/blocked" className="text-accent hover:underline">Blocked senders</Link>
        </p>
      )}
      {waitingOn.length > 0 && (
        <p className="mb-4 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-sm">
          Waiting on {waitingOn.join(" and ")} to answer a note below.
        </p>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          {(messages ?? []).map((m, i, all) => {
            const note = m.direction === "note";
            const ours = m.direction === "out";
            const forName = m.for_profile_id ? (nameOf.get(m.for_profile_id) ?? "a teammate") : null;
            const who = note
              ? `${(m.author_id && nameOf.get(m.author_id)) ?? "Staff"} · note${forName ? ` for ${forName}` : ""}`
              : (m.from_name ?? m.from_address ?? (ours ? "SNAP" : "Customer"));
            const body = m.body_text || "(no text)";
            const files = readAttachments(m.attachments);
            const pictures = files.filter((f) => f.type.startsWith("image/") && showsInPlace(f.type));
            const others = files.filter((f) => !pictures.includes(f));
            return (
              // Each message folds away. The newest two start open so a long
              // thread opens on what needs an answer.
              <details
                key={m.id}
                open={i >= all.length - 2 || files.length > 0 || (!!m.for_profile_id && !m.answered_at)}
                className={cx(
                  "group rounded-xl border",
                  note ? "border-warn/40 bg-warn/5" : ours ? "border-accent/40 bg-surface" : "border-line bg-surface",
                )}
              >
                <summary className="cursor-pointer list-none p-4 [&::-webkit-details-marker]:hidden">
                  <span className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted">
                    <span className="text-sm font-medium text-text">
                      <span aria-hidden className="mr-2 inline-block text-muted transition-transform group-open:rotate-90">›</span>
                      {who}
                      {!note && m.from_name && m.from_address ? <span className="font-normal text-muted"> · {m.from_address}</span> : null}
                    </span>
                    <span>
                      {files.length > 0 && <span className="mr-2 font-semibold text-text">{files.length} file{files.length === 1 ? "" : "s"}</span>}
                      {note ? "Staff only" : ours ? "Sent" : "Received"} · {when.format(new Date(m.sent_at))}
                    </span>
                  </span>
                  <span className="mt-1 block truncate pl-5 text-sm text-muted group-open:hidden">{body.replace(/\s+/g, " ").slice(0, 160)}</span>
                </summary>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere] px-4 pb-4 text-sm">
                  {bodyPieces(body).map((piece, n) =>
                    piece.href ? (
                      <a key={n} href={piece.href} target="_blank" rel="noopener noreferrer nofollow" title={`Opens ${linkSite(piece.href)}`} className="text-accent underline-offset-2 hover:underline">
                        {piece.text}
                      </a>
                    ) : (
                      piece.text
                    ),
                  )}
                </p>
                {note && m.for_profile_id && (
                  <div className="flex flex-wrap items-center gap-2 px-4 pb-3 text-xs">
                    {m.answered_at ? (
                      <Pill tone="ok">Answered{m.answered_by ? ` by ${nameOf.get(m.answered_by) ?? "a teammate"}` : ""}</Pill>
                    ) : (
                      <>
                        <Pill tone="warn">Waiting on {forName}</Pill>
                        <form action={markNoteAnswered.bind(null, c.id, m.id)}>
                          <button className="rounded-lg border border-line px-2.5 py-1 hover:border-accent hover:text-accent">Mark answered</button>
                        </form>
                      </>
                    )}
                    {m.task_id && (
                      <Link href="/tasks?view=all" className="text-muted underline-offset-2 hover:text-accent hover:underline">
                        {m.answered_at ? "Task done or answered" : "On their task list"}
                      </Link>
                    )}
                  </div>
                )}
                {!note && m.gmail_message_id && (
                  <p className="px-4 pb-3 text-xs">
                    <a href={`/support/original/${m.id}`} target="_blank" rel="noopener noreferrer" className="text-muted underline-offset-2 hover:text-accent hover:underline">
                      Show original
                    </a>
                  </p>
                )}
                {files.length > 0 && (
                  <div className="space-y-3 border-t border-line px-4 py-3">
                    {pictures.length > 0 && (
                      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {pictures.map((f) => (
                          <li key={f.part}>
                            <a href={`/support/attachment/${m.id}/${f.part}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-line hover:border-accent">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={`/support/attachment/${m.id}/${f.part}`} alt={f.name} loading="lazy" className="h-40 w-full bg-surface-2 object-contain" />
                              <span className="block truncate px-2 py-1 text-xs text-muted">{f.name} · {formatSize(f.size)}</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                    {others.length > 0 && (
                      <ul className="flex flex-wrap gap-2">
                        {others.map((f) => (
                          <li key={f.part}>
                            <a
                              href={`/support/attachment/${m.id}/${f.part}`}
                              target="_blank"
                              rel="noreferrer"
                              className="flex min-h-12 items-center gap-2 rounded-lg border border-line px-3 text-sm hover:border-accent hover:text-accent"
                            >
                              <span className="font-medium [overflow-wrap:anywhere]">{f.name}</span>
                              <span className="shrink-0 text-xs text-muted">{formatSize(f.size)}</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </details>
            );
          })}
          <Card title="Reply" action={
              <span className="flex gap-3">
                <Link href="/support/signature" className="text-sm text-muted hover:text-accent">My signature</Link>
                <Link href="/support/replies" className="text-sm text-muted hover:text-accent">Saved replies</Link>
              </span>
            }
          >
            <ReplyForm id={c.id} to={c.customer_email} testMode={testMode} saved={saved ?? []} customerName={c.customer_name} myName={viewer.name} canDraft={(messages ?? []).some((m) => m.direction === "in")} signature={signature} closed={c.status === "closed"} />
          </Card>
          <Card>
            <NoteForm id={c.id} people={desk.filter((p) => p.id !== viewer.id)} />
          </Card>
        </div>

        {/* On a wide screen the side column stays in view while the conversation scrolls. */}
        <div className="min-w-0 space-y-4 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:self-start xl:overflow-y-auto">
          <Card
            title="Working it"
            action={
              c.assignee_id !== viewer.id ? (
                <form action={takeConversation.bind(null, c.id)}>
                  <SubmitButton className="rounded-lg border border-line px-2.5 py-1 text-sm hover:border-accent hover:text-accent">Take it</SubmitButton>
                </form>
              ) : undefined
            }
          >
            <WorkForm id={c.id} status={c.status} assigneeId={c.assignee_id} category={c.category} categoryBy={c.category_by} people={desk} categories={categories} />
          </Card>
          {hasAnyRole(viewer, ADMIN_ROLES) && (messages ?? []).some((m) => m.direction === "out") && (
            <Card title="Test set">
              <AddToTestSet conversationId={c.id} already={inTestSet} />
            </Card>
          )}
          {!planning && (
            <Card title="What we noticed">
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-xs text-muted">Sentiment</dt>
                  <dd>
                    {isSentiment(c.sentiment) ? (
                      <Pill tone={c.sentiment === "upset" ? "risk" : c.sentiment === "positive" ? "ok" : "muted"}>{SENTIMENT_LABEL[c.sentiment]}</Pill>
                    ) : (
                      <span className="text-muted">{c.file_status === "pending" ? "Not read yet" : "Not known"}</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Orders</dt>
                  {(orders?.length ?? 0) === 0 && unknownOrders.length === 0 ? (
                    <dd className="text-muted">No order number written, and no order found under this address.</dd>
                  ) : (
                    <dd>
                      <ul className="mt-1 space-y-2">
                        {(orders ?? []).map((o) => {
                          return (
                            <li key={o.order_id} className="rounded-lg border border-line px-3 py-2">
                              <p className="flex flex-wrap items-baseline justify-between gap-2">
                                <a href={`/orders/${o.order_id}`} target="_blank" rel="noopener" className="font-medium text-accent underline-offset-2 hover:underline">Order {o.order_id}</a>
                                <span className="text-xs text-muted">{o.source === "written" ? "Written in the email" : "Same email address"}</span>
                              </p>
                              <p className="text-xs text-muted">
                                {orderDay.format(new Date(`${o.order_date}T00:00:00Z`))}
                                {o.total !== null ? ` · ${money.format(Number(o.total))}` : ""}
                                {o.order_type !== "unknown" ? ` · ${o.order_type}` : ""}
                                {o.status === "refunded" ? " · refunded" : ""}
                                {o.fulfillment !== "unknown" ? ` · ${o.fulfillment}` : ""}
                                {o.delivery !== "unknown" ? ` · ${o.delivery === "league" ? "delivered to the league" : o.delivery}` : ""}
                              </p>
                              {(o.job_id || o.gallery_title) && (
                                <p className="text-xs">
                                  {o.job_id && o.job_name ? (
                                    <Link href={`/jobs/${o.job_id}`} className="hover:text-accent">{o.job_name}</Link>
                                  ) : (
                                    <span className="text-muted">{o.gallery_title}</span>
                                  )}
                                  {o.org_name ? <span className="text-muted"> · {o.org_name}</span> : null}
                                </p>
                              )}
                            </li>
                          );
                        })}
                        {unknownOrders.map((n) => (
                          <li key={n} className="rounded-lg border border-line px-3 py-2">
                            <a href={`/orders/${n}`} target="_blank" rel="noopener" className="font-medium text-accent underline-offset-2 hover:underline">Order {n}</a>
                            <span className="block text-xs text-muted">Written in the email. Not in the order ledger yet.</span>
                          </li>
                        ))}
                      </ul>
                    </dd>
                  )}
                </div>
              </dl>
            </Card>
          )}
          <Card title="Who wrote">
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs text-muted">From</dt>
                <dd>{c.customer_name ?? "Unknown"}</dd>
                {c.customer_email && <dd className="break-all text-muted">{c.customer_email}</dd>}
                {c.customer_email && !c.blocked_at && (
                  <dd className="mt-1">
                    <BlockSender id={c.id} email={c.customer_email} domain={blockableDomain(c.customer_email)} />
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-xs text-muted">League</dt>
                <dd>
                  {c.organization_id && league ? (
                    <Link href={`/leagues/${c.organization_id}`} className="hover:text-accent">{league}</Link>
                  ) : (
                    <span className="text-muted">Not matched to a league contact</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Job</dt>
                <dd>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {c.job_id && jobName ? (
                      <Link href={`/jobs/${c.job_id}`} className="hover:text-accent">{jobName}</Link>
                    ) : (
                      <span className="text-muted">Not tied to a job</span>
                    )}
                  </div>
                  {!c.blocked_at && <AttachJob id={c.id} jobId={c.job_id} />}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Desk</dt>
                <dd className="flex flex-wrap items-center justify-between gap-2">
                  <span>{planning ? "Planning" : "Customer support"}</span>
                  <form action={moveConversation.bind(null, c.id, planning ? "customer" : "planning")}>
                    <SubmitButton className="rounded-lg border border-line px-2.5 py-1 text-xs hover:border-accent hover:text-accent">
                      {planning ? "Move to customer support" : "Move to planning"}
                    </SubmitButton>
                  </form>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">First reply</dt>
                <dd>{c.first_response_at ? when.format(new Date(c.first_response_at)) : <span className="text-muted">None yet</span>}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Mailbox</dt>
                <dd className="break-all text-muted">{c.mailbox}</dd>
                {viaLabel && (
                  <dd className="mt-1 text-xs text-muted">
                    Read from this person&apos;s mailbox through their &ldquo;{viaLabel.label}&rdquo; label. A reply from here leaves from
                    {planningFrom ? ` ${planningFrom}` : " the planning address"} as a new email, not from their mailbox.
                  </dd>
                )}
              </div>
            </dl>
          </Card>

          {c.customer_email && (
            <Card title="Earlier conversations">
              {(earlier?.length ?? 0) === 0 ? (
                <p className="text-sm text-muted">None from this address.</p>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {earlier!.map((e) => (
                    <li key={e.id}>
                      <Link href={`/support/${e.id}`} className="block py-2 hover:text-accent">
                        <span className="block truncate font-medium">{e.subject}</span>
                        <span className="block text-xs text-muted">
                          {e.last_message_at ? new Date(e.last_message_at).toLocaleDateString("en-US", { timeZone: viewer.timeZone, month: "short", day: "numeric", year: "numeric" }) : "No date"}
                          {` · ${SUPPORT_STATUS_LABEL[e.status]}`}
                          {e.category ? ` · ${e.category}` : ""}
                          {e.kind !== c.kind ? ` · ${e.kind === "planning" ? "Planning" : "Customer support"}` : ""}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
