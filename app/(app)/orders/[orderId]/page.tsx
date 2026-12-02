import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OFFICE_ROLES, hasAnyRole, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createCapturaClient, loadCapturaCredentials } from "@/lib/captura/client";
import { orderDetail, type OrderDetail, type OrderDetailPerson } from "@/lib/captura/shape";
import { SUPPORT_ROLES } from "@/lib/support/labels";
import { Card, Empty, PageHeader, Pill } from "@/components/ui";

export const metadata: Metadata = { title: "Order" };

// One Captura order, read live each time the page opens. Nothing on this page
// is stored: the ledger keeps money and dates only, and the buyer's name and
// address stay in Captura. Anyone who works the support desk can open it.

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const dayFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const showDay = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? dayFormat.format(new Date(`${d}T00:00:00Z`)) : d);

/** Captura's shipment words, in plain ones. */
function shipmentState(status: string | null): { label: string; tone: "ok" | "warn" | "muted" } {
  const s = (status ?? "").toLowerCase();
  if (s === "shipped") return { label: "Shipped", tone: "ok" };
  if (s === "new" || s === "pending") return { label: "With the lab, not shipped yet", tone: "warn" };
  return { label: status ?? "Unknown", tone: "muted" };
}

function Person({ title, p }: { title: string; p: OrderDetailPerson }) {
  const empty = !p.name && !p.email && !p.phone && p.address.length === 0;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{title}</p>
      {empty ? (
        <p className="mt-1 text-sm text-muted">Not given.</p>
      ) : (
        <div className="mt-1 space-y-0.5 text-sm [overflow-wrap:anywhere]">
          {p.name && <p className="font-medium">{p.name}</p>}
          {p.address.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          {p.email && <p className="text-muted">{p.email}</p>}
          {p.phone && <p className="text-muted">{p.phone}</p>}
        </div>
      )}
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${strong ? "font-semibold" : ""}`}>
      <dt className={strong ? "" : "text-muted"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

export default async function OrderPage({ params }: PageProps<"/orders/[orderId]">) {
  const viewer = await requireStaff(SUPPORT_ROLES);
  const { orderId } = await params;
  if (!/^\d{4,14}$/.test(orderId)) notFound();
  const office = hasAnyRole(viewer, OFFICE_ROLES);

  let detail: OrderDetail | null = null;
  let problem: string | null = null;
  try {
    const creds = await loadCapturaCredentials(viewer.companyId);
    if (!creds) {
      problem = "Captura is not connected yet, so the order cannot be read. An admin can connect it in Settings.";
    } else {
      detail = orderDetail(await createCapturaClient(creds).getOrder(orderId), orderId);
      if (!detail) problem = "Captura has no order with that number.";
    }
  } catch (e) {
    problem = e instanceof Error && /\(404\)/.test(e.message)
      ? "Captura has no order with that number."
      : "Captura did not answer just now. Reload the page to try again.";
  }

  // The job each gallery belongs to, for the people who can see the ledger's links.
  const supabase = await createClient();
  const galleryIds = [...new Set((detail?.orders ?? []).flatMap((o) => o.galleries.map((g) => Number(g.id))).filter((n) => Number.isSafeInteger(n) && n > 0))];
  const { data: links } = galleryIds.length
    ? await supabase.from("job_links").select("captura_gallery_id, jobs(id, name)").in("captura_gallery_id", galleryIds)
    : { data: [] };
  const jobsOf = (galleryId: string | null) =>
    (links ?? [])
      .filter((l) => String(l.captura_gallery_id) === galleryId)
      .map((l) => l.jobs as { id: string; name: string } | null)
      .filter((j): j is { id: string; name: string } => !!j);

  return (
    <>
      <PageHeader eyebrow="Captura order" title={`Order ${orderId}`} back={office ? { href: "/orders", label: "Orders" } : { href: "/support", label: "Support" }} />
      {problem || !detail ? (
        <Empty>{problem ?? "Captura has no order with that number."}</Empty>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <div className="min-w-0 space-y-6 xl:col-span-2">
            {detail.orders.map((o, index) => (
              <div key={o.id ?? index} className="space-y-6">
                {detail.orders.length > 1 && (
                  <p className="text-sm font-semibold">
                    Part {index + 1} of {detail.orders.length}
                    {o.id ? `: order ${o.id}` : ""}
                  </p>
                )}
                <Card title="What was bought">
                  {o.galleries.length > 0 && (
                    <ul className="mb-4 space-y-1 text-sm">
                      {o.galleries.map((g, i) => (
                        <li key={i} className="[overflow-wrap:anywhere]">
                          <span className="font-medium">{g.player ?? "Player not named"}</span>
                          {g.title ? <span className="text-muted">{` · ${g.title}`}</span> : null}
                          {jobsOf(g.id).map((j) => (
                            <span key={j.id}>
                              {" · "}
                              <Link href={`/jobs/${j.id}`} className="text-accent underline-offset-2 hover:underline">{j.name}</Link>
                            </span>
                          ))}
                        </li>
                      ))}
                    </ul>
                  )}
                  {o.items.length === 0 ? (
                    <p className="text-sm text-muted">Captura lists no items on this order.</p>
                  ) : (
                    <ul className="divide-y divide-line text-sm">
                      {o.items.map((item, i) => (
                        <li key={i} className="py-2">
                          <div className="flex items-baseline justify-between gap-4">
                            <p className="min-w-0 font-medium [overflow-wrap:anywhere]">
                              {item.quantity !== null && item.quantity !== 1 ? `${item.quantity} x ` : ""}
                              {item.name}
                            </p>
                            {item.total !== null && <p className="tabular-nums">{usd(item.total)}</p>}
                          </div>
                          {item.contains.length > 0 && <p className="text-xs text-muted">Includes: {item.contains.join(", ")}</p>}
                          {item.options.length > 0 && <p className="text-xs text-muted">Options: {item.options.join(", ")}</p>}
                          {item.images.length > 0 && <p className="text-xs text-muted [overflow-wrap:anywhere]">Photos: {item.images.join(", ")}</p>}
                          {item.notes && <p className="text-xs text-muted">Note: {item.notes}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {o.notes && <p className="mt-3 rounded-lg border border-line px-3 py-2 text-sm">Customer note: {o.notes}</p>}
                </Card>

                <Card title="Shipments">
                  {o.shipments.length === 0 ? (
                    <p className="text-sm text-muted">No shipment yet.</p>
                  ) : (
                    <ul className="space-y-2 text-sm">
                      {o.shipments.map((s, i) => {
                        const state = shipmentState(s.status);
                        return (
                          <li key={i} className="rounded-lg border border-line px-3 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-medium">{s.name ?? `Shipment ${i + 1}`}</span>
                              <Pill tone={state.tone}>{state.label}</Pill>
                            </div>
                            <p className="mt-1 text-xs text-muted [overflow-wrap:anywhere]">
                              {[
                                s.released_to_lab ? `Sent to the lab ${showDay(s.released_to_lab)}` : null,
                                s.lab_order ? `Lab order ${s.lab_order}` : null,
                                s.ship_via ? `Ships by ${s.ship_via}` : null,
                                s.tracking ? `Tracking ${s.tracking}` : null,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "No dates or tracking from Captura yet."}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>
              </div>
            ))}
          </div>

          <div className="min-w-0 space-y-6">
            <Card title="Customer">
              <div className="space-y-4">
                <Person title="Billed to" p={detail.bill_to} />
                <Person title="Ships to" p={detail.ship_to} />
              </div>
            </Card>
            {detail.orders.map((o, index) => (
              <Card key={o.id ?? index} title={detail.orders.length > 1 ? `Payment, part ${index + 1}` : "Payment"}>
                <dl className="space-y-1.5 text-sm">
                  {o.ordered && <Line label="Ordered" value={showDay(o.ordered) ?? ""} />}
                  {o.type && <Line label="Type" value={o.type} />}
                  {o.delivery && <Line label="Delivery" value={o.delivery} />}
                  {o.payment_status && <Line label="Payment" value={[o.payment_status, o.payment_type].filter(Boolean).join(", ")} />}
                  {o.subtotal !== null && <Line label="Subtotal" value={usd(o.subtotal)} />}
                  {o.discount !== null && o.discount !== 0 && <Line label={o.discount_code ? `Discount (${o.discount_code})` : "Discount"} value={usd(-Math.abs(o.discount))} />}
                  {o.tax !== null && o.tax !== 0 && <Line label="Tax" value={usd(o.tax)} />}
                  {o.shipping !== null && o.shipping !== 0 && <Line label="Shipping" value={usd(o.shipping)} />}
                  {o.handling !== null && o.handling !== 0 && <Line label="Handling" value={usd(o.handling)} />}
                  {o.total !== null && <Line label="Total paid" value={usd(o.total)} strong />}
                  {o.refunded !== null && o.refunded > 0 && <Line label="Refunded" value={usd(o.refunded)} />}
                </dl>
                {office && (o.fees !== null || o.lab_fees !== null || o.net_pay !== null) && (
                  <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-sm">
                    {o.fees !== null && <Line label="Captura fees" value={usd(o.fees)} />}
                    {o.lab_fees !== null && o.lab_fees !== 0 && <Line label="Lab fees taken by Captura" value={usd(o.lab_fees)} />}
                    {o.net_pay !== null && <Line label="Paid out" value={usd(o.net_pay)} />}
                    {o.pay_date && <Line label="Payout date" value={showDay(o.pay_date) ?? ""} />}
                  </dl>
                )}
              </Card>
            ))}
            <p className="text-xs text-muted">Read from Captura just now. Nothing on this page is saved in the platform.</p>
          </div>
        </div>
      )}
    </>
  );
}
