"use client";

import type { ComponentProps } from "react";

/**
 * A date box that saves as soon as a day is picked or cleared: it submits
 * the form it sits in. Half-typed years (0002, 0202) are waited out.
 */
export function AutoDate(props: Omit<ComponentProps<"input">, "type" | "onChange">) {
  return (
    <input
      {...props}
      type="date"
      onChange={(e) => {
        const v = e.currentTarget.value;
        if (v === "" || v >= "2000-01-01") e.currentTarget.form?.requestSubmit();
      }}
    />
  );
}

/** A dropdown that saves as soon as a choice is made. */
export function AutoSelect(props: Omit<ComponentProps<"select">, "onChange">) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}
