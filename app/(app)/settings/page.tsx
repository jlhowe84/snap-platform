import type { Metadata } from "next";
import { requireStaff, ADMIN_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill, StatusDot } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/labels";
import { InviteForm } from "./invite-form";
import { RoleForm } from "./role-form";
import { editableRoles } from "@/lib/team/roles";
import { CapturaTest } from "./captura-test";
import { CompanySettingsForm } from "./company-settings";
import { InvoiceFolder } from "./invoice-folder";
import { CrewTexts } from "./texts";
import { MailFromForm } from "./mail-from";
import { SupportFilingForm } from "./support-filing";
import { categoriesFrom } from "@/lib/support/file-read";
import { savedFrom } from "@/lib/mail/from";
import { labeledMailboxes } from "@/lib/gmail/labeled";
import { smsSettingsFrom } from "@/lib/sms/guard";
import { policiesFrom } from "@/lib/sms/links";
import { formatUsMobile } from "@/lib/sms/phone";
import { twilioKeys } from "@/lib/sms/twilio";
import { liveSiteUrl } from "@/lib/site-url";
import { headers } from "next/headers";
import { todayIn } from "@/lib/dates";
import { addDays } from "@/lib/makeups/schedule";
import { loadServiceAccount } from "@/lib/gmail/client";
import { EDITABLE_KEYS } from "@/lib/settings/editable";
import Link from "next/link";
import { ConnectHelper } from "./helper";
import { ConfirmButton } from "@/components/confirm-button";
import { disconnectHelper } from "./helper-actions";
import { CLEAN_RUN_FOR_AUTO, isPaused, levelName, pauseState } from "@/lib/settings/assistant";
import { BriefSettingsForm } from "./brief-form";
import { BRIEF_STYLES, MAX_DIRECTION, briefStyle, cleanDirection } from "@/lib/brief/styles";
import { briefModelChoices } from "@/lib/brief/models";
import { LevelSelect, PauseAllForm, PauseOneButton, ResumeButton } from "./assistant-forms";

export const metadata: Metadata = { title: "Settings" };

const TABS = [
  ["team", "Team"],
  ["planning", "Planning"],
  ["integrations", "Integrations"],
  ["assistant", "Assistant"],
  ["advanced", "Advanced"],
] as const;
type Tab = (typeof TABS)[number][0];

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const sp = await searchParams;
  const tab: Tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "team";
  const viewer = await requireStaff(ADMIN_ROLES);
  const supabase = await createClient();
  // The service account's own address is not a secret: a folder is shared with it.
  const platformAddress = viewer.companyId
    ? await loadServiceAccount(viewer.companyId).then((sa) => sa?.client_email ?? null).catch(() => null)
    : null;

  const [{ data: integrations }, { data: actionTypes }, { data: people }, { data: invites }, { data: settings }] =
    await Promise.all([
      supabase.from("integration_status").select("*").order("integration"),
      supabase.from("action_types").select("key, description, kind, autonomy_level, clean_streak").order("kind").order("key"),
      supabase.from("profiles").select("id, email, full_name, active, profile_roles(role)").order("email"),
      supabase.from("staff_invites").select("id, email, roles, used_at, created_at").is("used_at", null),
      supabase.from("settings").select("key, value").order("key"),
    ]);

  const { data: helpers } = tab === "integrations"
    ? await supabase.from("helper_devices").select("id, name, created_at, last_seen_at, last_version, last_report, revoked_at").order("created_at", { ascending: false })
    : { data: null };
  const sms = smsSettingsFrom(settings ?? []);
  const since = addDays(todayIn(viewer.timeZone), -30);
  const { data: recentTexts } = tab === "integrations"
    ? await supabase.from("text_messages").select("status").gte("created_at", since).limit(5000)
    : { data: null };
  const textCounts = { logged: 0, sent: 0, skipped: 0, failed: 0 };
  for (const t of recentTexts ?? []) if (t.status in textCounts) textCounts[t.status as keyof typeof textCounts]++;
  const storedPolicies = policiesFrom(Object.fromEntries((settings ?? []).filter((r) => r.key.startsWith("sms.")).map((r) => [r.key.slice(4), r.value])));
  const textsStatus = {
    enabled: sms.enabled,
    testMode: sms.testMode,
    testNumber: sms.testRecipient ? formatUsMobile(sms.testRecipient) : "",
    testGroup: sms.testGroup.map(formatUsMobile).join("\n"),
    keysSet: twilioKeys() !== null,
    webhookUrl: `${liveSiteUrl(await headers())}/api/sms/inbound`,
    policies: ([["privacy", "Privacy policy"], ["terms", "Terms"]] as const).map(([name, label]) => ({
      name,
      label,
      url: storedPolicies[name].url ?? "",
      text: storedPolicies[name].text ?? "",
    })),
    counts: textCounts,
  };

  const editable = editableRoles(viewer.roles);
  const { data: pauseRows } = tab === "assistant"
    ? await supabase.from("agent_pauses").select("id, action_type_key, reason, paused_at, lifted_at, profiles!agent_pauses_paused_by_fkey(full_name)").is("lifted_at", null)
    : { data: null };
  const pauses = pauseState(pauseRows ?? []);
  const isOwner = viewer.roles.includes("owner");
  const pausedAll = (pauseRows ?? []).find((r) => r.id === pauses.all?.id);
  const pauseStamp = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const never =(actionTypes ?? []).filter((a) => a.kind === "never");
  const earned = (actionTypes ?? []).filter((a) => a.kind !== "never");

  return (
    <>
      <PageHeader eyebrow="Admin" title="Settings" />
      {/* The tabs wrap on a narrow screen; nothing scrolls sideways. */}
      <nav aria-label="Settings sections" className="mb-6 flex flex-wrap gap-2">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={key === "team" ? "/settings" : `/settings?tab=${key}`}
            aria-current={key === tab ? "page" : undefined}
            className={
              "rounded-lg border px-4 py-2.5 text-sm font-medium " +
              (key === tab ? "border-accent bg-accent text-accent-ink" : "border-line text-muted hover:border-accent hover:text-accent")
            }
          >
            {label}
          </Link>
        ))}
        <Link href="/settings/messages" className="rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-muted hover:border-accent hover:text-accent">
          Messages
        </Link>
        <Link href="/settings/copy-blocks" className="rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-muted hover:border-accent hover:text-accent">
          Copy blocks
        </Link>
      </nav>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 [&>*]:min-w-0">
        {tab === "team" && (
        <Card title="Team" className="xl:col-span-2">
          <ul className="mb-4 divide-y divide-line text-sm">
            {(people ?? [])
              .filter((p) => (p.profile_roles as { role: string }[]).some((r) => r.role !== "coordinator"))
              .map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{p.full_name ?? p.email}</span>
                <span className="flex flex-wrap gap-1">
                  {(p.profile_roles as { role: keyof typeof ROLE_LABEL }[]).map((r) => (
                    <Pill key={r.role} tone="accent">
                      {ROLE_LABEL[r.role]}
                    </Pill>
                  ))}
                </span>
                {editable.length > 0 && (
                  <RoleForm
                    profileId={p.id}
                    name={p.full_name ?? p.email ?? "this person"}
                    current={(p.profile_roles as { role: string }[]).map((r) => r.role)}
                    editable={editable}
                  />
                )}
              </li>
            ))}
            {(invites ?? []).map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-muted">
                <span>{i.email} (invited, not signed in yet)</span>
                <span className="flex gap-1">
                  {i.roles.map((r) => (
                    <Pill key={r}>{ROLE_LABEL[r]}</Pill>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <InviteForm />
        </Card>
        )}

        {tab === "integrations" && (
        <Card title="Integrations">
          {integrations?.length ? (
            <ul className="divide-y divide-line text-sm">
              {integrations.map((i) => (
                <li key={i.integration} className="flex items-center justify-between py-2">
                  <span className="capitalize">{i.integration.replace(/_/g, " ")}</span>
                  {i.last_error ? (
                    <StatusDot tone="risk" label="Error" />
                  ) : i.last_success_at ? (
                    <StatusDot tone="ok" label={`Last run ${new Date(i.last_success_at).toLocaleString("en-US", { timeZone: "UTC" })} UTC`} />
                  ) : (
                    <StatusDot tone={i.enabled ? "warn" : "muted"} label={i.enabled ? "Waiting for first run" : "Not connected"} />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No integrations set up.</Empty>
          )}
          <CapturaTest />
        </Card>
        )}

        {tab === "integrations" && (
        <Card title="iMac helper">
          <p className="mb-3 text-sm text-muted">
            A small script on the production iMac. When a job starts production it makes the job&apos;s PHOTO IMPORT folder and Capture One session, and every
            few minutes it reports image counts per folder and whether the NAS copy is there. It never sends passwords, and the only images it sends are web-size copies of finished team composites, for the Teams board. Setup steps are in
            the helper&apos;s README in the platform repository.
          </p>
          {helpers?.length ? (
            <ul className="mb-4 divide-y divide-line text-sm">
              {helpers.map((h) => {
                const r = (h.last_report ?? {}) as { photo_import?: boolean; nas?: boolean; problem?: string | null };
                return (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-semibold">{h.name}</span>{" "}
                      <span className="text-muted">
                        {h.revoked_at
                          ? "disconnected"
                          : h.last_seen_at
                            ? `last report ${new Date(h.last_seen_at).toLocaleString("en-US", { timeZone: viewer.timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}${h.last_version ? `, version ${h.last_version}` : ""}${r.photo_import === false ? ", PHOTO IMPORT not found" : ""}${r.nas === false ? ", NAS not mounted" : ""}`
                            : "waiting for its first report"}
                      </span>
                      {r.problem && <span className="block text-xs text-risk">{r.problem}</span>}
                    </span>
                    {!h.revoked_at && (
                      <form action={disconnectHelper.bind(null, h.id)}>
                        <ConfirmButton ask="Disconnect this computer? Its key stops working." className="text-xs text-muted hover:text-risk">
                          Disconnect
                        </ConfirmButton>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
          <ConnectHelper siteUrl={liveSiteUrl(await headers())} />
        </Card>
        )}

        {tab === "assistant" && (
        <Card title="Never without a person">
          <p className="mb-3 text-sm text-muted">
            The agent can flag these but never do them. The database enforces this list.
          </p>
          <ul className="space-y-2 text-sm">
            {never.map((a) => (
              <li key={a.key} className="flex items-start gap-2">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-risk" />
                <span>{a.description}</span>
              </li>
            ))}
          </ul>
        </Card>
        )}

        {tab === "integrations" && (
        <Card title="Blocked senders" action={<Link href="/support/blocked" className="text-sm text-accent hover:underline">Open the list</Link>}>
          <p className="text-sm text-muted">
            Anyone on the support desk can block a sender from a conversation. The list shows who blocked what, and has the Unblock button.
          </p>
        </Card>
        )}

        {tab === "assistant" && (
        <Card title="Support desk filing" className="xl:col-span-2">
          <SupportFilingForm
            categories={categoriesFrom((settings ?? []).find((x) => x.key === "support.categories")?.value)}
            autoFile={(settings ?? []).find((x) => x.key === "support.auto_file")?.value !== false}
          />
        </Card>
        )}

        {tab === "assistant" && (
        <Card title="Test set" action={<Link href="/settings/test-set" className="text-sm text-muted hover:text-accent">Open</Link>}>
          <p className="text-sm text-muted">
            Past conversations with the right answer, and trick emails. Run it before changing a saved reply, a knowledge base article or the model.
          </p>
        </Card>
        )}

        {tab === "assistant" && (
        <Card id="brief" title="Morning brief" className="xl:col-span-2" action={<Link href="/owner/briefs" className="text-sm text-accent hover:underline">Past briefs</Link>}>
          {(() => {
            const by = new Map((settings ?? []).map((x) => [x.key, x.value]));
            return (
              <BriefSettingsForm
                enabled={by.get("brief.enabled") === true}
                style={briefStyle(by.get("brief.style")).key}
                direction={cleanDirection(by.get("brief.direction"))}
                model={typeof by.get("brief.model") === "string" ? (by.get("brief.model") as string) : ""}
                styles={BRIEF_STYLES.map(({ key, name, hint }) => ({ key, name, hint }))}
                models={briefModelChoices()}
                maxDirection={MAX_DIRECTION}
              />
            );
          })()}
        </Card>
        )}

        {tab === "assistant" && (
        <Card title="Pause switch" action={pauses.all ? <Pill tone="risk">Everything is paused</Pill> : <Pill tone="ok">Running</Pill>}>
          {pauses.all ? (
            <div className="space-y-3 text-sm">
              <p>
                Paused {pauseStamp.format(new Date(pauses.all.paused_at))}
                {pausedAll?.profiles?.full_name ? ` by ${pausedAll.profiles.full_name}` : ""}
                {pauses.all.reason ? `: ${pauses.all.reason}` : "."}
              </p>
              <p className="text-muted">
                No draft can be sent and the daily clock drafts nothing. Drafts already waiting stay in the queue and can still be read, edited and approved; they send after the pause is lifted.
              </p>
              {isOwner ? <ResumeButton actionKey={null} label="Resume everything" /> : <p className="text-muted">Only the owner can resume.</p>}
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="text-muted">
                One switch stops every send and every new draft at once. Owners and admins can pause. Only the owner can resume. To stop one kind of message, use Pause beside it below.
              </p>
              <PauseAllForm />
            </div>
          )}
        </Card>
        )}

        {tab === "assistant" && (
        <Card title="Agent actions and autonomy">
          <p className="mb-3 text-sm text-muted">
            Each kind of action has its own level, and only the owner changes it. Auto-send (levels 3 and 4) is not switched on yet: every send still goes
            through a person. The count is approvals in a row with no edits; the plan asks for {CLEAN_RUN_FOR_AUTO} before a kind can earn auto-send.
          </p>
          <ul className="divide-y divide-line text-sm">
            {earned.map((a) => {
              const paused = isPaused(pauses, a.key);
              const ownPause = pauses.byKey.has(a.key);
              return (
                <li key={a.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                  <span className="min-w-0 flex-1 basis-56">
                    {a.description}
                    {a.kind !== "read" && a.clean_streak > 0 && <span className="text-muted"> · {a.clean_streak} clean in a row</span>}
                  </span>
                  <span className="flex flex-wrap items-center gap-3">
                    {paused && <Pill tone="risk">Paused</Pill>}
                    {a.kind === "read" ? (
                      <Pill>Always allowed</Pill>
                    ) : isOwner ? (
                      <LevelSelect actionKey={a.key} level={a.autonomy_level} name={a.description} />
                    ) : (
                      <Pill tone={a.autonomy_level >= 3 ? "accent" : "muted"}>{a.autonomy_level} {levelName(a.autonomy_level)}</Pill>
                    )}
                    {a.kind !== "read" && (ownPause ? (isOwner ? <ResumeButton actionKey={a.key} /> : null) : !pauses.all ? <PauseOneButton actionKey={a.key} /> : null)}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
        )}

        {tab === "planning" && (
        <Card
          title="Photo day agreement"
          action={<Link href="/settings/agreement" className="text-sm text-accent hover:underline">Edit</Link>}
        >
          <p className="text-sm text-muted">
            The text league coordinators read, initial and sign in the portal. Signing confirms their held date.
          </p>
        </Card>
        )}

        {tab === "planning" && (
        <Card
          title="Makeups and retakes"
          action={<Link href="/settings/makeups" className="text-sm text-accent hover:underline">Edit</Link>}
        >
          <p className="text-sm text-muted">
            When parents can book a makeup or retake: open days and hours, session length, blackout dates and the words on the booking page.
          </p>
        </Card>
        )}

        {tab === "planning" && (
        <Card
          title="Planning steps"
          action={<Link href="/settings/steps" className="text-sm text-accent hover:underline">Edit</Link>}
        >
          <p className="text-sm text-muted">
            The steps each job follows: wording, timing, who does it, the order, and which ones show on the Captura setup list.
          </p>
        </Card>
        )}

        {tab === "integrations" && (
        <Card title="Mail addresses" className="xl:col-span-2">
          <MailFromForm
            mailbox={(() => {
              const v = (settings ?? []).find((x) => x.key === "mail.mailboxes")?.value;
              return Array.isArray(v) && typeof v[0] === "string" ? v[0] : "";
            })()}
            values={{ planning: savedFrom(settings ?? [], "planning") ?? "", support: savedFrom(settings ?? [], "support") ?? "" }}
            labeled={labeledMailboxes(settings ?? [])[0] ?? { mailbox: "", label: "" }}
          />
        </Card>
        )}

        {tab === "integrations" && (
        <Card title="Crew texts" className="xl:col-span-2">
          <CrewTexts status={textsStatus} />
        </Card>
        )}

        {tab === "integrations" && (
        <Card title="Lab invoices" className="xl:col-span-2">
          <InvoiceFolder
            platformAddress={platformAddress}
            folderId={(() => {
              const v = (settings ?? []).find((x) => x.key === "lab.invoice_drive_folder")?.value;
              return typeof v === "string" ? v : null;
            })()}
          />
        </Card>
        )}

        {tab === "planning" && (
        <Card title="Planning numbers" className="xl:col-span-2">
          <CompanySettingsForm
            values={Object.fromEntries(
              (settings ?? []).filter((s) => EDITABLE_KEYS.has(s.key)).map((s) => [s.key, typeof s.value === "number" ? s.value : null]),
            )}
          />
        </Card>
        )}

        {tab === "advanced" && (
        <Card title="Other settings (read only)" className="xl:col-span-2">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            {(settings ?? []).filter((s) => !EDITABLE_KEYS.has(s.key)).map((s) => (
              <div key={s.key} className="contents">
                <dt className="font-mono text-muted">{s.key}</dt>
                <dd className="font-mono">{JSON.stringify(s.value)}</dd>
              </div>
            ))}
          </dl>
        </Card>
        )}
      </div>
    </>
  );
}
