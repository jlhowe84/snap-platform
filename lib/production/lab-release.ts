import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { todayIn } from "@/lib/dates";

// The release-day notice, run by the daily job (no signed-in person, so the
// service role). The owner of each open lab release step due today gets one
// notice; the database marks the step, so a second run does nothing.
export async function runLabReleaseReminders(): Promise<number> {
  const admin = createAdminClient();
  const { data: companies } = await admin.from("companies").select("id, time_zone");
  let total = 0;
  for (const company of companies ?? []) {
    const { data } = await admin.rpc("lab_release_reminders", { p_company: company.id, p_today: todayIn(company.time_zone) });
    total += data ?? 0;
  }
  return total;
}
