import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, Pill } from "@/components/ui";
import { GROUP_LABEL, SENDS_LABEL, messageDef, readTemplate, settingKeyOf } from "@/lib/messages/catalog";
import { savedMessages } from "@/lib/messages/server";
import { TEXT_SENDS } from "@/lib/messages/texts";
import { MessageForm } from "../form";
import { TextForm } from "../text-form";

export const metadata: Metadata = { title: "Edit message" };

export default async function MessagePage({ params }: PageProps<"/settings/messages/[key]">) {
  const viewer = await requireStaff(ADMIN_ROLES);
  const { key } = await params;
  const def = messageDef(decodeURIComponent(key));
  if (!def) notFound();
  const saved = await savedMessages(await createClient());
  const template = readTemplate(def, saved[settingKeyOf(def)]);
  const sends = def.channel === "text" ? TEXT_SENDS[def.sends] : SENDS_LABEL[def.sends];

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/settings/messages" className="text-muted hover:text-text">
          ← Messages
        </Link>
      </p>
      <PageHeader eyebrow={`Messages · ${GROUP_LABEL[def.group]}`} title={def.label}>
        {template.edited && <Pill tone="accent">Your wording</Pill>}
        <Pill tone={def.sends === "auto" ? "info" : "muted"}>{sends.pill}</Pill>
      </PageHeader>
      <p className="mb-6 max-w-3xl text-sm text-muted">
        {def.when}{" "}
        {sends.note}
      </p>
      {def.channel === "text" ? (
        <TextForm key={template.body} messageKey={def.key} company={viewer.companyName ?? null} body={template.body} edited={template.edited} />
      ) : (
        <MessageForm
          key={template.subject + "\n" + template.body}
          messageKey={def.key}
          subject={template.subject}
          body={template.body}
          edited={template.edited}
        />
      )}
    </>
  );
}
