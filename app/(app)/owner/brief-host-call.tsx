"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, MediaAccessError, WebRTCUnavailableError, JoinTimeoutError, createNuanceConversation, type Conversation } from "@nuancelabs/js-sdk";
import { HOST_MAX_SECONDS, HOST_OPENING, HOST_PERSONAS, HOST_TOOL_NAME, hostRefusal, type HostPersonaId } from "@/lib/brief/host";
import { briefForHost, briefHostCredits, startBriefHost, type HostCredits } from "./host-actions";

type Phase = "idle" | "starting" | "preparing" | "live" | "ended";

/** A refusal from our own server, already in plain words. */
class HostStartError extends Error {}

const PERSONA_KEY = "snap.briefHost.persona";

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

/**
 * The live call. Loaded only when the owner asks for the host, so the call
 * library is not part of Owner home for anyone who does not use it.
 */
export default function BriefHostCall({ initialPersona }: { initialPersona: HostPersonaId }) {
  const [persona, setPersona] = useState<HostPersonaId>(initialPersona);
  const [phase, setPhase] = useState<Phase>("idle");
  const [note, setNote] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const callRef = useRef<Conversation | null>(null);
  const [credits, setCredits] = useState<HostCredits>(null);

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

  // Leaving the page hangs up, so the microphone and the credits both stop.
  useEffect(() => () => void hangUp(), [hangUp]);

  const start = async () => {
    await hangUp();
    setNote(null);
    setCaption("");
    setLeft(null);
    setPhase("starting");
    try {
      window.localStorage.setItem(PERSONA_KEY, persona);
    } catch {}

    const call = createNuanceConversation({
      token: async () => {
        const res = await startBriefHost(persona);
        if (!res.ok) throw new HostStartError(res.message);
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
        // The host never speaks first, so ask it to open.
        void call.sendInterfaceEvent({ type: "response.create", response: { instructions: HOST_OPENING } }).catch(() => {});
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
      if (event.type === "session.output_transcript.delta") setCaption((c) => (c + String(event.delta ?? "")).slice(-420));
      if (event.type === "session.input_transcript.done") setCaption("");
    });

    // The one tool: hand over the saved brief. Every call gets an answer.
    call.onToolCall((toolCall) => {
      void (async () => {
        let output: Record<string, unknown>;
        try {
          output = toolCall.name === HOST_TOOL_NAME ? { ...(await briefForHost()) } : { error: { message: `There is no tool named ${toolCall.name}.` } };
        } catch {
          output = { error: { message: "The brief could not be read just now." } };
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

  const busy = phase === "starting" || phase === "preparing";
  const live = phase === "live";
  const onCall = busy || live;
  const name = HOST_PERSONAS.find((p) => p.id === persona)?.name ?? "the host";

  return (
    <div className="rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium">
          Brief host <span className="ml-1 rounded-full border border-line px-2 py-0.5 text-xs font-normal text-muted">Trial</span>
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="sr-only" htmlFor="host-persona">Host</label>
          <select
            id="host-persona"
            value={persona}
            disabled={onCall}
            onChange={(e) => setPersona(e.target.value as HostPersonaId)}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 disabled:opacity-60"
          >
            {HOST_PERSONAS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {onCall ? (
            <button type="button" onClick={end} className="rounded-lg border border-line px-3 py-1.5 font-medium hover:border-risk hover:text-risk">
              Hang up
            </button>
          ) : (
            <button type="button" onClick={start} className="rounded-lg border border-line px-3 py-1.5 font-medium hover:border-accent hover:text-accent">
              {phase === "ended" ? "Start again" : "Start"}
            </button>
          )}
        </div>
      </div>

      <div className={onCall ? "mt-4 grid gap-4 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]" : "hidden"}>
        <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-black/80">
          <video ref={videoRef} autoPlay playsInline className={live ? "h-full w-full object-cover" : "h-full w-full object-cover opacity-0"} />
          {busy && (
            <p className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-white/80" role="status">
              {phase === "preparing" ? `${name} is getting ready. This can take half a minute.` : "Connecting"}
            </p>
          )}
          <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">AI host</span>
        </div>
        <div className="min-w-0 text-sm">
          <p className="min-h-[6rem] whitespace-pre-wrap text-muted" aria-live="polite">{caption || (live ? "Listening. Ask about anything in today's brief." : "")}</p>
          {live && left !== null && left <= 60 && <p className="mt-2 text-xs text-warn">About {Math.max(1, Math.round(left))} seconds left on this call.</p>}
        </div>
      </div>
      <audio ref={audioRef} autoPlay />

      {note && <p className="mt-3 text-sm text-warn" role="status">{note}</p>}
      <p className="mt-3 text-xs text-muted">
        {name} is an AI face from Nuance Labs, an outside service in preview. Starting a call sends today&apos;s brief and its figures to Nuance, uses your
        microphone, and the call is recorded on their side. Your camera stays off. Calls end by themselves after {Math.round(HOST_MAX_SECONDS / 60)} minutes.
        The written brief above is the record; the host can misspeak.
        {credits && ` Nuance credits today: ${credits.used} used, ${credits.left} left.`}
      </p>
    </div>
  );
}
