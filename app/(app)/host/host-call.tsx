"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, MediaAccessError, WebRTCUnavailableError, JoinTimeoutError, createNuanceConversation, type Conversation } from "@nuancelabs/js-sdk";
import { HOST_MAX_SECONDS, HOST_OPENING, HOST_PERSONAS, hostDateNote, hostRefusal, type HostPersonaId } from "@/lib/brief/host";
import { briefHostCredits, hostLookup, startBriefHost, type HostCredits } from "./host-actions";

type Phase = "idle" | "starting" | "preparing" | "live" | "ended";

/** A refusal from our own server, already in plain words. */
class HostStartError extends Error {}

export const HOST_PERSONA_KEY = "snap.briefHost.persona";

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
 * a call it is a round video with two buttons and the host's words beside it.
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
    <div className="fixed bottom-36 right-4 z-40 flex flex-col items-end gap-2 print:hidden md:bottom-24 md:right-5" role="region" aria-label="Brief host">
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
          <button type="button" onClick={end} title="Hang up" aria-label="Hang up" className={`${round} hover:border-risk hover:text-risk`}>
            {icon("M6 6l12 12M18 6L6 18")}
          </button>
        </div>
        <div className="relative h-40 w-40 overflow-hidden rounded-full border-2 border-accent bg-black shadow-2xl sm:h-44 sm:w-44">
          <video ref={videoRef} autoPlay playsInline className={live ? "h-full w-full object-cover" : "h-full w-full object-cover opacity-0"} />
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
            <p className="font-medium">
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
