import type { Metadata } from "next";
import Link from "next/link";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Table } from "@/components/ui";
import { saveRateRow } from "../../actions";
import { RateRow } from "./row";

export const metadata: Metadata = { title: "Pay rates" };

const POSITIONS = ["photographer", "poser", "coordinator", "photo_attendant"] as const;

// Every active crew member's hourly rates on one page, for the owner and admins.
export default async function PayRatesPage() {
  const viewer = await requireStaff(ADMIN_ROLES);
  const supabase = await createClient();
  const [{ data: crew }, { data: rates }] = await Promise.all([
    supabase.from("crew_members").select("id, full_name, level, positions").eq("active", true).order("full_name"),
    supabase.from("pay_rates").select("crew_member_id, position, amount, unit, updated_at, profiles:updated_by(full_name)"),
  ]);
  const when = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, month: "numeric", day: "numeric", year: "2-digit" });
  const byCrew = new Map<string, typeof rates>();
  for (const r of rates ?? []) byCrew.set(r.crew_member_id, [...(byCrew.get(r.crew_member_id) ?? []), r]);
  const missing = (crew ?? []).filter((c) => !byCrew.get(c.id)?.length).length;
  const perShift = (rates ?? []).filter((r) => r.unit === "shift").length;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/crew/pay" className="text-muted hover:text-text">Crew pay</Link>
      </p>
      <PageHeader eyebrow="People" title="Pay rates" />
      <Card className="mb-4">
        <p className="text-sm text-muted">
          Dollars per hour for each position. A blank box means no rate for that position, and a pay line for it will say so.
          StaffMate&apos;s Assistant rate was loaded as both Poser and Coordinator on 11/30 unless the person had their own Poser or Coordinator rate.
          A box outlined in yellow has a rate for a position that is not ticked on the person&apos;s crew page.
          {missing > 0 && ` ${missing} active crew member${missing === 1 ? " has" : "s have"} no rates yet.`}
          {perShift > 0 && ` ${perShift} rate${perShift === 1 ? " is" : "s are"} per shift; saving a row makes its rates hourly.`}
        </p>
      </Card>
      {!crew?.length ? (
        <Empty>No active crew.</Empty>
      ) : (
        <Card>
          <Table head={["Name", "Photographer", "Poser", "Coordinator", "Photo attendant", ""]}>
            {crew.map((c) => {
              const mine = byCrew.get(c.id) ?? [];
              const rateOf = Object.fromEntries(POSITIONS.map((p) => [p, mine.find((r) => r.position === p)?.amount ?? null]));
              const off = Object.fromEntries(POSITIONS.map((p) => [p, rateOf[p] != null && !(c.positions ?? []).includes(p)]));
              const last = [...mine].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
              const changed = last ? `changed ${when.format(new Date(last.updated_at))}${last.profiles?.full_name ? ` by ${last.profiles.full_name}` : ""}` : null;
              return (
                <RateRow
                  key={c.id}
                  name={c.full_name}
                  href={`/crew/${c.id}`}
                  level={c.level}
                  rates={rateOf}
                  off={off}
                  changed={changed}
                  save={saveRateRow.bind(null, c.id)}
                />
              );
            })}
          </Table>
        </Card>
      )}
    </>
  );
}
