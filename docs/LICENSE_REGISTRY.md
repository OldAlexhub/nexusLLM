# Licence Registry

Nexus LLM is Apache-2.0. Everything below was checked on 2026-11-28 unless noted. "Bundled" means shipped in this
repository or its npm dependencies; "downloaded" means fetched on the owner's request into the runtime or model
folders (never committed).

## Studio 2.0 optional components (checked 2026-11-30)

These components retain their own licenses; the application's Apache-2.0 license
does not replace them. The installer retrieves pinned upstream distributions,
including their license files. SearXNG source and original downloaded archives
remain in the runtime download cache. Compatibility patches are readable in
`apps/server/src/modules/skills/studio-runtime.ts`.

| Component                                   | Pinned version/source                              | License                                                                          |
| ------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------- |
| SearXNG                                     | `ac80ddb032691c723bdf0ecb4ab71848036a6cb7`         | AGPL-3.0-or-later                                                                |
| Waitress                                    | 3.0.2                                              | ZPL-2.1                                                                          |
| CPython embedded                            | 3.12.10                                            | PSF-2.0                                                                          |
| Deno                                        | 2.9.8                                              | MIT                                                                              |
| Pyodide                                     | 314.0.8                                             | MPL-2.0; bundled CPython and scientific packages retain their licenses           |
| webR                                        | 0.6.1                                              | Distributed binaries GPL-3.0; JavaScript wrapper MIT; R GPL-2.0-or-later         |
| Tesseract.js / English+Arabic tessdata_fast | 7.0.0 / `87416418657359cb625c412a48b6e1d6d41c29bd` | Apache-2.0                                                                       |
| whisper.cpp / multilingual base weights     | b5907 / pinned ggerganov release in manifest       | MIT                                                                              |
| Piper / ONNX Runtime                        | 1.8.0 / 1.32.0                                     | GPL-3.0 / MIT                                                                    |
| [Kokoro ONNX and Heart](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231) | Optional pinned v1.0 quantized model, tokenizer and af_heart | Apache-2.0 |
| Playwright Core for the desktop extension | Pinned in apps/vscode/package-lock.json | Apache-2.0 with third-party notices included in the extension |
| LJSpeech medium voice                       | Pinned `rhasspy/piper-voices` model and model card | Repository MIT; LJSpeech data public domain, trained from scratch per model card |
| SmolVLM 500M Instruct GGUF + projector      | `72e986006ef53e37cdd3f6d4241c90b0f01df376`         | Apache-2.0                                                                       |
| @napi-rs/canvas                             | 1.2.1                                              | MIT; bundled native dependencies retain their notices                            |
| llama.cpp optional Vulkan build             | b12774                                             | MIT; uses the user's installed graphics driver                                   |

Exact URLs, SHA-256 digests, package versions and model cards are in
[runtime-manifest.json](../workers/studio/runtime-manifest.json) and
[media-manifest.json](../workers/studio/media-manifest.json).
Corresponding upstream sources: [SearXNG](https://github.com/searxng/searxng/tree/ac80ddb032691c723bdf0ecb4ab71848036a6cb7),
[webR](https://github.com/r-wasm/webr/tree/v0.6.1),
[Pyodide](https://github.com/pyodide/pyodide/tree/314.0.8),
[Piper](https://github.com/OHF-Voice/piper1-gpl),
[Piper license notes](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md),
[whisper.cpp](https://github.com/ggml-org/whisper.cpp/tree/b5907),
[SmolVLM model](https://huggingface.co/ggml-org/SmolVLM-500M-Instruct-GGUF/tree/72e986006ef53e37cdd3f6d4241c90b0f01df376).
No commercial AI subscription is required. Optional CUDA training remains subject
to the separate runtime notices already recorded below; Studio 2.0 GPU vision uses Vulkan.

## Runtime npm dependencies (pinned in package-lock.json)

| Package                   | Version | Licence      |
| ------------------------- | ------- | ------------ |
| fastify                   | 5.12.8  | MIT          |
| @fastify/static           | 10.1.11 | MIT          |
| @fastify/cookie           | 11.1.5  | MIT          |
| @fastify/multipart        | 10.1.8  | MIT          |
| zod                       | 4.6.7   | MIT          |
| pg                        | 8.23.1  | MIT          |
| mammoth                   | 1.13.0  | BSD-2-Clause |
| exceljs                   | 4.4.0   | MIT          |
| pdfjs-dist                | 6.5.438 | Apache-2.0   |
| fflate                    | 0.8.3   | MIT          |
| typescript                | 5.9.3   | Apache-2.0   |
| @modelcontextprotocol/sdk | 1.32.2  | MIT          |
| quickjs-emscripten        | 0.32.0  | MIT          |

TypeScript is also a runtime dependency for the fixed source-analysis and test workers in Coding Workspace. Repository configuration is not executed. Selected supported test source runs inside QuickJS WebAssembly without host APIs; npm packages and scripts are not run on the server.
The MCP SDK licence was checked from its installed manifest on 2026-11-29. It supplies the standard protocol client; provider schemas are interpreted by a bounded local validator.

## Build and test tooling (devDependencies)

| Package                                     | Version                   | Licence               |
| ------------------------------------------- | ------------------------- | --------------------- |
| esbuild                                     | 0.28.2                    | MIT                   |
| vite                                        | 8.3.8                     | MIT                   |
| @vitejs/plugin-react                        | 6.3.0                     | MIT                   |
| vitest                                      | 5.1.0                     | MIT                   |
| tsx                                         | 4.23.15                   | MIT                   |
| react, react-dom                            | 19.3.1                    | MIT                   |
| marked                                      | 18.2.0                    | MIT                   |
| dompurify                                   | 3.4.17                    | MPL-2.0 OR Apache-2.0 |
| @types/node, @types/react, @types/react-dom | 24.19.2 / 19.3.0 / 19.3.0 | MIT                   |

Additional build/test tools: @playwright/test 1.65.1 (Apache-2.0), pgsql-parser 18.4.9 (MIT),
prettier 3.10.1 (MIT), @types/pg 8.23.1 (MIT). Added package licences were checked from the installed package
manifests. Exact transitive versions are locked. ExcelJS uses an override to UUID ^11.1.1 for its v4 ID generator.

The generated CycloneDX inventory is [SBOM.cdx.json](SBOM.cdx.json). It includes runtime and build dependencies.
Regenerate with `npm sbom --sbom-format cyclonedx`. Package metadata is inventory evidence, not a legal opinion.

## Native engine (downloaded or built from source)

| Component                                         | Version                                  | Licence                            | Notes                                                                                                       |
| ------------------------------------------------- | ---------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| llama.cpp / ggml                                  | v1.1.0, build b12774, commit `171527522` | MIT                                | Release zips SHA-256-verified (`workers/inference/engine-manifest.json`); source build from the same commit |
| LLVM OpenMP runtime (`libomp.dll` in the CPU zip) | bundled by upstream                      | Apache-2.0 WITH LLVM-exception     | Shipped inside the llama.cpp release zip                                                                    |
| NVIDIA CUDA runtime (optional CUDA variant only)  | 13.5                                     | NVIDIA CUDA EULA (redistributable) | Optional, not needed for CPU operation; review before redistribution                                        |

## Optional managed training runtime

CPython 3.12.10 uses PSF-2.0; pip 25.3 uses MIT. The original Qwen2.5 0.5B Instruct weights at revision
`c89bee90d9f811437d9735454613c35b4a3c4dc8` use Apache-2.0. All are acquired separately through pinned downloads.
The 46 exact Windows CPU wheel URLs, versions, hashes and wheel-metadata licenses are recorded in
`workers/training/packages-win32.json` and [SBOM-training.cdx.json](SBOM-training.cdx.json). This includes
PyTorch 2.14.0+cpu (its bundled components have the compound license expression recorded in the inventory),
Transformers 5.24.1 (Apache-2.0), safetensors 0.8.0 (Apache-2.0), gguf 0.19.0 (MIT), Accelerate 1.16.0 (Apache-2.0) and psutil 7.2.2 (BSD-3-Clause).
The application retains wheel license files in the installed runtime. No GPU dependencies are required for this path.

The optional GPU runtime uses the separately pinned `workers/training/packages-win32-cuda.json`, replacing the CPU torch wheel with `2.14.0+cu130`; the other 45 wheels match. Its PyTorch package metadata does not replace the separate NVIDIA license terms for bundled [CUDA 13.0](https://docs.nvidia.com/cuda/archive/13.0.0/eula/index.html), [cuDNN](https://docs.nvidia.com/deeplearning/cudnn/backend/latest/reference/eula.html) or the host driver. GPU operation is optional and does not make those vendor components Apache-licensed. The pinned original Qwen2.5 1.5B Instruct training weights at revision `989aa7980e4cf806f80c7fef2b1adb7bc71aa306` are Apache-2.0 ([upstream model card](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct/blob/989aa7980e4cf806f80c7fef2b1adb7bc71aa306/README.md)). The application itself remains Apache-2.0.

## Host and toolchain (not redistributed)

Windows (host OS), Visual Studio Build Tools 18 (MSVC 14.50, CMake, Ninja), Windows SDK 10.0.26100 and Node.js 24 are
used to build and run, and are not part of Nexus LLM. Their licences apply to their own use.

## Models

See [MODEL_COMPATIBILITY.md](MODEL_COMPATIBILITY.md) for the catalogue. Licences were read from each Hugging Face
repository's model-card metadata on 2026-11-28; open-weight is not assumed to mean unrestricted.

| Model                        | Repository (revision)                                       | Licence                             | Commercial use | Status                                                                |
| ---------------------------- | ----------------------------------------------------------- | ----------------------------------- | -------------- | --------------------------------------------------------------------- |
| Qwen2.5 0.5B / 1.5B Instruct | Qwen/… (pinned)                                             | Apache-2.0                          | Yes            | Catalogue                                                             |
| Qwen2.5 Coder 7B Instruct    | Qwen/… (pinned)                                             | Apache-2.0                          | Yes            | Catalogue                                                             |
| Qwen3.5 9B                   | [Qwen original](https://huggingface.co/Qwen/Qwen3.5-9B), [Unsloth GGUF](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/tree/3885219b6810b007914f3a7950a8d1b469d598a5) | Apache-2.0 | Yes | Optional text inference, checked 2027-01-02 |
| Qwen3 4B Instruct 2507       | Qwen original `cdbee75`; unsloth GGUF `a06e946`             | Apache-2.0                          | Yes            | Pinned training/inference catalogue; verification reported separately |
| Qwen3 4B / 8B                | Qwen/… (pinned)                                             | Apache-2.0                          | Yes            | Catalogue                                                             |
| Qwen3-30B-A3B                | Qwen/Qwen3-30B-A3B-GGUF (`e4d4baf`)                         | Apache-2.0                          | Yes            | Research model (approved)                                             |
| Qwen3 Coder 30B-A3B          | unsloth/… (`b17cb02`), community GGUF of an Apache-2.0 base | Apache-2.0                          | Yes            | Catalogue; community conversion                                       |
| gpt-oss 20B                  | ggml-org/gpt-oss-20b-GGUF (`41e8a94`)                       | Apache-2.0 + usage policy           | Yes            | Catalogue                                                             |
| OLMoE-1B-7B-0924-Instruct    | allenai/OLMoE-1B-7B-0924-Instruct-GGUF (`02ab6ea`)          | Apache-2.0                          | Yes            | Research model (methodology)                                          |
| Nomic Embed Text v1.5        | nomic-ai/… (`0188c9b`)                                      | Apache-2.0                          | Yes            | Catalogue                                                             |
| Qwen3 Embedding 0.6B         | Qwen/… (`370f27d`)                                          | Apache-2.0                          | Yes            | Catalogue                                                             |
| **Qwen2.5 3B Instruct**      | Qwen/…                                                      | **Qwen Research License**           | **Restricted** | **Excluded**                                                          |
| OLMoE-1B-7B-0125-Instruct    | allenai/…                                                   | not declared in repository metadata | Unknown        | Not used                                                              |

## Research references (studied, not bundled)

| Project                         | Licence    | Use                                      |
| ------------------------------- | ---------- | ---------------------------------------- |
| kimi-k3-in-c (commit `b26ee82`) | Apache-2.0 | Read for prior-art study; no code copied |
