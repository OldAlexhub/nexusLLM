import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Notice } from "./ui";
import { api } from "./api";
import { VoiceTurn, spokenText } from "./voice-turn";

/** Decode on the user's device; upload only bounded mono PCM for the local recognizer. */
export async function normalizeAudio(file: File): Promise<File> {
  if (file.size > 20 * 1024 ** 2)
    throw Error("Audio uploads are limited to 20 MB before conversion.");
  const context = new AudioContext();
  try {
    const data = await context.decodeAudioData(await file.arrayBuffer());
    if (data.duration > 120)
      throw Error("Choose a recording no longer than two minutes.");
    return encodeWav(data, file.name);
  } finally {
    await context.close();
  }
}

function encodeWav(data: AudioBuffer, name: string) {
  const count = Math.floor(data.duration * 16000),
    buffer = new ArrayBuffer(44 + count * 2),
    view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++)
      view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, buffer.byteLength - 8, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, count * 2, true);
  const channels = Array.from({ length: data.numberOfChannels }, (_, i) =>
    data.getChannelData(i),
  );
  for (let i = 0; i < count; i++) {
    const position = (i * data.sampleRate) / 16000,
      a = Math.floor(position),
      fraction = position - a;
    const sample =
      channels.reduce(
        (n, c) =>
          n + (c[a] ?? 0) * (1 - fraction) + (c[a + 1] ?? c[a] ?? 0) * fraction,
        0,
      ) / channels.length;
    view.setInt16(
      44 + i * 2,
      Math.round(Math.max(-1, Math.min(1, sample)) * 32767),
      true,
    );
  }
  return new File([buffer], name.replace(/\.[^.]*$/, "") + ".wav", {
    type: "audio/wav",
  });
}
export function VoiceControls({
  disabled,
  projectId,
  onRecording,
  onTurn,
  onSession,
  compact = false,
}: {
  disabled: boolean;
  projectId?: string;
  onRecording: (file: File) => Promise<void>;
  onTurn?: (prompt: string, signal: AbortSignal) => Promise<string | undefined>;
  onSession: (active: boolean) => void;
  compact?: boolean;
}) {
  const [recording, setRecording] = useState(false),
    [phase, setPhase] = useState(""),
    [delay, setDelay] = useState(""),
    [working, setWorking] = useState(false),
    [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null),
    stream = useRef<MediaStream | null>(null),
    cancelled = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const session = useRef<AbortController | null>(null);
  const voicePath =
    "/skills/voice" +
    (projectId ? "?projectId=" + encodeURIComponent(projectId) : "");
  const playback = useRef<AudioBufferSourceNode | null>(null);
  const mute = useRef<(() => void) | null>(null);
  const turn = useRef(onTurn);
  useLayoutEffect(() => {
    turn.current = onTurn;
  }, [onTurn]);
  function endSession() {
    session.current?.abort();
    playback.current = null;
    mute.current = null;
    session.current = null;
    setPhase("");
    onSession(false);
  }
  async function listen() {
    if (session.current) return;
    setError("");
    setDelay("");
    const ctl = new AbortController();
    session.current = ctl;
    const { signal } = ctl;
    const fail = (e: unknown) => {
      if (signal.aborted) return;
      setError((e as Error).message);
      endSession();
    };
    onSession(true);
    setPhase("Starting microphone…");
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw Error("Microphone access requires HTTPS or localhost.");
      const context = new AudioContext();
      signal.addEventListener("abort", () => void context.close(), {
        once: true,
      });
      window.addEventListener("pagehide", endSession, { signal });
      await context.resume();
      signal.throwIfAborted();
      await context.audioWorklet.addModule("/voice-capture.js");
      signal.throwIfAborted();
      const tracks = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const release = () => tracks.getTracks().forEach((t) => t.stop());
      if (signal.aborted) return release();
      signal.addEventListener("abort", release, { once: true });
      const mic = tracks.getAudioTracks()[0]!;
      mic.onended = () => fail(Error("Microphone disconnected."));
      const source = context.createMediaStreamSource(tracks);
      const capture = new AudioWorkletNode(context, "nexus-capture", {
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: "explicit",
      });
      capture.onprocessorerror = () => fail(Error("Audio capture stopped."));
      signal.addEventListener(
        "abort",
        () => {
          capture.port.close();
          source.disconnect();
        },
        { once: true },
      );
      let detector = new VoiceTurn();
      const resume = () => {
        if (signal.aborted) return;
        playback.current = null;
        detector = new VoiceTurn();
        mic.enabled = true;
        setPhase("Listening");
      };
      mute.current = () => {
        if (!mic.enabled) return resume();
        mic.enabled = false;
        detector = new VoiceTurn();
        setPhase("Muted");
      };
      async function respond(samples: Float32Array) {
        mic.enabled = false;
        setPhase("Transcribing…");
        const start = performance.now();
        const buffer = context.createBuffer(
          1,
          samples.length,
          context.sampleRate,
        );
        buffer.getChannelData(0).set(samples);
        const form = new FormData();
        form.append("file", encodeWav(buffer, "voice.wav"));
        const { text } = await api<{ text: string }>(
          voicePath,
          "POST",
          form,
          signal,
        );
        signal.throwIfAborted();
        setPhase("Thinking…");
        const reply = await turn.current?.(text, signal);
        signal.throwIfAborted();
        if (!reply) return endSession();
        setPhase("Preparing speech…");
        const response = await fetch("/api/studio" + voicePath, {
          method: "POST",
          signal,
          headers: {
            "x-nexus-llm": "studio",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text: spokenText(reply) }),
        });
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          throw Error(
            data?.error?.message ?? "Speech failed. See the answer in chat.",
          );
        }
        const audio = await context.decodeAudioData(
          await response.arrayBuffer(),
        );
        signal.throwIfAborted();
        const player = context.createBufferSource();
        player.buffer = audio;
        player.connect(context.destination);
        player.onended = resume;
        playback.current = player;
        player.start();
        setDelay(((performance.now() - start) / 1000).toFixed(1));
        setPhase("Speaking");
      }
      capture.port.onmessage = ({ data }) => {
        if (signal.aborted || !mic.enabled) return;
        try {
          const wasSpeaking = detector.started;
          const samples = detector.push(data);
          if (samples) void respond(samples).catch(fail);
          else if (wasSpeaking !== detector.started)
            setPhase(detector.started ? "Hearing you" : "Listening");
        } catch (e) {
          fail(e);
        }
      };
      source.connect(capture);
      resume();
    } catch (e) {
      fail(e);
    }
  }
  const stop = (cancel = false) => {
    cancelled.current = cancel;
    if (timer.current) clearTimeout(timer.current);
    recorder.current?.stop();
    stream.current?.getTracks().forEach((t) => t.stop());
    setRecording(false);
  };
  useEffect(
    () => () => {
      session.current?.abort();
      cancelled.current = true;
      if (timer.current) clearTimeout(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  async function start() {
    setError("");
    cancelled.current = false;
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw Error("Microphone recording requires HTTPS or localhost.");
      const tracks = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = tracks;
      const r = new MediaRecorder(tracks);
      recorder.current = r;
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      r.onstop = () => {
        if (cancelled.current) return;
        setWorking(true);
        void normalizeAudio(
          new File(chunks, "voice.webm", { type: r.mimeType }),
        )
          .then(onRecording)
          .catch((e) => setError((e as Error).message))
          .finally(() => setWorking(false));
      };
      r.start();
      setRecording(true);
      timer.current = setTimeout(() => stop(), 120000);
    } catch (e) {
      stream.current?.getTracks().forEach((t) => t.stop());
      setError((e as Error).message);
    }
  }
  return (
    <div className={phase ? "voice-controls voice-live" : "voice-controls"}>
      {phase ? (
        <>
          <div
            className="voice-indicator"
            data-active={phase === "Speaking" || phase === "Hearing you"}
            aria-hidden="true"
          >
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="voice-state" role="status">
            <strong>{phase}</strong>
            <small>
              {delay
                ? "Last reply in " + delay + " s"
                : "English · Local voice"}
            </small>
          </div>
          {["Listening", "Hearing you", "Muted"].includes(phase) && (
            <button type="button" onClick={() => mute.current?.()}>
              {phase === "Muted" ? "Resume" : "Mute"}
            </button>
          )}
          {phase === "Speaking" && (
            <button type="button" onClick={() => playback.current?.stop()}>
              Skip reply
            </button>
          )}
          <button type="button" className="voice-stop" onClick={endSession}>
            Stop mic
          </button>
        </>
      ) : recording ? (
        <>
          <button type="button" onClick={() => stop()}>
            Stop and send voice
          </button>
          <button type="button" onClick={() => stop(true)}>
            Cancel recording
          </button>
          <span role="status">Recording · maximum two minutes</span>
        </>
      ) : (
        <>
          {onTurn && (
            <button
              type="button"
              aria-label="Start hands-free voice"
              className="voice-talk"
              title="Talk hands-free in English. Text stays in chat. Click Stop mic to end."
              disabled={disabled || working}
              onClick={() => void listen()}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <rect x="9" y="2" width="6" height="13" rx="3" />
                <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3" />
              </svg>
              Talk
            </button>
          )}
          <button
            type="button"
            aria-label={
              working ? "Transcribing locally" : "Start voice conversation"
            }
            title="Record and send a single voice message"
            disabled={disabled || working}
            onClick={() => void start()}
          >
            {compact && (
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 10v4m4-8v12m4-15v18m4-15v12m4-8v4" />
              </svg>
            )}
            {working
              ? "Transcribing locally…"
              : compact
                ? "Voice note"
                : "Start voice conversation"}
          </button>
        </>
      )}
      {error && <Notice error>{error}</Notice>}
    </div>
  );
}
