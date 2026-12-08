// The order sync's plan: settings, paging and the history walk. Pure, so it
// can be tested without Captura or a database.

export const PAGE = 100;
export const HISTORY_STEP_DAYS = 7;
const DEFAULT_RECENT_DAYS = 3;

// The most older orders one run reads again because a refund or chargeback
// names them. Each is one Captura call; a run that hits the cap picks the
// rest up next time, while the refund is still inside the recent days.
export const REFERENCE_REFRESH = 25;

/** `reread` counts orders read again because a refund or chargeback named them. */
export type SyncCounts = { orders: number; adjustments: number; reread: number; skipped: number; pages: number; galleries: number };

export const REFUND_PASS_KEY = "orders.refund_pass";
export const ORDER_SETTING_KEYS = ["orders.sync_enabled", "orders.history_from", "orders.recent_days", REFUND_PASS_KEY];

// The one-time refund pass. Before 2026-12-08 the sync could miss a refund
// made long after an order was placed, so once, in the background, it lists
// every order Captura holds in each of these payment statuses and stores it
// again. The place is kept in the orders.refund_pass setting.
export const REFUND_PASS_STATUSES = ["refunded", "disputeLost", "disputePending", "disputeWon"] as const;

export type RefundPass = { status: number; start: number; done: boolean; orders: number; note?: string };

/** Where the one-time refund pass stands, from its saved setting. */
export function refundPass(value: unknown): RefundPass {
  const v = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const int = (x: unknown, min: number) => (typeof x === "number" && Number.isInteger(x) && x >= min ? x : min);
  const status = int(v.status, 0);
  return {
    status,
    start: int(v.start, 1),
    done: v.done === true || status >= REFUND_PASS_STATUSES.length,
    orders: int(v.orders, 0),
    ...(typeof v.note === "string" ? { note: v.note } : {}),
  };
}

/**
 * The pass after one page: `read` orders came back, `stored` of them were
 * kept, and `strays` of them were not in the status asked for. A stray means
 * Captura ignored the filter, so the pass stops rather than walk every order.
 */
export function advanceRefundPass(p: RefundPass, page: { read: number; stored: number; strays: number }): RefundPass {
  if (p.done) return p;
  const orders = p.orders + page.stored;
  if (page.strays > 0) return { status: p.status, start: p.start, done: true, orders, note: "Captura did not filter by payment status; stopped." };
  if (page.read >= PAGE) return { status: p.status, start: p.start + PAGE, done: false, orders };
  const status = p.status + 1;
  return { status, start: 1, done: status >= REFUND_PASS_STATUSES.length, orders };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function orderSettings(rows: { key: string; value: unknown }[]) {
  const get = (key: string) => rows.find((r) => r.key === key)?.value;
  const from = get("orders.history_from");
  const recent = get("orders.recent_days");
  return {
    // Off unless an owner or admin turns it on; a person can still check by hand.
    enabled: get("orders.sync_enabled") === true,
    historyFrom: typeof from === "string" && ISO.test(from) ? from : null,
    refundPass: refundPass(get(REFUND_PASS_KEY)),
    recentDays: typeof recent === "number" && recent >= 1 && recent <= 14 ? Math.floor(recent) : DEFAULT_RECENT_DAYS,
  };
}

/** A calendar day moved by n days. */
export function shiftDay(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The next stretch of history to read: a week from `from`, stopping the day
 * before the recent days the run reads anyway. Null once the history is in.
 */
export function historyWindow(from: string, recentFrom: string): { from: string; to: string; next: string } | null {
  if (from >= recentFrom) return null;
  const end = shiftDay(from, HISTORY_STEP_DAYS - 1);
  const to = end < recentFrom ? end : shiftDay(recentFrom, -1);
  return { from, to, next: shiftDay(to, 1) };
}
