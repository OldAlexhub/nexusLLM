// Maintainer-only resolution. Runtime installers use this checked-in immutable lock.
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
const headers = {
  "User-Agent": "NexusLLM-development",
  "Accept-Encoding": "identity",
};
const hash = (b) => createHash("sha256").update(b).digest("hex");
async function asset(url, destination, storage = "runtime") {
  const h = await fetch(url, { method: "HEAD", redirect: "manual", headers });
  const linked = h.headers.get("x-linked-etag")?.replaceAll('"', "");
  if (linked && /^[a-f0-9]{64}$/.test(linked))
    return {
      url,
      destination,
      storage,
      sha256: linked,
      size: Number(h.headers.get("x-linked-size")),
    };
  const r = await fetch(url, { headers });
  if (!r.ok) throw Error(url + ": " + r.status);
  const b = Buffer.from(await r.arrayBuffer());
  return { url, destination, storage, sha256: hash(b), size: b.length };
}
const python = JSON.parse(
  await fs.readFile("workers/training/runtime-manifest.json"),
).python.file;
const piper = JSON.parse(
  await fs.readFile(".nxllm-dev/studio2-prototype/piper-report.json"),
);
const whisper = (
  await (
    await fetch(
      "https://api.github.com/repos/ggml-org/whisper.cpp/releases/tags/b5907",
      { headers },
    )
  ).json()
).assets.find((a) => a.name === "whisper-bin-x64.zip");
const whisperModel = (
  await (
    await fetch("https://huggingface.co/api/models/ggerganov/whisper.cpp")
  ).json()
).sha;
const voices = (
  await (
    await fetch("https://huggingface.co/api/models/rhasspy/piper-voices")
  ).json()
).sha;
const voicePrefix = `https://huggingface.co/rhasspy/piper-voices/resolve/${voices}/en/en_US/ljspeech/medium/`;
const speech = {
  version: "whisper-b5907_piper-1.8.0",
  license:
    "whisper.cpp and Whisper models MIT; Piper GPL-3.0-or-later; LJSpeech voice MIT with public-domain training recordings; CPython PSF-2.0; dependencies retain bundled licenses",
  files: [
    { ...python, destination: "python", archive: "zip" },
    {
      url: whisper.browser_download_url,
      sha256: whisper.digest.replace("sha256:", ""),
      size: whisper.size,
      destination: "whisper",
      archive: "zip",
    },
    await asset(
      `https://huggingface.co/ggerganov/whisper.cpp/resolve/${whisperModel}/ggml-base.bin`,
      "ggml-base.bin",
      "models",
    ),
    await asset(
      voicePrefix + "en_US-ljspeech-medium.onnx",
      "voice.onnx",
      "models",
    ),
    await asset(
      voicePrefix + "en_US-ljspeech-medium.onnx.json",
      "voice.onnx.json",
      "models",
    ),
    await asset(voicePrefix + "MODEL_CARD", "VOICE_MODEL_CARD", "models"),
  ],
};
for (const p of piper.install) {
  const f = await asset(p.download_info.url, "packages");
  if (f.sha256 !== p.download_info.archive_info.hashes.sha256)
    throw Error("wheel hash");
  speech.files.push({ ...f, archive: "zip" });
}
const tess = "87416418657359cb625c412a48b6e1d6d41c29bd";
const ocr = {
  version: "tesseract-js-7_tessdata-" + tess.slice(0, 12),
  license:
    "Tesseract.js, Tesseract and tessdata_fast Apache-2.0; canvas MIT; pdf.js Apache-2.0",
  files: await Promise.all(
    ["eng", "ara"].map((n) =>
      asset(
        `https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/${tess}/${n}.traineddata`,
        n + ".traineddata",
        "models",
      ),
    ),
  ),
};
const visionSha = "72e986006ef53e37cdd3f6d4241c90b0f01df376";
const vision = {
  version: "smolvlm-500m-" + visionSha.slice(0, 12),
  license: "SmolVLM-500M-Instruct Apache-2.0; llama.cpp MIT",
  files: await Promise.all(
    [
      "SmolVLM-500M-Instruct-Q8_0.gguf",
      "mmproj-SmolVLM-500M-Instruct-Q8_0.gguf",
      "README.md",
    ].map((n) =>
      asset(
        `https://huggingface.co/ggml-org/SmolVLM-500M-Instruct-GGUF/resolve/${visionSha}/${n}`,
        n,
        "models",
      ),
    ),
  ),
};
await fs.writeFile(
  "workers/studio/media-manifest.json",
  JSON.stringify({ ocr, speech, vision }, null, 2) + "\n",
);
console.log(
  Object.entries({ ocr, speech, vision }).map(([k, v]) => ({
    kind: k,
    bytes: v.files.reduce((n, f) => n + f.size, 0),
  })),
);
