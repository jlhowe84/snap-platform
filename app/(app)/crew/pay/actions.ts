"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { basePay, isSystemNote } from "@/lib/staffing/pay";

// Payroll. Owner and admin only, and RLS says the same. A paid line is final.

export type PayRunState = { ok: boolean; message: string } | null;

const day = z.iso.date();
const Range = z.object({ from: day, to: day }).refine((r) => r.from <= r.to);

export async function addPayLines(_prev: PayRunState, form: FormData): Promise<PayRunState> {
  await requireStaff(ADMIN_ROLES);
  const r = Range.safeParse({ from: form.get("from"), to: form.get("to") });
  if (!r.success) return { ok: false, message: "Choose a start and end date." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_pay_lines", { p_from: r.data.from, p_to: r.data.to });
  if (error) return { ok: false, message: "Pay could not be added." };
  revalidatePath("/crew/pay");
  return { ok: true, message: data ? `Added ${data} pay line${data === 1 ? "" : "s"}.` : "Every shift worked in these dates already has pay." };
}

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const money = (min: number, max: number) => z.preprocess(blank, z.coerce.number().min(min).max(max).optional());
const Line = z.object({
  miles: z.coerce.number().min(0).max(9999),
  mileageAmount: money(0, 10000),
  rate: money(0, 10000),
  hours: z.preprocess(blank, z.coerce.number().min(0).max(24).optional()),
  adjustment: z.coerce.number().min(-10000).max(10000),
  note: z.string().trim().max(500),
});
const cents = (n: number) => Math.round(n * 100) / 100;

function readLine(form: FormData) {
  return Line.safeParse({
    miles: form.get("miles") || 0,
    mileageAmount: form.get("mileage_amount"),
    rate: form.get("rate"),
    hours: form.get("hours"),
    adjustment: form.get("adjustment") || 0,
    note: form.get("note") ?? "",
  });
}

/** True when a line is off its standard and so needs a reason. */
function offStandard(rate: number | null, standard: number | null, mileageAmount: number | null, adjustment: number) {
  return rate !== standard || mileageAmount != null || adjustment !== 0;
}

/** Save one line. Rate, hours, miles or a flat mileage amount, adjustment, reason. */
export async function savePayLine(lineId: string, _prev: PayRunState, form: FormData): Promise<PayRunState> {
  await requireStaff(ADMIN_ROLES);
  const id = z.uuid().parse(lineId);
  const l = readLine(form);
  if (!l.success) return { ok: false, message: "Check the numbers." };
  const supabase = await createClient();
  const { data: cur } = await supabase.from("pay_lines").select("rate, unit, hours, standard_rate, status").eq("id", id).maybeSingle();
  if (!cur) return { ok: false, message: "That line is gone." };
  if (cur.status === "paid") return { ok: false, message: "A paid line cannot be changed." };
  const unit = cur.unit ?? "hour";
  const rate = l.data.rate ?? (cur.rate == null ? null : Number(cur.rate));
  const hours = unit === "hour" ? (l.data.hours ?? (cur.hours == null ? null : Number(cur.hours))) : null;
  const mileageAmount = l.data.mileageAmount == null ? null : cents(l.data.mileageAmount);
  const adjustment = cents(l.data.adjustment);
  const standard = cur.standard_rate == null ? null : Number(cur.standard_rate);
  const note = isSystemNote(l.data.note) ? "" : l.data.note;
  if (offStandard(rate == null ? null : cents(rate), standard, mileageAmount, adjustment) && !note) {
    return { ok: false, message: "Add a reason: this line is off the standard rate or mileage." };
  }
  const { error } = await supabase
    .from("pay_lines")
    .update({
      rate: rate == null ? null : cents(rate),
      unit: rate == null ? cur.unit : unit,
      hours: hours == null ? null : cents(hours),
      base: basePay(rate, unit, hours),
      miles: l.data.miles,
      mileage_amount: mileageAmount,
      adjustment,
      note: note || null,
    })
    .eq("id", id)
    .neq("status", "paid");
  if (error) return { ok: false, message: "The line could not be saved." };
  revalidatePath("/crew/pay");
  return { ok: true, message: "Saved." };
}

const Manual = z.object({
  crewId: z.uuid(),
  workDate: day,
  description: z.string().trim().min(1).max(300),
  position: z.string().trim().max(60),
  unit: z.enum(["hour", "shift"]),
});

/** A line for work that is not a platform shift, such as a Party Booths event. */
export async function addManualPayLine(_prev: PayRunState, form: FormData): Promise<PayRunState> {
  const viewer = await requireStaff(ADMIN_ROLES);
  const m = Manual.safeParse({
    crewId: form.get("crew_id"),
    workDate: form.get("work_date"),
    description: form.get("description"),
    position: form.get("position") ?? "",
    unit: form.get("unit") || "hour",
  });
  const l = readLine(form);
  if (!m.success) return { ok: false, message: "Choose a person and a date, and say what the work was." };
  if (!l.success || l.data.rate == null) return { ok: false, message: "Enter a rate, and check the numbers." };
  if (m.data.unit === "hour" && l.data.hours == null) return { ok: false, message: "Enter the hours." };
  const hours = m.data.unit === "hour" ? cents(l.data.hours ?? 0) : null;
  if ((l.data.mileageAmount != null || l.data.adjustment !== 0) && !l.data.note) {
    return { ok: false, message: "Add a reason for the mileage amount or adjustment." };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("pay_lines").insert({
    company_id: viewer.companyId!, // the database sets it from the crew member either way
    crew_member_id: m.data.crewId,
    work_date: m.data.workDate,
    description: m.data.description,
    position: m.data.position || null,
    rate: cents(l.data.rate),
    standard_rate: cents(l.data.rate),
    unit: m.data.unit,
    hours,
    base: basePay(l.data.rate, m.data.unit, hours),
    miles: l.data.miles,
    mileage_amount: l.data.mileageAmount == null ? null : cents(l.data.mileageAmount),
    adjustment: cents(l.data.adjustment),
    note: l.data.note || null,
  });
  if (error) return { ok: false, message: "The pay line could not be added." };
  revalidatePath("/crew/pay");
  return { ok: true, message: "Pay line added." };
}

export async function setPayStatus(from: string, to: string, status: "approved" | "paid") {
  await requireStaff(ADMIN_ROLES);
  const r = Range.parse({ from, to });
  const supabase = await createClient();
  await supabase
    .from("pay_lines")
    .update({ status })
    .gte("work_date", r.from)
    .lte("work_date", r.to)
    .eq("status", status === "approved" ? "pending" : "approved");
  revalidatePath("/crew/pay");
}

export async function removePayLine(lineId: string) {
  await requireStaff(ADMIN_ROLES);
  const supabase = await createClient();
  await supabase.from("pay_lines").delete().eq("id", z.uuid().parse(lineId)).eq("status", "pending");
  revalidatePath("/crew/pay");
}
