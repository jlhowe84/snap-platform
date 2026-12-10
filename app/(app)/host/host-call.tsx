"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, MediaAccessError, WebRTCUnavailableError, JoinTimeoutError, createNuanceConversation, type Conversation } from "@nuancelabs/js-sdk";
import { HOST_MAX_SECONDS, HOST_OPENING, HOST_PERSONAS, hostDateNote, hostRefusal, type HostPersonaId } from "@/lib/brief/host";
import { briefHostCredits, hostLookup, startBriefHost, type HostCredits } from "./host-actions";

type Phase = "idle" | "starting" | "preparing" | "live" | "ended";

/** A refusal from our own server, already in plain words. */
class HostStartError extends Error {}

export const HOST_PERSONA_KEY = "snap.briefHost.persona";
const HOST_LAYOUT_KEY = "snap.briefHost.layout";

/** Circle sizes in pixels: small, medium, large. Capped to the window when drawn. */
const SIZES = [176, 256, 368] as const;
type Layout = { x: number; y: number; size: number };

/** Where the owner last left the circle and how big, kept on this device. */
function savedLayout(): Layout {
  try {
    const raw = JSON.parse(window.localStorage.getItem(HOST_LAYOUT_KEY) ?? "null") as Partial<Layout> | null;
    if (raw && Number.isFinite(raw.x) && Number.isFinite(raw.y) && Number.isInteger(raw.size) && raw.size! >= 0 && raw.size! < SIZES.length) {
      return { x: raw.x!, y: raw.y!, size: raw.size! };
    }
  } catch {}
  return { x: 0, y: 0, size: 0 };
}

function startFailure(e: unknown): string {
  if (e instanceof HostStartError) return e.message;
  if (e instanceof MediaAccessError) {
    return e.reason === "permission-denied"
      ? "The browser blocked the microphone. Allow it for this site, then try again."
      : "No working microphone was found. Check it is plugged in and not in use by another app.";
  }
  if (e instanceof WebRTCUnavailableError) return "This browser has calls turned off. Try Chrome or Safari.";
  if (e instanceof JoinTimeoutError) return "The call did not connect. A VPN or privacy extension may be blocking it.";
  if (e instanceof ApiError) return hostRefusal(e.status, e.code);
  return "The host could not be started this time. Try again in a minute.";
}

const ENDED: Record<string, string> = {
  "time-limit": `The call reached its ${Math.round(HOST_MAX_SECONDS / 60)} minute limit.`,
  ended: "The call has ended.",
  "policy-violation": "Nuance ended the call under its use policy.",
  "age-check": "Nuance ended the call after its age check.",
  refused: "Nuance could not keep the call going. Try again in a minute.",
  "connection-lost": "The connection dropped.",
};

const icon = (path: string) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
);

/**
 * The host as a small popup in the corner of the window. It lives in the app
 * layout, so the call carries on while the owner moves from page to page.
 * Before a call it is a small card (who, Start, what a call shares); during
 * a call it is a round video with its buttons and the host's words beside it.
 * The owner can drag it anywhere and step it through three sizes; both are
 * remembered on the device.
 * Loaded only when the owner opens it.
 */
export default function HostCall({ initialPersona, onClose }: { initialPersona: HostPersonaId; onClose: () => void }) {
  const [persona, setPersona] = useState<HostPersonaId>(initialPersona);
  const [phase, setPhase] = useState<Phase>("idle");
  const [note, setNote] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [captions, setCaptions] = useState(true);
  const [left, setLeft] = useState<number | null>(null);
  const [credits, setCredits] = useState<HostCredits>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const callRef = useRef<Conversation | null>(null);
  const [layout, setLayout] = useState<Layout>(savedLayout);
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ px: number; py: number; x: number; y: number; minX: number; maxX: number; minY: number; maxY: number } | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(HOST_LAYOUT_KEY, JSON.stringify(layout));
    } catch {}
  }, [layout]);

  // Pull the popup back inside the window after a resize, a size change or a new line of words.
  const keepInside = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let dx = 0;
    let dy = 0;
    if (r.left < 4) dx = 4 - r.left;
    else if (r.right > window.innerWidth - 4) dx = window.innerWidth - 4 - r.right;
    if (r.top < 4) dy = 4 - r.top;
    else if (r.bottom > window.innerHeight - 4) dy = window.innerHeight - 4 - r.bottom;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) setLayout((l) => ({ ...l, x: l.x + dx, y: l.y + dy }));
  }, []);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const watch = new ResizeObserver(keepInside);
    watch.observe(el);
    window.addEventListener("resize", keepInside);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", keepInside);
    };
  }, [keepInside]);

  // Drag the circle (or the card's title) to move the popup anywhere in the window.
  const dragStart = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !rootRef.current) return;
    const r = rootRef.current.getBoundingClientRect();
    dragRef.current = {
      px: e.clientX,
      py: e.clientY,
      x: layout.x,
      y: layout.y,
      minX: layout.x - r.left + 4,
      maxX: layout.x + (window.innerWidth - r.right) - 4,
      minY: layout.y - r.top + 4,
      maxY: layout.y + (window.innerHeight - r.bottom) - 4,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const dragMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const x = Math.min(Math.max(d.x + e.clientX - d.px, d.minX), Math.max(d.minX, d.maxX));
    const y = Math.min(Math.max(d.y + e.clientY - d.py, d.minY), Math.max(d.minY, d.maxY));
    setLayout((l) => ({ ...l, x, y }));
  };
  const dragEnd = () => {
    dragRef.current = null;
  };
  const drag = { onPointerDown: dragStart, onPointerMove: dragMove, onPointerUp: dragEnd, onPointerCancel: dragEnd };
  // Arrow keys move it too, for anyone not using a mouse.
  const nudge = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[e.key];
    if (!step) return;
    e.preventDefault();
    setLayout((l) => ({ ...l, x: l.x + step[0], y: l.y + step[1] }));
    window.requestAnimationFrame(keepInside);
  };
  const resize = () => setLayout((l) => ({ ...l, size: (l.size + 1) % SIZES.length }));
  const px = SIZES[layout.size];

  // Credits left today, read when the host opens and again after each call.
  const readCredits = useCallback(() => {
    void briefHostCredits().then(setCredits).catch(() => {});
  }, []);
  useEffect(() => readCredits(), [readCredits]);

  const hangUp = useCallback(async () => {
    const call = callRef.current;
    callRef.current = null;
    if (call) await call.disconnect().catch(() => {});
  }, []);

  // Closing the popup or leaving the app hangs up, so the microphone and the credits both stop.
  useEffect(() => () => void hangUp(), [hangUp]);

  const start = async () => {
    await hangUp();
    setNote(null);
    setCaption("");
    setLeft(null);
    setPhase("starting");
    try {
      window.localStorage.setItem(HOST_PERSONA_KEY, persona);
    } catch {}

    let today = "";
    const call = createNuanceConversation({
      token: async () => {
        const res = await startBriefHost(persona);
        if (!res.ok) throw new HostStartError(res.message);
        today = res.today;
        return res.token;
      },
      maxSessionSeconds: HOST_MAX_SECONDS,
      // Voice only from this side: the camera is never asked for.
      mediaDevices: { cameraEnabled: false },
    });
    callRef.current = call;

    call.onChange((event) => {
      if (callRef.current !== call) return;
      if (event.type === "avatar-preparing") setPhase("preparing");
      if (event.type === "tracks-changed") {
        if (videoRef.current) call.avatar.videoTrack?.attach(videoRef.current);
        if (audioRef.current) call.avatar.audioTrack?.attach(audioRef.current);
      }
      if (event.type === "avatar-presented") {
        setPhase("live");
        // Tell the host what day it is, then ask it to open: it never speaks first.
        void (async () => {
          if (today) await call.append("thinking", hostDateNote(today)).catch(() => {});
          await call.sendInterfaceEvent({ type: "response.create", response: { instructions: HOST_OPENING } }).catch(() => {});
        })();
      }
      if (event.type === "time-remaining") setLeft(event.secondsRemaining);
      if (event.type === "join-slow") setNote("Still connecting. A VPN or privacy extension can slow this down.");
      if (event.type === "mic-silent-changed") setNote(event.silent ? "Your microphone is on but no sound is coming through." : null);
      if (event.type === "session-ended") {
        callRef.current = null;
        setPhase("ended");
        setNote(ENDED[event.reason] ?? "The call has ended.");
        // Nuance counts the call a moment after it ends.
        window.setTimeout(readCredits, 4000);
      }
    });

    // The host's words as it says them, kept to the last few lines.
    call.onInterfaceEvent((event) => {
      if (callRef.current !== call) return;
      if (event.type === "session.output_transcript.delta") setCaption((c) => (c + String(event.delta ?? "")).slice(-320));
      if (event.type === "session.input_transcript.done") setCaption("");
    });

    // Every tool call is answered by the server, as the signed-in person. Every call gets an answer.
    call.onToolCall((toolCall) => {
      void (async () => {
        let output: Record<string, unknown>;
        try {
          output = await hostLookup(toolCall.name, toolCall.arguments ?? {});
        } catch {
          output = { error: { message: "The records could not be read just now." } };
        }
        await call.sendToolResult(toolCall.callId, output).catch(() => {});
      })();
    });

    try {
      await call.connect();
    } catch (e) {
      if (callRef.current !== call) return;
      callRef.current = null;
      setPhase("idle");
      setNote(startFailure(e));
    }
  };

  const end = async () => {
    await hangUp();
    setPhase("ended");
    setNote("You ended the call.");
    window.setTimeout(readCredits, 4000);
  };

  const close = async () => {
    await hangUp();
    onClose();
  };

  const busy = phase === "starting" || phase === "preparing";
  const live = phase === "live";
  const onCall = busy || live;
  const name = HOST_PERSONAS.find((p) => p.id === persona)?.name ?? "the host";
  const round = "flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface shadow hover:text-accent";

  return (
    <div
      ref={rootRef}
      style={{ transform: `translate(${layout.x}px, ${layout.y}px)` }}
      className="fixed bottom-36 right-4 z-40 flex flex-col items-end gap-2 print:hidden md:bottom-24 md:right-5"
      role="region"
      aria-label="Brief host"
    >
      {/* During a call: the host's words, then the round video with its buttons. */}
      {live && captions && caption && (
        <p className="max-w-[18rem] rounded-2xl border border-line bg-surface px-3 py-2 text-sm shadow-lg" aria-live="polite">{caption}</p>
      )}
      {live && left !== null && left <= 60 && (
        <p className="rounded-full border border-line bg-surface px-3 py-1 text-xs text-warn shadow">About {Math.max(1, Math.round(left))} seconds left</p>
      )}
      <div className={onCall ? "flex items-end gap-2" : "hidden"}>
        <div className="flex flex-col gap-2">
          {live && (
            <button type="button" onClick={() => setCaptions((c) => !c)} aria-pressed={captions} title={captions ? "Hide the words" : "Show the words"} className={`${round} text-xs font-semibold ${captions ? "text-accent" : "text-muted"}`}>
              CC
            </button>
          )}
          <button type="button" onClick={resize} title={layout.size === SIZES.length - 1 ? "Make it small again" : "Make it bigger"} aria-label="Change the size" className={`${round} text-muted`}>
            {icon(layout.size === SIZES.length - 1 ? "M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" : "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7")}
          </button>
          <button type="button" onClick={end} title="Hang up" aria-label="Hang up" className={`${round} hover:border-risk hover:text-risk`}>
            {icon("M6 6l12 12M18 6L6 18")}
          </button>
        </div>
        <div
          {...drag}
          onKeyDown={nudge}
          tabIndex={0}
          role="group"
          aria-label="The host. Drag it, or use the arrow keys, to move it."
          title="Drag to move"
          style={{ width: `min(${px}px, calc(100vw - 5rem), calc(100vh - 8rem))`, aspectRatio: "1" }}
          className="relative cursor-grab touch-none select-none overflow-hidden rounded-full border-2 border-accent bg-black shadow-2xl active:cursor-grabbing"
        >
          <video ref={videoRef} autoPlay playsInline className={`pointer-events-none h-full w-full object-cover ${live ? "" : "opacity-0"}`} />
          {busy && (
            <p className="absolute inset-0 flex items-center justify-center px-5 text-center text-xs text-white/85" role="status">
              {phase === "preparing" ? `${name} is getting ready. Up to half a minute.` : "Connecting"}
            </p>
          )}
          <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] uppercase tracking-wide text-white">AI host</span>
        </div>
      </div>
      <audio ref={audioRef} autoPlay />

      {/* Before and after a call: a small card with who, Start and what a call shares. */}
      {!onCall && (
        <div className="w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-4 text-sm shadow-2xl">
          <div className="flex items-center justify-between gap-2">
            <p {...drag} title="Drag to move" className="flex-1 cursor-grab touch-none select-none font-medium active:cursor-grabbing">
              Brief host <span className="ml-1 rounded-full border border-line px-2 py-0.5 text-xs font-normal text-muted">Trial</span>
            </p>
            <button type="button" onClick={close} title="Close" aria-label="Close the host" className="-m-1 flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:text-text">
              {icon("M6 6l12 12M18 6L6 18")}
            </button>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <label className="sr-only" htmlFor="host-persona">Host</label>
            <select id="host-persona" value={persona} onChange={(e) => setPersona(e.target.value as HostPersonaId)} className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5">
              {HOST_PERSONAS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" onClick={start} className="rounded-lg bg-brand px-3 py-1.5 font-medium text-brand-ink hover:brightness-110">
              {phase === "ended" ? "Start again" : "Start"}
            </button>
          </div>
          {note && <p className="mt-3 text-warn" role="status">{note}</p>}
          <p className="mt-3 text-xs text-muted">
            {name} reads today&apos;s brief, then you can ask about jobs, the calendar, production, makeups and staffing. It can only look things up.
          </p>
          <p className="mt-2 text-xs text-muted">
            An AI face from Nuance Labs, an outside service in preview. What it looks up is sent to Nuance to be spoken, and calls are recorded on their side. It uses
            your microphone; the camera stays off. Calls end after {Math.round(HOST_MAX_SECONDS / 60)} minutes. It can misspeak, so check the page before acting.
            {credits && ` Credits today: ${credits.used} used, ${credits.left} left.`}
          </p>
        </div>
      )}
      {onCall && note && <p className="max-w-[18rem] rounded-2xl border border-line bg-surface px-3 py-2 text-xs text-warn shadow" role="status">{note}</p>}
    </div>
  );
}
