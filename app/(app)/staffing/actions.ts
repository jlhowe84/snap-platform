"use server";

import { savedMessages } from "@/lib/messages/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { OFFICE_ROLES, requireStaff, type Viewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { liveSiteUrl } from "@/lib/site-url";
import { POSITION_LABEL, SHIFT_POSITIONS, clashingShift, nextWave, offDayTimes, planShifts, sameTime } from "@/lib/staffing/plan";
import { CREW_NOTICE_KEY, crewNotice, firstNameOf, type CrewNoticeKind } from "@/lib/staffing/notices";
import { formatTime } from "@/lib/dates";
import { logOfferTexts } from "@/lib/sms/offers";
import { groupMovedText, groupStartText } from "@/lib/sms/group-text";
import { closeGroupAtCarrier, openGroup, sendGroupMessages } from "@/lib/sms/groups";

// Shifts for a photo day. Owner, admin and office publish and assign; RLS
// says the same. Crew answer offers on their own page (/shifts).

export type StaffingState = { ok: boolean; message: string } | null;

const id = z.uuid();
const time = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().regex(/^\d{2}:\d{2}$/).optional());
const count = z.coerce.number().int().min(0).max(40);

function refresh(dayId: string) {
  revalidatePath("/staffing");
  revalidatePath(`/staffing/${dayId}`);
}

/**
 * Queue a note to the crew member the office just put on a shift, took off
 * one, or whose shift times it changed (`was` is the times before). It waits
 * in the approval queue; nothing is sent from here. True when one was queued.
 */
async function queueCrewNotice(
  viewer: Viewer,
  shiftId: string,
  crewMemberId: string,
  kind: CrewNoticeKind,
  was?: { start_time: string | null; end_time: string | null },
): Promise<boolean> {
  const supabase = await createClient();
  const [{ data: s }, { data: c }] = await Promise.all([
    supabase
      .from("shifts")
      .select("id, job_id, photo_day_id, position, start_time, end_time, photo_days(date, location_name, city, state), jobs(name)")
      .eq("id", shiftId)
      .maybeSingle(),
    supabase.from("crew_members").select("full_name, email").eq("id", crewMemberId).maybeSingle(),
  ]);
  if (!s || !c?.email || !s.photo_days || !s.jobs) return false;
  // The link goes out in a message, so it opens the live site.
  const base = liveSiteUrl(await headers());
  const draft = crewNotice({
    kind,
    firstName: firstNameOf(c.full_name),
    jobName: s.jobs.name,
    date: s.photo_days.date,
    position: s.position,
    startTime: s.start_time,
    endTime: s.end_time,
    wasStartTime: was?.start_time,
    wasEndTime: was?.end_time,
    place: [s.photo_days.location_name, s.photo_days.city, s.photo_days.state].filter(Boolean).join(", ") || null,
    shiftsUrl: `${base}/shifts`,
    companyName: viewer.companyName,
  }, await savedMessages(supabase));
  const { error } = await supabase.from("agent_actions").insert({
    company_id: viewer.companyId!,
    action_type_key: CREW_NOTICE_KEY,
    actor_kind: "person",
    actor_id: viewer.id,
    status: "proposed",
    draft: { to: [c.email], ...draft },
    record_refs: { job_id: s.job_id, photo_day_id: s.photo_day_id, shift_id: s.id, crew_member_id: crewMemberId, kind },
  });
  return !error;
}

const Plan = z.object({
  photographer: count,
  poser: count,
  coordinator: count,
  photo_attendant: count,
  start_time: time,
  end_time: time,
});

export async function addShifts(dayId: string, _prev: StaffingState, form: FormData): Promise<StaffingState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  const day = id.safeParse(dayId);
  const p = Plan.safeParse(Object.fromEntries(["start_time", "end_time", ...SHIFT_POSITIONS].map((k) => [k, form.get(k) ?? ""])));
  if (!day.success || !p.success) return { ok: false, message: "Check the counts and times." };
  if (p.data.start_time && p.data.end_time && p.data.end_time <= p.data.start_time) {
    return { ok: false, message: "The end time must be after the start time." };
  }
  const supabase = await createClient();
  const { data: pd } = await supabase.from("photo_days").select("id, job_id, stations").eq("id", day.data).maybeSingle();
  if (!pd) return { ok: false, message: "That photo day was not found." };
  const plan = planShifts(p.data, pd.stations);
  if (!plan.length) return { ok: false, message: "Add at least one shift." };
  const { error } = await supabase.from("shifts").insert(
    plan.map((s) => ({
      company_id: viewer.companyId,
      job_id: pd.job_id,
      photo_day_id: pd.id,
      position: s.position,
      station: s.station,
      start_time: p.data.start_time ?? null,
      end_time: p.data.end_time ?? null,
      created_by: viewer.id,
    })),
  );
  if (error) return { ok: false, message: "The shifts could not be added." };
  refresh(pd.id);
  return { ok: true, message: `Added ${plan.length} shift${plan.length === 1 ? "" : "s"}. They stay hidden from crew until you publish.` };
}

/** Publish every unpublished shift on the day, to Level 1 first. */
export async function publishShifts(dayId: string) {
  const viewer = await requireStaff(OFFICE_ROLES);
  const day = id.parse(dayId);
  const supabase = await createClient();
  await supabase.from("shifts").update({ status: "open", open_level: 1 }).eq("photo_day_id", day).eq("status", "draft");
  await textOffers(viewer, day);
  refresh(day);
}

/** Crew who can now take a shift, and said yes to texts, are told. A text problem never stops the publish. */
async function textOffers(viewer: Viewer, dayId: string) {
  await logOfferTexts(viewer.companyId!, viewer.companyName, dayId, liveSiteUrl(await headers())).catch(() => undefined);
}

/** Open every open shift on the day to the next Level. */
export async function openNextWave(dayId: string) {
  const viewer = await requireStaff(OFFICE_ROLES);
  const day = id.parse(dayId);
  const supabase = await createClient();
  const { data: open } = await supabase.from("shifts").select("id, open_level").eq("photo_day_id", day).eq("status", "open");
  for (const s of open ?? []) {
    if (s.open_level == null) continue;
    await supabase.from("shifts").update({ open_level: nextWave(s.open_level) }).eq("id", s.id).eq("status", "open");
  }
  await textOffers(viewer, day);
  refresh(day);
}

export async function assignShift(dayId: string, shiftId: string, form: FormData) {
  const viewer = await requireStaff(OFFICE_ROLES);
  const day = id.parse(dayId);
  const shift = id.parse(shiftId);
  const crew = id.safeParse(form.get("crew_member_id"));
  const supabase = await createClient();
  if (!crew.success) return;
  const { data: done } = await supabase
    .from("shifts")
    .update({ status: "filled", crew_member_id: crew.data, filled_by: "office" })
    .eq("id", shift)
    .in("status", ["draft", "open"])
    .select("id");
  if (done?.length) await queueCrewNotice(viewer, shift, crew.data, "added");
  refresh(day);
}

/** Take the person off and put the shift back up, to everyone. */
export async function releaseShift(dayId: string, shiftId: string) {
  const viewer = await requireStaff(OFFICE_ROLES);
  const day = id.parse(dayId);
  const shift = id.parse(shiftId);
  const supabase = await createClient();
  const { data: before } = await supabase.from("shifts").select("crew_member_id").eq("id", shift).maybeSingle();
  const { data: done } = await supabase
    .from("shifts")
    .update({ status: "open", crew_member_id: null, open_level: null })
    .eq("id", shift)
    .eq("status", "filled")
    .select("id");
  if (done?.length && before?.crew_member_id) await queueCrewNotice(viewer, shift, before.crew_member_id, "removed");
  refresh(day);
}

export async function cancelShift(dayId: string, shiftId: string) {
  const viewer = await requireStaff(OFFICE_ROLES);
  const day = id.parse(dayId);
  const supabase = await createClient();
  const shift = id.parse(shiftId);
  const { data: before } = await supabase.from("shifts").select("crew_member_id, status").eq("id", shift).maybeSingle();
  // An unpublished shift nobody has seen is removed; anything else is kept as cancelled.
  const { data: removed } = await supabase.from("shifts").delete().eq("id", shift).eq("status", "draft").select("id");
  if (!removed?.length) {
    await supabase.from("shifts").update({ status: "cancelled", crew_member_id: null, open_level: null }).eq("id", shift);
    if (before?.status === "filled" && before.crew_member_id) await queueCrewNotice(viewer, shift, before.crew_member_id, "removed");
  }
  refresh(day);
}

/** Take a cancelled shift off the list for good. Only cancelled shifts qualify. */
export async function removeCancelledShift(dayId: string, shiftId: string) {
  await requireStaff(OFFICE_ROLES);
  const day = id.parse(dayId);
  const supabase = await createClient();
  await supabase.from("shifts").delete().eq("id", id.parse(shiftId)).eq("photo_day_id", day).eq("status", "cancelled");
  refresh(day);
}

/** Take every cancelled shift on a photo day off the list. */
export async function removeAllCancelledShifts(dayId: string) {
  await requireStaff(OFFICE_ROLES);
  const day = id.parse(dayId);
  const supabase = await createClient();
  await supabase.from("shifts").delete().eq("photo_day_id", day).eq("status", "cancelled");
  refresh(day);
}

// ---------------------------------------------------------------------------
// Changing a shift's times after it was made: one shift by hand, or every
// shift on the day to the photo day's times. A filled shift cannot move onto
// another shift its person holds that date (the rule crew are held to when
// they take a shift), and the person is told through the approval queue.
// ---------------------------------------------------------------------------

type ShiftForTimes = {
  id: string;
  position: string;
  station: number | null;
  status: string;
  start_time: string | null;
  end_time: string | null;
  crew_member_id: string | null;
  crew_members: { full_name: string } | null;
};
type Hours = { start_time: string | null; end_time: string | null };
type TimeChange = { changed: boolean; noticed: boolean; clash: string | null; failed: boolean };

const span = (h: Hours) => [formatTime(h.start_time), formatTime(h.end_time)].filter(Boolean).join(" to ");
const SHIFT_FOR_TIMES = "id, position, station, status, start_time, end_time, crew_member_id, crew_members!shifts_crew_member_id_fkey(full_name)";

async function changeShiftTimes(viewer: Viewer, date: string, shift: ShiftForTimes, to: Hours): Promise<TimeChange> {
  const none = { changed: false, noticed: false, clash: null, failed: false };
  if (sameTime(shift.start_time, to.start_time) && sameTime(shift.end_time, to.end_time)) return none;
  const supabase = await createClient();
  if (shift.status === "filled" && shift.crew_member_id) {
    const { data: held } = await supabase
      .from("shifts")
      .select("id, start_time, end_time, photo_days!inner(date), jobs(name)")
      .eq("crew_member_id", shift.crew_member_id)
      .eq("status", "filled")
      .eq("photo_days.date", date)
      .neq("id", shift.id);
    const other = clashingShift(
      { date, ...to },
      (held ?? []).map((h) => ({ date, start_time: h.start_time, end_time: h.end_time, job: h.jobs?.name ?? "another job" })),
    );
    if (other) {
      const name = shift.crew_members?.full_name ?? "The person on it";
      return { ...none, clash: `${name} is also on ${other.job}${span(other) ? `, ${span(other)},` : ""} that day` };
    }
  }
  const { data: done } = await supabase
    .from("shifts")
    .update({ start_time: to.start_time, end_time: to.end_time })
    .eq("id", shift.id)
    .neq("status", "cancelled")
    .select("id");
  if (!done?.length) return { ...none, failed: true };
  const noticed =
    shift.status === "filled" && shift.crew_member_id
      ? await queueCrewNotice(viewer, shift.id, shift.crew_member_id, "changed", { start_time: shift.start_time, end_time: shift.end_time })
      : false;
  return { changed: true, noticed, clash: null, failed: false };
}

const noticeLine = (n: number) => (n === 0 ? "" : n === 1 ? " Their notice is waiting in the approval queue." : ` ${n} notices are waiting in the approval queue.`);

/** Change one shift's start and end times. Both blank means it follows the photo day. */
export async function updateShiftTimes(dayId: string, shiftId: string, _prev: StaffingState, form: FormData): Promise<StaffingState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  const ids = z.object({ day: id, shift: id }).safeParse({ day: dayId, shift: shiftId });
  const t = z.object({ start_time: time, end_time: time }).safeParse({ start_time: form.get("start_time") ?? "", end_time: form.get("end_time") ?? "" });
  if (!ids.success || !t.success) return { ok: false, message: "Check the times." };
  const to: Hours = { start_time: t.data.start_time ?? null, end_time: t.data.end_time ?? null };
  if (!to.start_time !== !to.end_time) return { ok: false, message: "Give both a start and an end time, or leave both blank to follow the photo day." };
  if (to.start_time && to.end_time && to.end_time <= to.start_time) return { ok: false, message: "The end time must be after the start time." };
  const supabase = await createClient();
  const [{ data: day }, { data: shift }] = await Promise.all([
    supabase.from("photo_days").select("id, date").eq("id", ids.data.day).maybeSingle(),
    supabase.from("shifts").select(SHIFT_FOR_TIMES).eq("id", ids.data.shift).eq("photo_day_id", ids.data.day).maybeSingle(),
  ]);
  if (!day || !shift) return { ok: false, message: "That shift was not found." };
  if (shift.status === "cancelled") return { ok: false, message: "A cancelled shift cannot be changed." };
  const result = await changeShiftTimes(viewer, day.date, shift, to);
  if (result.clash) return { ok: false, message: `${result.clash}, and the new times overlap it. Take them off one of the two first.` };
  if (result.failed) return { ok: false, message: "The times could not be saved." };
  if (!result.changed) return { ok: true, message: "Those are already the shift's times." };
  refresh(day.id);
  return { ok: true, message: `Times saved.${noticeLine(result.noticed ? 1 : 0)}` };
}

/** Move every shift on the day that has other times to the photo day's current times. */
export async function matchShiftsToDay(dayId: string, _prev: StaffingState, _form: FormData): Promise<StaffingState> {
  void _form;
  const viewer = await requireStaff(OFFICE_ROLES);
  const parsed = id.safeParse(dayId);
  if (!parsed.success) return { ok: false, message: "That photo day was not found." };
  const supabase = await createClient();
  const [{ data: day }, { data: shifts }] = await Promise.all([
    supabase.from("photo_days").select("id, date, start_time, end_time").eq("id", parsed.data).maybeSingle(),
    supabase.from("shifts").select(SHIFT_FOR_TIMES).eq("photo_day_id", parsed.data).neq("status", "cancelled"),
  ]);
  if (!day) return { ok: false, message: "That photo day was not found." };
  if (!day.start_time || !day.end_time) return { ok: false, message: "The photo day has no start and end time yet. Set them on the job first." };
  const off = (shifts ?? []).filter((s) => offDayTimes(s, day));
  if (!off.length) return { ok: true, message: "Every shift already has the day's times." };
  let changed = 0;
  let noticed = 0;
  const left: string[] = [];
  for (const s of off) {
    const r = await changeShiftTimes(viewer, day.date, s, { start_time: day.start_time, end_time: day.end_time });
    if (r.changed) changed += 1;
    if (r.noticed) noticed += 1;
    if (r.clash) left.push(r.clash);
    else if (r.failed) left.push(`the ${(POSITION_LABEL[s.position] ?? s.position).toLowerCase()} shift could not be saved`);
  }
  refresh(day.id);
  const done = changed ? `Moved ${changed} shift${changed === 1 ? "" : "s"} to ${span(day)}.${noticeLine(noticed)}` : "No shifts were moved.";
  if (!left.length) return { ok: true, message: done };
  return { ok: false, message: `${done} Left as ${left.length === 1 ? "it was" : "they were"}: ${left.join("; ")}. The new times would overlap, so take them off one of the two first.` };
}

const Direct = z.object({
  crew: id,
  position: z.enum(SHIFT_POSITIONS),
  start_time: time,
  end_time: time,
});

/**
 * Put someone straight on a photo day, with no offer: a filled shift in the
 * office's name. The crew member gets a notice through the approval queue.
 */
export async function assignDirect(dayId: string, _prev: StaffingState, form: FormData): Promise<StaffingState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  const day = id.safeParse(dayId);
  const d = Direct.safeParse({
    crew: form.get("crew_member_id"),
    position: form.get("position"),
    start_time: form.get("start_time") ?? "",
    end_time: form.get("end_time") ?? "",
  });
  if (!day.success || !d.success) return { ok: false, message: "Pick a person and a position." };
  if (d.data.start_time && d.data.end_time && d.data.end_time <= d.data.start_time) {
    return { ok: false, message: "The end time must be after the start time." };
  }
  const supabase = await createClient();
  const { data: pd } = await supabase.from("photo_days").select("id, job_id, start_time, end_time").eq("id", day.data).maybeSingle();
  if (!pd) return { ok: false, message: "That photo day was not found." };
  const { data: taken } = await supabase
    .from("shifts")
    .select("id")
    .eq("photo_day_id", pd.id)
    .eq("crew_member_id", d.data.crew)
    .neq("status", "cancelled")
    .limit(1);
  if (taken?.length) return { ok: false, message: "They are already on this day." };
  const { data: row, error } = await supabase
    .from("shifts")
    .insert({
      company_id: viewer.companyId!,
      job_id: pd.job_id,
      photo_day_id: pd.id,
      position: d.data.position,
      status: "filled",
      crew_member_id: d.data.crew,
      filled_by: "office",
      start_time: d.data.start_time ?? pd.start_time,
      end_time: d.data.end_time ?? pd.end_time,
      created_by: viewer.id,
    })
    .select("id")
    .single();
  if (error || !row) return { ok: false, message: "They could not be added. They may already work another shift that day." };
  await queueCrewNotice(viewer, row.id, d.data.crew, "added");
  refresh(pd.id);
  revalidatePath(`/jobs/${pd.job_id}`);
  return { ok: true, message: "Added. Their notice is waiting in the approval queue." };
}

// ---------------------------------------------------------------------------
// The photo day's group text. The database functions check the role and pick
// the crew; the carrier work then runs as the server (lib/sms/groups.ts),
// through the text guard.
// ---------------------------------------------------------------------------

type DayForGroup = { date: string; start_time: string | null; end_time: string | null; location_name: string | null; city: string | null; jobs: { name: string } };

async function dayForGroup(dayId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("photo_days").select("date, start_time, end_time, location_name, city, jobs!inner(name)").eq("id", dayId).maybeSingle();
  return { supabase, day: data as DayForGroup | null };
}

async function beginGroup(viewer: Viewer, dayId: string): Promise<StaffingState> {
  const { supabase, day } = await dayForGroup(dayId);
  if (!day || !viewer.companyId) return { ok: false, message: "That photo day was not found." };
  const base = liveSiteUrl(await headers());
  const firstBody = groupStartText(
    {
      company: viewer.companyName,
      jobName: day.jobs.name,
      date: day.date,
      startTime: day.start_time,
      endTime: day.end_time,
      place: [day.location_name, day.city].filter(Boolean).join(", ") || null,
      link: `${base}/field/${dayId}`,
    },
    await savedMessages(supabase),
  );
  const { data: groupId, error } = await supabase.rpc("start_text_group", { p_photo_day_id: dayId, p_first_body: firstBody });
  if (error || !groupId) return { ok: false, message: `The group text could not start: ${error?.message ?? "nothing was saved"}.` };
  const opened = await openGroup(viewer.companyId, groupId, `${base}/api/sms/group`);
  if (!opened.ok) return { ok: false, message: `The group text could not start: ${opened.reason}.` };
  return {
    ok: true,
    message: opened.test
      ? `Test mode: the group text went to the ${opened.count} test number${opened.count === 1 ? "" : "s"}, not the crew.`
      : `Group text started with ${opened.count} crew.`,
  };
}

export async function startGroupText(dayId: string, _prev: StaffingState, _form: FormData): Promise<StaffingState> {
  void _form;
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!id.safeParse(dayId).success) return { ok: false, message: "That photo day was not found." };
  const result = await beginGroup(viewer, dayId);
  refresh(dayId);
  return result;
}

export async function postGroupText(dayId: string, groupId: string, _prev: StaffingState, form: FormData): Promise<StaffingState> {
  const viewer = await requireStaff(OFFICE_ROLES);
  const body = z.string().trim().min(1).max(1000).safeParse(form.get("body"));
  if (!viewer.companyId || !id.safeParse(groupId).success) return { ok: false, message: "That group text was not found." };
  if (!body.success) return { ok: false, message: "Write a message of up to 1,000 characters." };
  const supabase = await createClient();
  const { data: messageId, error } = await supabase.rpc("post_text_group_message", { p_group_id: groupId, p_body: body.data });
  if (error || !messageId) return { ok: false, message: `The message was not sent: ${error?.message ?? "nothing was saved"}.` };
  const sent = await sendGroupMessages(viewer.companyId, [messageId]);
  refresh(dayId);
  return sent.sent ? { ok: true, message: "Sent to the group." } : { ok: false, message: "The message was saved but the carrier did not send it. The reason is beside it." };
}

async function endGroup(viewer: Viewer, groupId: string, lastLine: string | null): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_text_group", { p_group_id: groupId });
  if (error) return error.message;
  await closeGroupAtCarrier(viewer.companyId!, groupId, lastLine);
  return null;
}

export async function closeGroupText(dayId: string, groupId: string, _prev: StaffingState, _form: FormData): Promise<StaffingState> {
  void _form;
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!viewer.companyId || !id.safeParse(groupId).success) return { ok: false, message: "That group text was not found." };
  const problem = await endGroup(viewer, groupId, null);
  refresh(dayId);
  return problem ? { ok: false, message: `The group text was not closed: ${problem}.` } : { ok: true, message: "Group text closed. Nothing more is sent to it." };
}

/** The crew changed: say so in the old group, close it, and start a new one with the people now on the day. */
export async function updateGroupText(dayId: string, groupId: string, _prev: StaffingState, _form: FormData): Promise<StaffingState> {
  void _form;
  const viewer = await requireStaff(OFFICE_ROLES);
  if (!viewer.companyId || !id.safeParse(groupId).success || !id.safeParse(dayId).success) return { ok: false, message: "That group text was not found." };
  const { supabase, day } = await dayForGroup(dayId);
  if (!day) return { ok: false, message: "That photo day was not found." };
  const lastLine = groupMovedText({ company: viewer.companyName, jobName: day.jobs.name, date: day.date }, await savedMessages(supabase));
  const problem = await endGroup(viewer, groupId, lastLine);
  if (problem) {
    refresh(dayId);
    return { ok: false, message: `The old group text was not closed: ${problem}.` };
  }
  const result = await beginGroup(viewer, dayId);
  refresh(dayId);
  return result;
}
