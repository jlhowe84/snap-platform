import { cx } from "@/components/ui";
import type { ThreadItem } from "@/lib/portal/messages";

/** The job's shared conversation, oldest first. Used by the portal and the job page. */
export function MessageThread({ items, timeZone, empty }: { items: ThreadItem[]; timeZone: string; empty: string }) {
  const stamp = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  if (!items.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="space-y-3">
      {items.map((m) => (
        <li key={m.id} className={cx("flex", m.mine && "justify-end")}>
          <div
            className={cx(
              "max-w-[90%] rounded-xl border px-3 py-2 sm:max-w-[75%]",
              m.internal ? "border-dashed border-warn/60 bg-surface-2" : m.mine ? "border-accent/40 bg-surface-2" : "border-line bg-surface",
            )}
          >
            <p className="text-xs text-muted">
              {m.who} · {stamp.format(new Date(m.at))}
              {m.internal && " · Office only"}
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.body}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
