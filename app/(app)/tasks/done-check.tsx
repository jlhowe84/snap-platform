"use client";

import { useTransition } from "react";
import { toast } from "@/components/toast";
import { setTaskStatus } from "./actions";

/**
 * The box at the left of a task: tick it and the task is done. A message
 * offers Undo for a few seconds, in case the wrong one was ticked.
 */
export function DoneCheck({ id, title }: { id: string; title: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={pending}
      aria-label={`Done: ${title}`}
      title="Mark done"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await setTaskStatus(id, "done");
          toast(true, `Done: ${title}`, {
            label: "Undo",
            run: () => {
              void setTaskStatus(id, "todo").then(() => toast(true, `Back on the list: ${title}`));
            },
          });
        })
      }
      className="group/check -m-2 shrink-0 p-2 disabled:cursor-progress"
    >
      <span
        className={
          "flex size-5 items-center justify-center rounded-md border-2 transition-colors " +
          (pending ? "border-ok bg-ok text-white" : "border-muted/60 text-transparent group-hover/check:border-ok group-hover/check:text-ok")
        }
      >
        <svg viewBox="0 0 20 20" aria-hidden className="size-3.5">
          <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </button>
  );
}
