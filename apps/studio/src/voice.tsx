import { useEffect, useRef, useState } from "react";
import { Notice } from "./ui";

/** Decode on the user's device; upload only bounded mono PCM for the local recognizer. */
export async function normalizeAudio(file: File): Promise<File> {
  if (file.size > 20 * 1024 ** 2)
    throw Error("Audio uploads are limited to 20 MB before conversion.");
  const context = new AudioContext();
  try {
    const data = await context.decodeAudioData(await file.arrayBuffer());
    if (data.duration > 120)
      throw Error("Choose a recording no longer than two minutes.");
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
            n +
            (c[a] ?? 0) * (1 - fraction) +
            (c[a + 1] ?? c[a] ?? 0) * fraction,
          0,
        ) / channels.length;
      view.setInt16(
        44 + i * 2,
        Math.round(Math.max(-1, Math.min(1, sample)) * 32767),
        true,
      );
    }
    return new File([buffer], file.name.replace(/\.[^.]*$/, "") + ".wav", {
      type: "audio/wav",
    });
  } finally {
    await context.close();
  }
}
export function VoiceControls({
  disabled,
  onRecording,
  compact = false,
}: {
  disabled: boolean;
  onRecording: (file: File) => Promise<void>;
  compact?: boolean;
}) {
  const [recording, setRecording] = useState(false),
    [working, setWorking] = useState(false),
    [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null),
    stream = useRef<MediaStream | null>(null),
    cancelled = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = (cancel = false) => {
    cancelled.current = cancel;
    if (timer.current) clearTimeout(timer.current);
    recorder.current?.stop();
    stream.current?.getTracks().forEach((t) => t.stop());
    setRecording(false);
  };
  useEffect(
    () => () => {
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
    <div className="voice-controls">
      {recording ? (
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
        <button
          type="button"
          aria-label={
            working ? "Transcribing locally" : "Start voice conversation"
          }
          title="Start voice conversation"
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
              ? "Voice"
              : "Start voice conversation"}
        </button>
      )}
      {error && <Notice error>{error}</Notice>}
    </div>
  );
}
