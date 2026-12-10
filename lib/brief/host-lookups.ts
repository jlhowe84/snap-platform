// What the brief host may look up beyond the saved brief: jobs, photo days
// and the calendar, production, makeups and crew staffing. Every one is a
// read through the signed-in person's own Supabase client, so RLS decides
// what comes back. There are no writes here.
//
// What leaves the platform: these results go to Nuance, an outside service,
// to be spoken. So they are kept short and leave out what the host has no
// need to say: no phone numbers, emails or addresses, no parent or player
// names, no pay. Crew members appear by name only.

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { NuanceLiveTool } from "@nuancelabs/js-sdk";
import type { Database } from "@/lib/database.types";
import { safeSearch } from "@/lib/ask/tools";

type Db = SupabaseClient<Database>;
export type HostLookupContext = { supabase: Db; today: string };

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const range = z.object({ date_from: date.optional(), date_to: date.optional() });
const RANGE_PARAMS = {
  type: "object",
  properties: {
    date_from: { type: "string", description: "First day, YYYY-MM-DD. Left out, today." },
    date_to: { type: "string", description: "Last day, YYYY-MM-DD. Left out, two weeks after the first day." },
  },
};

/** The most days one lookup covers, so a loose question cannot pull a whole season. */
export const HOST_MAX_DAYS = 62;
const MAX_RESULT = 20_000;

export function shiftDate(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The days a lookup covers: today and the two weeks after it unless asked, never more than HOST_MAX_DAYS. */
export function hostRange(input: { date_from?: string; date_to?: string }, today: string): { from: string; to: string } {
  const from = input.date_from ?? today;
  let to = input.date_to ?? shiftDate(from, 14);
  if (to < from) to = from;
  const cap = shiftDate(from, HOST_MAX_DAYS);
  return { from, to: to > cap ? cap : to };
}

const time = (t: string | null) => (t ? t.slice(0, 5) : null);
const tally = (items: string[]) => {
  const out: Record<string, number> = {};
  for (const i of items) out[i] = (out[i] ?? 0) + 1;
  return out;
};

type Lookup<S extends z.ZodType> = {
  description: string;
  input: S;
  parameters: Record<string, unknown>;
  run: (input: z.infer<S>, ctx: HostLookupContext) => Promise<unknown>;
};
const lookup = <S extends z.ZodType>(def: Lookup<S>) => def;

const LOOKUPS = {
  find_jobs: lookup({
    description:
      "Finds jobs (one league's photo day job in one season) by words in the job or league name, or lists the jobs with photo days coming up. Returns each job's name, league, status, production stage, season and first and last photo day. Use it to get a job's id before get_job.",
    input: z.object({ search: z.string().max(100).optional(), upcoming_only: z.boolean().optional() }),
    parameters: {
      type: "object",
      properties: {
        search: { type: "string", description: "Words from the job or league name" },
        upcoming_only: { type: "boolean", description: "Only jobs with a photo day today or later" },
      },
    },
    run: async (i, { supabase, today }) => {
      let q = supabase
        .from("job_overview")
        .select("id, name, org_name, status, production_stage, season, first_date, last_date, photo_day_count, expected_teams, sports")
        .order("first_date", { ascending: true, nullsFirst: false })
        .limit(20);
      const s = i.search ? safeSearch(i.search) : "";
      if (s) q = q.or(`name.ilike.%${s}%,org_name.ilike.%${s}%`);
      if (i.upcoming_only || !s) q = q.gte("last_date", today);
      const { data, error } = await q;
      if (error) throw error;
      return { jobs: data };
    },
  }),

  get_job: lookup({
    description:
      "One job in detail: status, production stage, its photo days and what each still needs (agreement, planning form, roster, schedule), crew shifts filled and open, and its open tasks. Needs the job's id from find_jobs.",
    input: z.object({ job_id: z.uuid() }),
    parameters: { type: "object", properties: { job_id: { type: "string", description: "The job's id from find_jobs" } }, required: ["job_id"] },
    run: async ({ job_id }, { supabase }) => {
      const [job, days, ready, shifts, tasks, roster] = await Promise.all([
        supabase.from("jobs").select("id, name, status, production_stage, production_stage_since, sports, delivery_method, lab, expected_teams, expected_subjects, organizations(name)").eq("id", job_id).maybeSingle(),
        supabase.from("photo_days").select("id, date, status, start_time, end_time, label, location_name, city, indoor, stations").eq("job_id", job_id).order("date"),
        supabase.from("photo_day_readiness").select("photo_day_id, agreement_signed, planning_form, roster, schedule").eq("job_id", job_id),
        supabase.from("shifts").select("photo_day_id, status").eq("job_id", job_id).neq("status", "cancelled").limit(500),
        supabase.from("tasks").select("title, status, due_on").eq("job_id", job_id).in("status", ["todo", "in_progress", "waiting"]).order("due_on", { nullsFirst: false }).limit(25),
        supabase.from("roster_versions").select("subject_count, team_count").eq("job_id", job_id).order("version", { ascending: false }).limit(1),
      ]);
      if (job.error) throw job.error;
      if (!job.data) return { found: false };
      const readyBy = new Map((ready.data ?? []).map((r) => [r.photo_day_id, r]));
      return {
        job: job.data,
        roster: roster.data?.[0] ?? null,
        photo_days: (days.data ?? []).map((d) => {
          const r = readyBy.get(d.id);
          const live = (shifts.data ?? []).filter((s) => s.photo_day_id === d.id);
          return {
            date: d.date,
            status: d.status,
            start: time(d.start_time),
            end: time(d.end_time),
            label: d.label,
            place: d.location_name,
            city: d.city,
            indoor: d.indoor,
            stations: d.stations,
            still_needs: r ? (["agreement_signed", "planning_form", "roster", "schedule"] as const).filter((k) => !r[k]).map((k) => k.replace("_signed", "").replace("_", " ")) : null,
            shifts: { total: live.length, filled: live.filter((s) => s.status === "filled").length },
          };
        }),
        open_tasks: tasks.data,
      };
    },
  }),

  calendar: lookup({
    description:
      "What is on the calendar between two dates: every photo day with its job, place, time, stations and what it still needs, plus how many makeup sessions are booked each day. Use for what is coming up, what is on a given day, and what is not ready.",
    input: range,
    parameters: RANGE_PARAMS,
    run: async (i, { supabase, today }) => {
      const { from, to } = hostRange(i, today);
      const [days, ready, makeups] = await Promise.all([
        supabase.from("photo_days").select("id, date, status, start_time, end_time, label, location_name, city, stations, jobs(name)").gte("date", from).lte("date", to).neq("status", "cancelled").order("date").limit(150),
        supabase.from("photo_day_readiness").select("photo_day_id, agreement_signed, planning_form, roster, schedule").gte("date", from).lte("date", to).limit(150),
        supabase.from("makeup_bookings").select("date").gte("date", from).lte("date", to).eq("status", "booked").limit(1000),
      ]);
      if (days.error) throw days.error;
      const readyBy = new Map((ready.data ?? []).map((r) => [r.photo_day_id, r]));
      return {
        from,
        to,
        photo_days: (days.data ?? []).map((d) => {
          const r = readyBy.get(d.id);
          return {
            date: d.date,
            job: (d.jobs as { name: string } | null)?.name ?? null,
            status: d.status,
            start: time(d.start_time),
            end: time(d.end_time),
            label: d.label,
            place: d.location_name,
            city: d.city,
            stations: d.stations,
            still_needs: r ? (["agreement_signed", "planning_form", "roster", "schedule"] as const).filter((k) => !r[k]).map((k) => k.replace("_signed", "").replace("_", " ")) : null,
          };
        }),
        makeup_sessions_by_day: tally((makeups.data ?? []).map((m) => m.date)),
      };
    },
  }),

  production_status: lookup({
    description:
      "Where production stands: every job in production or at the lab, its stage and how long it has been there, how many production steps are done, the next open step and its due date, and steps past due.",
    input: z.object({}),
    parameters: { type: "object", properties: {} },
    run: async (_i, { supabase, today }) => {
      const { data: jobs, error } = await supabase
        .from("jobs")
        .select("id, name, status, lab, production_stage, production_stage_since")
        .in("status", ["in_production", "at_lab"])
        .order("production_stage_since", { ascending: true, nullsFirst: false })
        .limit(200);
      if (error) throw error;
      const working = (jobs ?? []).filter((j) => j.status === "in_production").map((j) => j.id);
      const { data: steps } = working.length
        ? await supabase
            .from("tasks")
            .select("job_id, title, status, due_on, playbook_steps!inner(position, playbooks!inner(kind))")
            .in("job_id", working)
            .eq("playbook_steps.playbooks.kind", "production")
            .limit(10000)
        : { data: [] };
      return {
        today,
        jobs: (jobs ?? []).map((j) => {
          const mine = (steps ?? []).filter((s) => s.job_id === j.id && s.status !== "cancelled").sort((a, b) => Number(a.playbook_steps.position) - Number(b.playbook_steps.position));
          const open = mine.filter((s) => s.status !== "done");
          return {
            job: j.name,
            status: j.status,
            lab: j.lab,
            stage: j.production_stage,
            in_stage_since: j.production_stage_since?.slice(0, 10) ?? null,
            steps_done: mine.length - open.length,
            steps_total: mine.length,
            next_step: open[0] ? { title: open[0].title, due: open[0].due_on } : null,
            past_due: open.filter((s) => s.due_on && s.due_on < today).map((s) => ({ title: s.title, due: s.due_on })),
          };
        }),
      };
    },
  }),

  makeups: lookup({
    description:
      "Makeup and retake sessions booked between two dates: each session's day, time, kind, league and team, and how far its follow-up has got (imported, uploaded, added to team, emailed, sent to lab). No family names are given.",
    input: range,
    parameters: RANGE_PARAMS,
    run: async (i, { supabase, today }) => {
      const { from, to } = hostRange(i, today);
      const { data, error } = await supabase
        .from("makeup_bookings")
        .select("date, start_time, minutes, kind, league, team, status, imported, uploaded, added_to_team, email_sent, lab_sent")
        .gte("date", from)
        .lte("date", to)
        .order("date")
        .order("start_time")
        .limit(200);
      if (error) throw error;
      const rows = data ?? [];
      return {
        from,
        to,
        booked: rows.filter((r) => r.status === "booked").length,
        cancelled: rows.filter((r) => r.status === "cancelled").length,
        sessions: rows
          .filter((r) => r.status !== "cancelled")
          .map((r) => ({
            date: r.date,
            time: time(r.start_time),
            kind: r.kind,
            league: r.league,
            team: r.team,
            status: r.status,
            still_to_do: [!r.imported && "import", !r.uploaded && "upload", !r.added_to_team && "add to team", !r.email_sent && "email", !r.lab_sent && "send to lab"].filter(Boolean),
          })),
      };
    },
  }),

  staffing: lookup({
    description:
      "Crew staffing for the photo days between two dates: for each photo day, its job, the shifts by position, who is on each filled shift and how many shifts are still open or not yet published.",
    input: range,
    parameters: RANGE_PARAMS,
    run: async (i, { supabase, today }) => {
      const { from, to } = hostRange(i, today);
      const { data: days, error } = await supabase
        .from("photo_days")
        .select("id, date, start_time, location_name, jobs(name), shifts(position, station, status, start_time, end_time, crew_members!shifts_crew_member_id_fkey(full_name))")
        .gte("date", from)
        .lte("date", to)
        .neq("status", "cancelled")
        .order("date")
        .limit(100);
      if (error) throw error;
      return {
        from,
        to,
        photo_days: (days ?? []).map((d) => {
          const live = (d.shifts ?? []).filter((s) => s.status !== "cancelled");
          return {
            date: d.date,
            job: (d.jobs as { name: string } | null)?.name ?? null,
            place: d.location_name,
            shifts_total: live.length,
            open: live.filter((s) => s.status === "open").length,
            not_published: live.filter((s) => s.status === "draft").length,
            open_positions: tally(live.filter((s) => s.status !== "filled").map((s) => s.position)),
            crew: live
              .filter((s) => s.status === "filled")
              .map((s) => ({ name: (s.crew_members as { full_name: string } | null)?.full_name ?? "someone", position: s.position, station: s.station, start: time(s.start_time), end: time(s.end_time) })),
          };
        }),
      };
    },
  }),
};

export type HostLookupName = keyof typeof LOOKUPS;
export const HOST_LOOKUP_NAMES = Object.keys(LOOKUPS) as HostLookupName[];

/** The lookups as Nuance tools, in a fixed order so the reviewed tool list never shifts. */
export const HOST_LOOKUP_TOOLS: NuanceLiveTool[] = Object.entries(LOOKUPS).map(([name, l]) => ({
  type: "function",
  name,
  description: l.description,
  parameters: l.parameters,
}));

// Anything shaped like a phone number is blanked before a result leaves:
// Nuance ends a call when a tool result carries one, and the host has no
// reason to read one out. Dates (2026-12-10) and times (09:30) do not match.
const PHONE = /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]\d{3}[\s.-]\d{4}\b|\b\d{10}\b/g;
export const withoutPhones = (text: string) => text.replace(PHONE, "[number left out]");

/** Runs one lookup. Bad input and failed reads come back as an error the host can say, never a throw. */
export async function runHostLookup(name: string, rawInput: unknown, ctx: HostLookupContext): Promise<Record<string, unknown>> {
  if (!Object.hasOwn(LOOKUPS, name)) return { error: { message: `There is no lookup called ${name}.` } };
  const def = LOOKUPS[name as HostLookupName] as Lookup<z.ZodType>;
  const parsed = def.input.safeParse(rawInput ?? {});
  if (!parsed.success) return { error: { message: "That lookup was not asked for correctly. Dates are written YYYY-MM-DD." } };
  try {
    const text = withoutPhones(JSON.stringify(await def.run(parsed.data, ctx)));
    if (text.length > MAX_RESULT) return { error: { message: "That is too much to read out at once. Ask for fewer days or one job." } };
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { error: { message: "The records could not be read just now." } };
  }
}
