import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { ADMIN_ROLES, hasAnyRole, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, PageHeader, cx } from "@/components/ui";
import { SUPPORT_ROLES } from "@/lib/support/labels";
import { cleanHtml } from "@/lib/mail/rich";
import { SignatureForm } from "./form";

export const metadata: Metadata = { title: "Email signature" };

// A person's own email signature. An owner or admin can also open anyone
// else's on the support desk, so the team's signatures match.
export default async function SignaturePage({ searchParams }: PageProps<"/support/signature">) {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const admin = hasAnyRole(viewer, ADMIN_ROLES);
  const asked = z.uuid().safeParse((await searchParams).person);
  const personId = admin && asked.success ? asked.data : viewer.id;
  const supabase = await createClient();
  const [{ data: person }, { data: people }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, signature_html").eq("id", personId).maybeSingle(),
    admin ? supabase.from("profiles").select("id, full_name, active, signature_html, profile_roles(role)").order("full_name") : Promise.resolve({ data: null }),
  ]);
  const desk = (people ?? []).filter(
    (p) => p.active && (p.profile_roles as { role: string }[]).some((r) => (SUPPORT_ROLES as readonly string[]).includes(r.role)),
  );
  const mine = personId === viewer.id;
  const shown = person ?? { id: viewer.id, full_name: viewer.name, signature_html: null };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Customers · Support" title={mine ? "My signature" : `Signature for ${shown.full_name ?? "this person"}`}>
        <Link href="/support" className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent">
          Back to the desk
        </Link>
      </PageHeader>
      {admin && desk.length > 1 && (
        <nav aria-label="People" className="mb-4 flex flex-wrap gap-2">
          {desk.map((p) => (
            <Link
              key={p.id}
              href={p.id === viewer.id ? "/support/signature" : `/support/signature?person=${p.id}`}
              aria-current={p.id === shown.id ? "page" : undefined}
              className={cx(
                "rounded-lg border px-3 py-1.5 text-sm font-medium",
                p.id === shown.id ? "border-accent bg-accent text-accent-ink" : "border-line text-muted hover:border-accent hover:text-accent",
              )}
            >
              {p.full_name ?? "Unnamed"}
              {!p.signature_html && <span className="ml-1.5 opacity-70">(none)</span>}
            </Link>
          ))}
        </nav>
      )}
      <Card>
        <p className="mb-3 text-sm text-muted">
          {mine ? "Your signature is" : "This signature is"} put at the bottom of the reply box and of a new email, where it can be changed or removed before
          sending. Automatic emails (reminders, portal links, agreements) do not use it. Leave the box empty and save to remove it.
        </p>
        {/* The key starts the editor fresh when another person is picked. */}
        <SignatureForm key={shown.id} personId={shown.id} current={shown.signature_html ? cleanHtml(shown.signature_html) : ""} />
      </Card>
    </div>
  );
}
