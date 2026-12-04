import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/database.types";

export type AppRole = Database["public"]["Enums"]["app_role"];

export const STAFF_ROLES: readonly AppRole[] = ["owner", "admin", "office", "support", "crew"];
/** The people who work at a desk: everyone but crew. In-app notices are theirs. */
export const DESK_ROLES: readonly AppRole[] = ["owner", "admin", "office", "support"];
export const OFFICE_ROLES: readonly AppRole[] = ["owner", "admin", "office"];
export const ADMIN_ROLES: readonly AppRole[] = ["owner", "admin"];

export type Viewer = {
  id: string;
  email: string;
  name: string;
  companyId: string | null;
  companyName: string | null;
  companySlug: string | null;
  timeZone: string;
  roles: AppRole[];
};

export function hasAnyRole(viewer: Pick<Viewer, "roles">, allowed: readonly AppRole[]) {
  return viewer.roles.some((r) => allowed.includes(r));
}

/** The signed-in person, or null. Cached for one request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  // One question for the person, their roles and their company: this runs on
  // every page, so it is not asked in three parts.
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, company_id, profile_roles(role), companies(name, slug, time_zone)")
    .eq("id", user.id)
    .maybeSingle();
  const roleRows = (profile?.profile_roles ?? []) as { role: AppRole }[];
  const company = (profile?.companies ?? null) as { name: string; slug: string; time_zone: string | null } | null;
  const companyName = company?.name ?? null;
  const companySlug = company?.slug ?? null;
  const timeZone = company?.time_zone ?? "America/New_York";

  return {
    id: user.id,
    email: profile?.email ?? user.email ?? "",
    name: profile?.full_name ?? user.email ?? "",
    companyId: profile?.company_id ?? null,
    companyName,
    companySlug,
    timeZone,
    roles: roleRows.map((r) => r.role),
  };
});

/** For staff screens: signed in, with at least one staff role. */
export async function requireStaff(allowed: readonly AppRole[] = STAFF_ROLES) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (viewer.companyId && !hasAnyRole(viewer, STAFF_ROLES) && viewer.roles.includes("coordinator")) {
    redirect("/portal");
  }
  if (!viewer.companyId || !hasAnyRole(viewer, STAFF_ROLES)) redirect("/waiting");
  if (!hasAnyRole(viewer, allowed)) redirect("/");
  return viewer as Viewer & { companyId: string };
}

/** For portal screens: a league coordinator, or staff looking at what they see. */
export async function requirePortalViewer() {
  const viewer = await getViewer();
  if (!viewer) redirect("/p/expired?reason=signin");
  if (!viewer.companyId) redirect("/waiting");
  const staff = hasAnyRole(viewer, STAFF_ROLES);
  if (!staff && !viewer.roles.includes("coordinator")) redirect("/waiting");
  return { ...viewer, companyId: viewer.companyId, staff };
}
