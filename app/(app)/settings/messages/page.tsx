import type { Metadata } from "next";
import Link from "next/link";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, PageHeader, Pill } from "@/components/ui";
import { GROUP_LABEL, MESSAGES, SENDS_LABEL, readTemplate, settingKeyOf, type MessageGroup } from "@/lib/messages/catalog";
import { savedMessages } from "@/lib/messages/server";
import { TEXT_SENDS } from "@/lib/messages/texts";
import { guideUrl, portalGuides } from "@/lib/portal/guide";
import { GUIDE_KINDS, GUIDE_LABEL } from "@/lib/portal/guide-types";
import { formatDate } from "@/lib/dates";
import { PortalGuideForm } from "./guide";

export const metadata: Metadata = { title: "Messages" };

/** Every email and crew text the platform writes, by who it goes to. Owner and admin edit the wording. */
export default async function MessagesSettings() {
  const viewer = await requireStaff(ADMIN_ROLES);
  const guides = await portalGuides(viewer.companyId);
  const guideLinks = new Map(await Promise.all(guides.map(async (g) => [g.kind, await guideUrl(g)] as const)));
  const saved = await savedMessages(await createClient());
  const groups = Object.keys(GROUP_LABEL) as MessageGroup[];

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/settings" className="text-muted hover:text-text">
          ← Settings
        </Link>
      </p>
      <PageHeader eyebrow="Admin" title="Messages" />
      <p className="mb-6 max-w-3xl text-sm text-muted">
        The wording of every email and crew text the platform writes. Open one to change its wording, see it filled in with example details, or go back
        to the original. Some go out on their own; others wait in the approval queue, where a person can still reword that one copy of an email.
      </p>

      <Card title="Coordinator guides" className="mb-6">
        <p className="mb-4 max-w-3xl text-sm text-muted">
          Short PDFs for a league&apos;s coordinator. Each one on file is attached to every portal invite and reminder. The person sending can leave one
          off an email.
        </p>
        <ul className="divide-y divide-line">
          {GUIDE_KINDS.map((kind) => {
            const guide = guides.find((g) => g.kind === kind);
            return (
              <li key={kind} className="py-4 first:pt-0 last:pb-0">
                <p className="text-sm font-semibold">{GUIDE_LABEL[kind].name}</p>
                <p className="mb-2 text-sm text-muted">{GUIDE_LABEL[kind].about}</p>
                <PortalGuideForm
                  kind={kind}
                  current={guide ? { name: guide.name, url: guideLinks.get(kind) ?? null, uploaded: guide.uploadedAt ? (formatDate(guide.uploadedAt.slice(0, 10)) ?? null) : null } : null}
                />
              </li>
            );
          })}
        </ul>
      </Card>

      <div className="space-y-6">
        {groups.map((group) => (
          <Card key={group} title={GROUP_LABEL[group]}>
            <ul className="divide-y divide-line">
              {MESSAGES.filter((m) => m.group === group).map((m) => {
                const t = readTemplate(m, saved[settingKeyOf(m)]);
                return (
                  <li key={m.key}>
                    <Link href={`/settings/messages/${m.key}`} className="group flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
                      <span className="min-w-0">
                        <span className="font-semibold group-hover:text-accent">{m.label}</span>
                        <span className="block text-muted">{m.when}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        {t.edited && <Pill tone="accent">Your wording</Pill>}
                        <Pill tone={m.sends === "auto" ? "info" : "muted"}>{m.channel === "text" ? TEXT_SENDS[m.sends].pill : SENDS_LABEL[m.sends].pill}</Pill>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
