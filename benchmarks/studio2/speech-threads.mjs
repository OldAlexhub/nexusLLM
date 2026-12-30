import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir, cpus } from "node:os";
import { join } from "node:path";
import { nativeTask } from "../../apps/server/src/modules/skills/native-task.ts";
import {
  StudioRuntimes,
  studioAssets,
} from "../../apps/server/src/modules/skills/studio-runtime.ts";

const rt = new StudioRuntimes(".nxllm-dev/runtime", ".nxllm-dev/models");
const speech = rt.describe("speech");
if (!speech.ready) throw Error("Install local speech in Studio first.");
const cwd = await mkdtemp(join(tmpdir(), "nexus-voice-"));
const trials = [],
  at = new Date().toISOString();
try {
  // Recreate the original default session with the same pinned Python and Piper.
  const baseline = join(cwd, "baseline.py");
  await writeFile(
    baseline,
    `import json, sys, wave
from piper import PiperVoice, SynthesisConfig
r = json.loads(sys.stdin.read())
voice = PiperVoice.load(r['model'], use_cuda=False)
with wave.open(r['output'], 'wb') as audio:
    voice.synthesize_wav(r['text'], audio, syn_config=SynthesisConfig())
`,
  );
  for (const text of [
    "Yes, let's try it.",
    "The train is faster. Take the bus if you have more time and want to save money.",
    "I'd start with a small test this afternoon. Then we can check the results together and decide what to change tomorrow.",
  ]) {
    for (const threads of ["default", 4, 4, "default"]) {
      const output = join(cwd, "reply.wav");
      const { durationMs, peakMemoryBytes } = await nativeTask(
        join(rt.path("speech"), "python/python.exe"),
        [threads === 4 ? join(studioAssets, "speech-worker.py") : baseline],
        {
          cwd,
          signal: AbortSignal.timeout(120000),
          timeoutMs: 120000,
          memoryMb: 1536,
          stdin: JSON.stringify({
            model: join(rt.modelPath("speech"), "voice.onnx"),
            text,
            output,
          }),
        },
      );
      const wav = await readFile(output);
      if (
        wav.toString("ascii", 0, 4) !== "RIFF" ||
        wav.length <= 44 ||
        !wav.subarray(44).some((x) => x !== 0)
      )
        throw Error("Invalid reply");
      trials.push({
        text,
        threads,
        durationMs,
        peakMemoryBytes,
        bytes: wav.length,
      });
      console.log(threads, durationMs, wav.length);
    }
  }
  const median = (threads) => {
    const samples = trials
      .filter((t) => t.threads === threads)
      .map((t) => t.durationMs)
      .sort((a, b) => a - b);
    return (samples[2] + samples[3]) / 2;
  };
  const report = {
    at,
    cpu: cpus()[0].model,
    speech: speech.version,
    scope:
      "Local Windows job, 25% CPU and 1536 MiB. Fresh process per synthesis. Three synthetic replies in ABBA order. Checks nonempty WAV, does not score naturalness or total turn time.",
    medianMs: { default: median("default"), four: median(4) },
    trials,
  };
  console.log(report.medianMs);
  await writeFile(
    "benchmarks/results/" + at.replace(/[:.]/g, "-") + "-speech-threads.json",
    JSON.stringify(report, null, 2) + "\n",
  );
} finally {
  await rm(cwd, { recursive: true, force: true });
}
