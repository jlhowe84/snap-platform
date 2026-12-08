import type { Metadata } from "next";
import Link from "next/link";
import { ADMIN_ROLES, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader } from "@/components/ui";
import { COPY_FIELDS, isHtml } from "@/lib/production/copy-block";
import { BlockForm } from "./block-form";

export const metadata: Metadata = { title: "Copy blocks" };

// Wording the office copies out of a production step and pastes somewhere
// else, such as the gallery welcome message pasted into Captura. Each block
// is filled in for the job it is shown on. Which step shows which block is
// chosen on the step, so steps can be renamed, moved or added freely.
export default async function CopyBlocksSettings() {
  await requireStaff(ADMIN_ROLES);
  const supabase = await createClient();
  const [{ data: blocks }, { data: steps }] = await Promise.all([
    supabase.from("copy_blocks").select("id, name, body, updated_at").order("name"),
    supabase.from("playbook_steps").select("id, name, active, copy_block_id").not("copy_block_id", "is", null).order("position"),
  ]);
  const stepsOf = (id: string) => (steps ?? []).filter((s) => s.copy_block_id === id);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/settings" className="text-muted hover:text-text">
          ← Settings
        </Link>
      </p>
      <PageHeader eyebrow="Admin" title="Copy blocks" />
      <p className="mb-6 max-w-2xl text-sm text-muted">
        Wording you copy out of a production step and paste somewhere else, like the welcome message for a gallery. Each block is
        filled in for the job it is shown on. To show a block under a step, open the step in{" "}
        <Link href="/settings/steps" className="text-accent hover:underline">
          Planning steps
        </Link>{" "}
        and choose it under &ldquo;Shows under the step&rdquo;. A block can be shown under more than one step.
      </p>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          <Card title={`Copy blocks (${blocks?.length ?? 0})`}>
            {blocks?.length ? (
              <ul className="divide-y divide-line">
                {blocks.map((b) => {
                  const used = stepsOf(b.id);
                  return (
                    <li key={b.id} className="py-3">
                      <details>
                        <summary className="cursor-pointer">
                          <span className="text-sm font-medium">{b.name}</span>
                          <span className="mt-1 block text-xs text-muted">
                            {isHtml(b.body) ? "HTML" : "Plain text"}
                            {" · "}
                            {used.length ? `Shown under: ${used.map((s) => s.name + (s.active ? "" : " (off)")).join("; ")}` : "Not shown under any step yet"}
                          </span>
                        </summary>
                        <div className="mt-3 rounded-lg border border-line p-3">
                          <BlockForm key={b.updated_at} blockId={b.id} name={b.name} body={b.body} usedBy={used.length} />
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty>No copy blocks yet.</Empty>
            )}
            <details className="mt-4 border-t border-line pt-4" open={!blocks?.length}>
              <summary className="cursor-pointer text-sm text-accent hover:underline">Add a copy block</summary>
              <div className="mt-3 rounded-lg border border-line p-3">
                <BlockForm />
              </div>
            </details>
          </Card>
        </div>
        <Card title="Fill-ins">
          <dl className="space-y-3 text-sm">
            {COPY_FIELDS.map((f) => (
              <div key={f.token}>
                <dt className="font-mono text-xs">{f.token}</dt>
                <dd className="text-muted">
                  {f.what}, for example {f.sample}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-muted">
            The coupon code and its expiry date are kept on the job. The date is offered as a set number of days from the day you post the
            gallery; change the number under Settings, Planning, Planning numbers, &ldquo;Coupon lasts&rdquo;.
          </p>
        </Card>
      </div>
    </>
  );
}
