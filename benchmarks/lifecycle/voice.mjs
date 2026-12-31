// Real local speech and transcription using a synthetic microphone input.
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { fixture } from "../tasks/fixture.mjs";
import { localMedia } from "../../apps/server/src/modules/skills/media.ts";
import { StudioRuntimes } from "../../apps/server/src/modules/skills/studio-runtime.ts";
// Convert the local engine's canonical mono PCM output to the Studio microphone format.
function microphone(wav) {
  assert.equal(wav.toString("ascii", 36, 40), "data");
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), 16);
  const scale = wav.readUInt32LE(24) / 16000;
  const count = Math.floor(wav.readUInt32LE(40) / (2 * scale));
  const input = Buffer.alloc(44 + 2 * count);
  wav.copy(input, 0, 0, 44);
  input.writeUInt32LE(input.length - 8, 4);
  input.writeUInt32LE(16000, 24);
  input.writeUInt32LE(32000, 28);
  input.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    const pos = i * scale,
      j = Math.floor(pos),
      f = pos - j;
    const a = wav.readInt16LE(44 + j * 2);
    const b = wav.readInt16LE(Math.min(wav.length - 2, 46 + j * 2));
    input.writeInt16LE(Math.round(a * (1 - f) + b * f), 44 + i * 2);
  }
  return input;
}
const { ctx, env } = await fixture();
try {
  const runtimes = new StudioRuntimes(
    resolve(".nxllm-dev/runtime"),
    resolve(".nxllm-dev/models"),
  );
  const scope = { engine: ctx.engine, studioRuntimes: runtimes };
  const proof = {
    synthetic: true,
    voice: runtimes.describe("kokoro").ready ? "Kokoro" : "Piper",
    rows: [],
  };
  for (const text of [
    "What is the capital of France?",
    "A morning train departs at eight. Please bring your transit card for inspection.",
    "The library opens at nine tomorrow morning. ".repeat(5),
  ]) {
    const wav = await localMedia(
      scope,
      "speak",
      { text },
      AbortSignal.timeout(60000),
    );
    assert.equal(wav.audio.toString("ascii", 0, 4), "RIFF");
    const result = await localMedia(
      scope,
      "transcribe",
      { filename: "probe.wav", content: microphone(wav.audio), language: "en" },
      AbortSignal.timeout(60000),
    );
    assert(result.text.trim());
    proof.rows.push({
      text,
      transcript: result.text,
      bytes: wav.audio.length,
      rate: wav.audio.readUInt32LE(24),
      speakMs: wav.durationMs,
      asrMs: result.durationMs,
      speakPeak: wav.peakMemoryBytes,
      asrPeak: result.peakMemoryBytes,
    });
    console.log(text.length, wav.peakMemoryBytes, result.peakMemoryBytes);
  }
  assert.match(proof.rows[0].transcript, /France/i);
  writeFileSync(
    "benchmarks/results/phase10-voice.json",
    JSON.stringify(proof, null, 2) + "\n",
  );
} finally {
  await env.cleanup();
}
