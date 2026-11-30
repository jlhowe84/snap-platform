import type { Metadata } from "next";
import Link from "next/link";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill, Table } from "@/components/ui";
import { formatDate, formatTime } from "@/lib/dates";
import { AcceptAll, Decide, SyncNow } from "./forms";

export const metadata: Metadata = { title: "Notion sync" };

const FIELD_LABEL: Record<string, string> = {
  date: "Date",
  start_time: "Start time",
  end_time: "End time",
  location_name: "Location",
  address: "Address",
  city: "City",
  state: "State",
  zip: "ZIP",
  status: "Status",
  removed: "Removed from Notion",
};
const PLACE = new Set(["start_time", "end_time", "location_name", "address", "city", "state", "zip"]);

function show(field: string, value: string | null) {
  if (!value) return "empty";
  if (field === "date" || field === "removed") return formatDate(value, { weekday: true });
  if (field === "start_time" || field === "end_time") return formatTime(value) ?? value;
  return value;
}

export default async function NotionSyncPage() {
  const viewer = await requireStaff(OFFICE_ROLES);
  const supabase = await createClient();
  const [{ data: settings }, { data: status }, { data: changes }, { data: recent }, { count: known }] = await Promise.all([
    supabase.from("settings").select("key, value").in("key", ["notion.sync_enabled"]),
    supabase.from("integration_status").select("last_success_at, last_error_at, last_error").eq("integration", "notion_sync").maybeSingle(),
    supabase
      .from("notion_changes")
      .select("id, field, old_value, new_value, created_at, notion_page_id, job_id, photo_day_id, jobs(id, name), photo_days(date)")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("notion_job_rows")
      .select("notion_page_id, first_seen_at, jobs(id, name), photo_days(date, start_time, location_name)")
      .not("photo_day_id", "is", null)
      .order("first_seen_at", { ascending: false })
      .limit(40),
    supabase.from("notion_job_rows").select("notion_page_id", { count: "exact", head: true }),
  ]);
  const enabled = settings?.some((s) => s.key === "notion.sync_enabled" && s.value === true) ?? false;
  const when = new Intl.DateTimeFormat("en-US", { timeZone: viewer.timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const failed = status?.last_error && (!status.last_success_at || (status.last_error_at ?? "") > status.last_success_at);
  const list = changes ?? [];
  const placeCount = list.filter((c) => PLACE.has(c.field)).length;
  const statusCount = list.filter((c) => c.field === "status" && c.new_value !== "Cancelled").length;

  return (
    <>
      <PageHeader eyebrow="Jobs" title="Notion sync" back={{ href: "/jobs", label: "Jobs" }}>
        {enabled && <SyncNow />}
      </PageHeader>

      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Pill tone={enabled ? (failed ? "risk" : "ok") : "muted"}>{enabled ? (failed ? "Last run failed" : "On") : "Off"}</Pill>
          <p className="text-muted">
            {enabled
              ? `New jobs and photo days added in Notion come in a few times a day. ${status?.last_success_at ? `Last read ${when.format(new Date(status.last_success_at))}.` : "Not read yet."}`
              : "The sync is switched off. Jobs and photo days are added here in the platform."}{" "}
            {known ?? 0} Notion rows are tied to photo days here. Nothing is ever written to Notion.
          </p>
        </div>
        {enabled && failed && <p className="mt-3 text-sm text-risk">{status?.last_error}</p>}
      </Card>

      <Card
        title="Changed in Notion"
        className="mb-4"
        action={
          <div className="flex flex-wrap gap-2">
            {placeCount > 1 && <AcceptAll kind="place" label={`Accept all ${placeCount} time and place changes`} />}
            {statusCount > 1 && <AcceptAll kind="status" label={`Accept all ${statusCount} status changes`} />}
          </div>
        }
      >
        {!list.length ? (
          <Empty>Nothing is waiting. When a date, time, place or status changes in Notion on a job already here, it shows up in this list and nothing is overwritten until someone accepts it.</Empty>
        ) : (
          <Table head={["Job", "What changed", "Was", "Now in Notion", ""]}>
            {list.map((c) => {
              const needsJobPage = c.field === "date" || c.field === "removed" || (c.field === "status" && c.new_value === "Cancelled");
              return (
                <tr key={c.id} className="border-b border-line align-top">
                  <td className="px-3 py-2">
                    {c.jobs ? (
                      <Link href={`/jobs/${c.jobs.id}`} className="font-medium hover:text-accent">
                        {c.jobs.name}
                      </Link>
                    ) : (
                      "Job no longer here"
                    )}
                    {c.photo_days?.date && <p className="text-muted">{formatDate(c.photo_days.date, { weekday: true })}</p>}
                  </td>
                  <td className="px-3 py-2">{FIELD_LABEL[c.field] ?? c.field}</td>
                  <td className="px-3 py-2 text-muted">{show(c.field, c.old_value)}</td>
                  <td className="px-3 py-2">
                    {c.field === "removed" ? "No longer listed" : show(c.field, c.new_value)}
                    {needsJobPage && <p className="text-muted">Use Change date on the job page, then dismiss this.</p>}
                  </td>
                  <td className="px-3 py-2">
                    <Decide id={c.id} canAccept={!needsJobPage} />
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      <Card title="Latest from Notion">
        {!recent?.length ? (
          <Empty>No Notion rows are tied to photo days yet.</Empty>
        ) : (
          <Table head={["Job", "Photo day", "Where", "Came in"]}>
            {recent.map((r) => (
              <tr key={r.notion_page_id} className="border-b border-line">
                <td className="px-3 py-2">
                  {r.jobs ? (
                    <Link href={`/jobs/${r.jobs.id}`} className="font-medium hover:text-accent">
                      {r.jobs.name}
                    </Link>
                  ) : (
                    "Job no longer here"
                  )}
                </td>
                <td className="px-3 py-2">
                  {r.photo_days ? `${formatDate(r.photo_days.date, { weekday: true })}${r.photo_days.start_time ? `, ${formatTime(r.photo_days.start_time)}` : ""}` : ""}
                </td>
                <td className="px-3 py-2 text-muted">{r.photo_days?.location_name ?? "Not set"}</td>
                <td className="px-3 py-2 text-muted">{when.format(new Date(r.first_seen_at))}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
