import type { Metadata } from "next";
import { OFFICE_ROLES, requireStaff } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";
import { NewContactForm } from "../forms";

export const metadata: Metadata = { title: "New contact" };

export default async function NewContactPage() {
  await requireStaff(OFFICE_ROLES);
  return (
    <>
      <PageHeader back={{ href: "/contacts", label: "Contacts" }} eyebrow="Jobs" title="New contact" />
      <Card className="max-w-3xl">
        <NewContactForm />
      </Card>
    </>
  );
}
