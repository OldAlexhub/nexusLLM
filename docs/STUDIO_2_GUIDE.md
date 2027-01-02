# Studio 2.0: research, data science, media and specialists

These capabilities run on your server. The browser is the normal interface;
Python, R and media tools do not require terminal commands from users.
For chat layout, conversation history, rename/delete controls and keyboard
shortcuts, see [AI Workspace](WORKSPACE_GUIDE.md).

## Install local capabilities

Open **Skills & Integrations → Install local capabilities** as an administrator.
Install the capabilities you need. The cards show download size, progress,
versions and licenses. Downloads are pinned and SHA-256 checked before installation.
The first installation needs internet access; Python/R and media inference then
operate locally. Existing chat GGUF files are preserved.

On Windows x64, Studio manages these separate optional components:

| Capability          | Local components                                 | What to expect                                                                                                                  |
| ------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Web research        | SearXNG and Waitress                             | Searches public providers; availability depends on their policies and the server's internet connection.                         |
| Data science        | Pyodide, webR and Deno                           | Python scientific packages and base R in a restricted execution environment.                                                    |
| OCR                 | Tesseract with English and Arabic data           | Images and up to ten pages of scanned PDF; check recognition errors.                                                            |
| Speech              | whisper.cpp multilingual base, Piper LJSpeech and optional Kokoro Heart | Local transcription and English speech output. Arabic transcription is supported by the model but is not yet acceptance-tested. |
| Image understanding | SmolVLM 500M and llama.cpp                       | Small local vision model; descriptions can omit details or be wrong. OCR is preferable for reading text.                        |

The inference engine is installed through **Administration → Model Manager**.
CPU is the default for image understanding. The optional Vulkan engine can also
be installed there. Choose Vulkan in the image-understanding skill to request
GPU execution; it requires a device reporting at least 4 GB free graphics memory.
The existing RAM admission and process limits still apply. GPU memory is checked
before launch; this is not an operating-system-enforced VRAM quota.

## Search and read public sources

After installing local web research, choose **Use local search**, then enable
**Allow web research for current-information questions** and save preferences.
Use **Test live search** to check the actual provider connection.

In AI Workspace, ask a current-information question, such as “Find the latest
Artemis mission news and compare sources” or “What is today's New York weather?”
You can also supply public HTTPS pages to read or compare. In personal chat,
a follow-up such as “search the web about her” can reuse a public name from
a recent request. Nexus asks for clarification when the reference is unclear.
It sends the search terms or URLs without attaching messages, documents or
saved memories.

Questions about who developed Nexus credit Old Alex Hub, LLC. Asking about
Mohamed Gad by name requests live research with Old Alex Hub as the default
affiliation. Specify a different organization if you mean someone else.
An attribution or search snippet alone cannot support a biography. Nexus
checks opened pages for the requested name and any supplied organization,
including public profile information embedded in the page.

Research answers cite relevant opened pages. A retrieval timestamp is different
from a publication date. A search without page reading can show labeled snippets.
If it cannot verify a generated summary against retrieved text, it shows the
retrieved evidence instead. Failed or unconfigured providers cannot be replaced
with invented search results. Project research has its own permission under
**Boundaries** and must also be enabled as a project skill.

## Analyze spreadsheets without writing code

Start a conversation, attach a CSV, TSV or Excel `.xlsx` file, then describe the
analysis. For example:

- “Use Python to clean missing values and duplicates, fit a regression, and save a chart and cleaned CSV.”
- “Use R to compare these groups, report assumptions and uncertainty, and create a downloadable report.”
- “Train a regression model with a held-out test split and report the test error.”

Nexus generates code, executes it, and explains the actual output. The executed
code, execution receipt, results and requested files are downloadable. Failed
AI-generated code gets at most one correction attempt using its actual error;
explicitly supplied code runs once. Every attempt is recorded. Formula-like CSV
cells are exported as literal text, preserving the existing spreadsheet protection. PNG/SVG charts display in
the conversation. A `chart.json` result uses the built-in interactive plot.
The **Skills and file creation** panel lets you choose Python or R, an attachment
and worksheet explicitly. An optional code editor is available there.

Python includes pandas, NumPy, SciPy, scikit-learn and Matplotlib. R includes
base, stats, graphics, grDevices and utils; R charts use PDF files. Additional package installation is
disabled during execution. Forecasts and machine-learning results depend on the
data and method; a synthetic demonstration does not establish business accuracy.

For database data, configure an approved read-only lookup in **Skills &
Integrations**, enable both Database and Python & R in the project, and select
that lookup in the skill form. Only its authorized rows and columns become
analysis input. Database credentials never enter the analysis runtime.

Each analysis attempt has a 60-second execution limit, a 1.5 GiB process budget,
a 1 GiB Wasm linear-memory ceiling and a 25% machine CPU cap. Input is limited
to 5 MB of normalized CSV; runtime output is at most eight files totaling 5 MB,
plus the application's code and execution receipt.
Code cannot read application or arbitrary host files, use networking, subprocesses, FFI or application
secrets. It reads `/input/data.csv` and writes downloadable files under the
virtual `/output` directory. The Deno JavaScript bridge can read the pinned runtime
directory only. Resource refusals are shown as failures, not
successful analyses. These limits are shared with model RAM admission.

## Work with images, scans and audio

Attach an image and ask what it shows. For text, request “Extract the text using
OCR”; specify a scanned document when an image and PDF are both attached.
Use the skill panel's **Attached source** selector when more than one file
could match. Images and PDFs can also be added to project knowledge; OCR runs
locally before indexing scanned content.

Choose **Talk** for an ongoing [voice conversation](COMPANION.md). For a saved
recording, choose **Voice note** or **Start voice conversation**, allow microphone access in the browser,
then **Stop and send voice**. Nexus transcribes the recording, answers locally
and provides an audio player. HTTPS or localhost is required for microphone
capture. **Cancel recording** discards the current capture. Supported audio
uploads are converted in the browser to mono 16 kHz PCM WAV. Recordings are
limited to two minutes and the normal private-attachment quota.

Ask to transcribe or summarize an uploaded recording. Transcripts and synthesized
WAV files are private downloads. Both Heart and Piper read English.
Arabic text-to-speech requires another verified voice and is not claimed here.
Transcription and synthesis remain CPU-based. Optional GPU vision does not
change Python/R isolation or enable arbitrary generated GPU code.

## Build a restricted company specialist

Choose **Create AI Project → Company policies and procedures**. Define its
responsibilities, upload approved policies, and wait for indexing. In
**Boundaries**, set allowed subjects, prohibited subjects/actions, the refusal
and human-escalation messages. New strict templates enable semantic validation.
Choose an installed scope-validation model, or use the project's chat model.
Qwen3 4B is the model used in local acceptance; test your own policies and language.

Strict semantic answers require a scope decision, an independent scope check,
current authorized sources, exact source quotations and an evidence-verification
pass. Scope checks consult relevant source filenames and excerpts to recognize
company terminology. Missing models, pending indexing and answer-verification
failures are reported separately from out-of-scope requests. Conflicting values
may be reported with their sources, without guessing a resolution.
[Source retrieval correction and automatic index repair](PROJECT_SOURCE_ACCEPTANCE.md).
A model cannot grant tools, access another tenant's data,
approve an exception or change application authorization.

Use **Test** for ordinary questions, paraphrases, multilingual requests and
instruction overrides. Publish the saved draft in **Publish**, then test the
generated API. The published API and delegated agent workflows use the same
restrictions. Configuration changes require republishing. Uploading a policy
indexes it; training is optional and does not replace source verification.

Existing saved projects retain their legacy source-excerpt configuration.
Enable **Require semantic scope validation**, test it, and republish to upgrade.
Legacy literal controls are labeled explicitly. Small acceptance sets do not
prove perfect semantic classification or prompt-injection immunity.

## Deploy and retain data

See [the deployment guide](DEPLOYMENT_GUIDE.md) for Nexus-managed PostgreSQL,
stable application secrets, persistent runtime/data storage and `C:\models`.
New media weights live under `C:\models\studio-2`; the original GGUFs are not
renamed or removed. Runtime installations and SearXNG settings belong outside
release directories. Back up PostgreSQL, application storage and encrypted
configuration. Restore into a separate test application before relying on a
production backup. Model/runtime downloads can be reinstalled from their pins.
