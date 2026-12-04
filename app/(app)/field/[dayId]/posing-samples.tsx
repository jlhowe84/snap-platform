"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PosingSample } from "@/lib/posing/types";

const round = "flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25 disabled:opacity-30";

function Picture({ sample, name, fill }: { sample: PosingSample; name: string; fill?: boolean }) {
  if (sample.url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={sample.url} alt={name} loading="lazy" draggable={false} className={fill ? "h-full w-full object-cover" : "max-h-full max-w-full object-contain"} />;
  }
  return (
    <span className={"flex items-center justify-center text-center text-muted " + (fill ? "h-full w-full p-2 text-[0.7rem]" : "aspect-[4/5] w-[min(70vw,20rem)] rounded-xl border border-dashed border-white/30 p-6 text-sm text-white/70")}>
      Picture coming soon
    </span>
  );
}

/**
 * The job's posing samples on the crew's day page: a row of small pictures,
 * and a full-screen viewer to swipe through them with the words for each.
 * Swiping is the browser's own sideways scroll with snap points, so it feels
 * the same as the phone's photo app and needs no library.
 */
export function PosingSamples({ gallery, samples }: { gallery: string; samples: PosingSample[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [at, setAt] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const nameOf = (i: number) => samples[i]?.title || `Sample ${i + 1}`;

  const go = useCallback((i: number, smooth = true) => {
    const el = track.current;
    if (!el) return;
    const n = Math.max(0, Math.min(samples.length - 1, i));
    el.scrollTo({ left: n * el.clientWidth, behavior: smooth ? "smooth" : "instant" });
  }, [samples.length]);

  // Opening: stop the page behind from scrolling, jump to the picture that was tapped, and listen for the keys.
  useEffect(() => {
    if (open === null) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    go(open, false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      const el = track.current;
      if (!el) return;
      const now = Math.round(el.scrollLeft / el.clientWidth);
      if (e.key === "ArrowRight") go(now + 1);
      if (e.key === "ArrowLeft") go(now - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, go]);

  if (!samples.length) return <p className="text-sm text-muted">The {gallery} gallery has no samples yet.</p>;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-medium">{gallery}</span>
          <span className="text-muted"> · {samples.length} sample{samples.length === 1 ? "" : "s"}</span>
        </p>
        <button type="button" onClick={() => { setAt(0); setOpen(0); }} className="min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110">
          View samples
        </button>
      </div>
      <ul className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1">
        {samples.map((s, i) => (
          <li key={s.id} className="shrink-0 snap-start">
            <button
              type="button"
              onClick={() => { setAt(i); setOpen(i); }}
              aria-label={`Open ${nameOf(i)}`}
              className="block h-28 w-[5.5rem] overflow-hidden rounded-lg border border-line bg-surface-2 hover:border-accent"
            >
              <Picture sample={s} name={nameOf(i)} fill />
            </button>
          </li>
        ))}
      </ul>

      {open !== null && (
        <div role="dialog" aria-modal="true" aria-label={`${gallery} posing samples`} className="fixed inset-0 z-[100] flex flex-col bg-black text-white">
          <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))]">
            <p className="min-w-0 truncate text-sm font-semibold uppercase tracking-wider text-white/80">
              {gallery} · {at + 1} of {samples.length}
            </p>
            <button type="button" autoFocus onClick={() => setOpen(null)} aria-label="Close the samples" className={round}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>

          <div
            ref={track}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.clientWidth) setAt(Math.max(0, Math.min(samples.length - 1, Math.round(el.scrollLeft / el.clientWidth))));
            }}
            className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {samples.map((s, i) => (
              <figure key={s.id} aria-label={`${i + 1} of ${samples.length}`} className="flex h-full w-full shrink-0 snap-center snap-always flex-col">
                <div className="flex min-h-0 flex-1 items-center justify-center px-2">
                  <Picture sample={s} name={nameOf(i)} />
                </div>
                <figcaption className="max-h-[38dvh] overflow-y-auto px-5 pb-2 pt-3">
                  {s.title && <p className="font-display text-xl font-semibold uppercase tracking-wide">{s.title}</p>}
                  {s.description && <p className="mt-1 whitespace-pre-line text-base leading-snug text-white/85">{s.description}</p>}
                </figcaption>
              </figure>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2">
            <button type="button" onClick={() => go(at - 1)} disabled={at === 0} aria-label="Previous sample" className={round}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
            </button>
            <div className="flex min-w-0 flex-wrap justify-center gap-1.5" aria-hidden>
              {samples.length <= 20 && samples.map((s, i) => <span key={s.id} className={"h-1.5 w-1.5 rounded-full " + (i === at ? "bg-white" : "bg-white/30")} />)}
            </div>
            <button type="button" onClick={() => go(at + 1)} disabled={at === samples.length - 1} aria-label="Next sample" className={round}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 5l7 7-7 7" /></svg>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
