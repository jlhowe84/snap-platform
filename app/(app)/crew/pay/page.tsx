import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill, Table } from "@/components/ui";
import { formatDate, todayIn } from "@/lib/dates";
import { POSITION_LABEL } from "@/lib/staffing/plan";
import { defaultPeriod, isSystemNote, payTotals } from "@/lib/staffing/pay";
import { removePayLine, savePayLine, setPayStatus } from "./actions";
import { AddManualPay, AddPay, LineEditor } from "./add-pay";
import { loadPayLines } from "./load";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Crew pay" };

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const quiet = "rounded-lg border border-line px-2.5 py-1 text-sm hover:border-accent hover:text-accent";
const offRate = (l: { rate: number | null; standard_rate: number | null }) => l.rate !== l.standard_rate;
const STATUS_TONE = { pending: "warn", approved: "info", paid: "ok" } as const;

export default async function CrewPayPage({ searchParams }: PageProps<"/crew/pay">) {
  const viewer = await requireStaff(ADMIN_ROLES);
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: periodSetting } = await supabase.from("settings").select("value").eq("key", "pay.period_days").maybeSingle();
  const { data: mileSetting } = await supabase.from("settings").select("value").eq("key", "pay.mileage_cents_per_mile").maybeSingle();
  const period = typeof periodSetting?.value === "number" ? periodSetting.value : 14;
  const mileCents = typeof mileSetting?.value === "number" ? mileSetting.value : 0;
  const fallback = defaultPeriod(todayIn(viewer.timeZone), period);
  const date = z.iso.date();
  const from = date.safeParse(sp.from).success ? String(sp.from) : fallback.from;
  const to = date.safeParse(sp.to).success && String(sp.to) >= from ? String(sp.to) : fallback.to;

  const { lines, error } = await loadPayLines(from, to);
  const when = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
  const flagged = lines.filter((l) => offRate(l) || l.mileage_amount != null || l.adjustment !== 0 || !l.shift_id).length;
  const { data: crew } = await supabase.from("crew_members").select("id, full_name").eq("active", true).order("full_name");
  const totals = payTotals(lines);
  const grand = totals.reduce((s, t) => s + Math.round(t.total * 100), 0) / 100;
  const pending = lines.filter((l) => l.status === "pending").length;
  const approved = lines.filter((l) => l.status === "approved").length;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/crew" className="text-muted hover:text-text">Crew</Link>
      </p>
      <PageHeader eyebrow="People" title="Crew pay">
        <Link href="/crew/pay/rates" className={quiet}>Pay rates</Link>
        <a href={`/crew/pay/export?from=${from}&to=${to}`} className={quiet}>Download CSV</a>
      </PageHeader>

      <Card className="mb-6">
        <form className="flex flex-wrap items-end gap-3" method="get">
          <label className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
            From
            <input type="date" name="from" defaultValue={from} className="mt-1 block rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
            To
            <input type="date" name="to" defaultValue={to} className="mt-1 block rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm" />
          </label>
          <button className={quiet}>Show</button>
        </form>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <AddPay from={from} to={to} />
          {pending > 0 && (
            <form action={setPayStatus.bind(null, from, to, "approved")}>
              <SubmitButton className={quiet}>Approve {pending} pending</SubmitButton>
            </form>
          )}
          {approved > 0 && (
            <form action={setPayStatus.bind(null, from, to, "paid")}>
              <SubmitButton className={quiet}>Mark {approved} approved as paid</SubmitButton>
            </form>
          )}
        </div>
        <p className="mt-3 text-xs text-muted">
          Pay comes from each person&apos;s rate for the position they worked, and the rate can be changed on any line. Hours are rounded to two decimals before the rate, as StaffMate does.
          Mileage is {mileCents ? `${mileCents} cents a mile` : "not paid yet (set the rate in Settings)"}, or a flat amount typed on the line.
          Payroll is still run where it is today; this report is what it runs from. A paid line cannot be changed.
        </p>
      </Card>

      {error ? (
        <Empty>Could not load pay: {error}</Empty>
      ) : !lines.length ? (
        <Empty>No pay in these dates yet. Add pay for the shifts worked, then check miles and adjustments.</Empty>
      ) : (
        <>
          {flagged > 0 && (
            <p className="mb-3 text-sm text-muted">
              {flagged} of {lines.length} line{lines.length === 1 ? "" : "s"} differ from the standard rate or mileage, or were added by hand. Each shows its reason and history below.
            </p>
          )}
          <Card title={`By person · ${money.format(grand)}`} className="mb-6">
            <Table head={["Name", "Shifts", "Base", "Miles", "Mileage", "Adjustments", "Total"]}>
              {totals.map((t) => (
                <tr key={t.crew_member_id}>
                  <td className="px-3 py-2">
                    <Link href={`/crew/${t.crew_member_id}`} className="hover:text-accent">{t.full_name}</Link>
                    {t.unpriced > 0 && <> <Pill tone="warn">{t.unpriced} without a rate</Pill></>}
                  </td>
                  <td className="px-3 py-2">{t.lines}</td>
                  <td className="px-3 py-2">{money.format(t.base)}</td>
                  <td className="px-3 py-2">{t.miles}</td>
                  <td className="px-3 py-2">{money.format(t.mileage)}</td>
                  <td className="px-3 py-2">{money.format(t.adjustment)}</td>
                  <td className="px-3 py-2 font-semibold">{money.format(t.total)}</td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title="Lines">
            <ul className="divide-y divide-line">
              {lines.map((l) => (
                <li key={l.id} className="grid gap-2 py-3 lg:grid-cols-[1.6fr_2.4fr_auto] lg:items-center">
                  <div>
                    <p className="font-medium">{l.full_name}</p>
                    <p className="text-sm text-muted">
                      {formatDate(l.work_date, { weekday: true })} · {l.description} · {POSITION_LABEL[l.position ?? ""] ?? l.position}
                    </p>
                    <p className="text-sm text-muted">
                      {l.rate == null ? "No rate" : `${money.format(l.rate)} per ${l.unit}${l.hours != null ? `, ${l.hours} h` : ""}`}
                      {offRate(l) && ` (standard ${l.standard_rate == null ? "none" : money.format(l.standard_rate)})`}
                      {" · "}base {money.format(l.base)} · mileage {money.format(l.mileage)}
                      {l.mileage_amount != null ? " flat" : mileCents && l.miles ? ` (${l.miles} mi)` : ""}
                      {l.adjustment !== 0 && ` · adjustment ${money.format(l.adjustment)}`}
                    </p>
                    {isSystemNote(l.note) && <p className="mt-1 text-sm"><Pill tone="warn">{l.note}</Pill></p>}
                    {(offRate(l) || l.mileage_amount != null || l.adjustment !== 0 || !l.shift_id) && (
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
                        {!l.shift_id && <Pill tone="info">Added by hand</Pill>}
                        {offRate(l) && <Pill tone="warn">Rate changed</Pill>}
                        {l.mileage_amount != null && <Pill tone="warn">Flat mileage</Pill>}
                        {l.adjustment !== 0 && <Pill tone="warn">Adjusted</Pill>}
                        {l.note && !isSystemNote(l.note) && <span className="text-muted">Reason: {l.note}</span>}
                      </p>
                    )}
                    {l.history.length > 1 && (
                      <details className="mt-1 text-xs text-muted">
                        <summary className="cursor-pointer hover:text-text">History ({l.history.length})</summary>
                        <ul className="mt-1 space-y-0.5">
                          {l.history.map((h, i) => (
                            <li key={i}>
                              {when.format(new Date(h.changed_at))} · {h.by ?? "System"} · {h.what}
                              {h.old_value != null || h.new_value != null ? `: ${h.old_value ?? "none"} to ${h.new_value ?? "none"}` : ""}
                              {h.reason && ` · ${h.reason}`}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                  {l.status === "paid" ? (
                    <p className="text-sm text-muted">
                      {l.mileage_amount != null ? `mileage ${money.format(l.mileage)}` : `${l.miles} mi`} · adjustment {money.format(l.adjustment)}
                    </p>
                  ) : (
                    <div>
                      <LineEditor line={l} save={savePayLine.bind(null, l.id)} />
                      {l.directions && (
                        <a href={l.directions} target="_blank" rel="noreferrer" className="text-xs text-accent hover:underline">Route from home (one way, double it)</a>
                      )}
                    </div>
                  )}
                  <div className="flex items-center gap-2 lg:justify-end">
                    <span className="font-semibold">{money.format(l.total)}</span>
                    <Pill tone={STATUS_TONE[l.status as keyof typeof STATUS_TONE] ?? "muted"}>{l.status}</Pill>
                    {l.status === "pending" && (
                      <form action={removePayLine.bind(null, l.id)}>
                        <SubmitButton className="text-xs text-muted hover:text-risk">Remove</SubmitButton>
                      </form>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
      <Card title="Add a pay line by hand" className="mt-6">
        <p className="mb-3 text-sm text-muted">For work that is not a shift in the platform, such as a Party Booths event.</p>
        <AddManualPay crew={crew ?? []} defaultDate={to} />
      </Card>
    </>
  );
}
