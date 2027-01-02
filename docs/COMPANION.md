# Set up your Nexus companion

## Follow a project build

Open the intended folder and choose **Agent** in VS Code or Nexus AI Workspace. A request such as “Using ReactJS with Vite please build me a calculator” starts a build directly. Choose **Chat** for an explanation. **Read only** blocks builds. **Review** waits for approval. **Workspace** can save eligible new or previously written files automatically. Dependency manifests, configuration changes and other protected edits still require review.

The file list updates as Nexus plans, writes and checks drafts. A checked draft has passed the builder's local source checks. It may still need review, dependencies or a successful build. In VS Code choose **Preview** on a checked draft to compare it with the original while other files are still being written.

After a successful write, expand **View changes** to see files and line counts for that save. Replacing a line counts as one removal and one addition. Chat examples and unsaved drafts never count as saved edits. In VS Code, select a filename to open it or **Diff** to compare the saved version with its original. Native comparisons are kept in memory for the last four saves in the current session. Older chats keep file names and any recorded counts.

### Continue or preview a project

Keep using the same conversation and folder. When older turns leave the 30-turn window, Nexus retains a short goal and up to 100 file names and content hashes from completed builds. It checks current files before reuse. Changed or unsaved files still need review. A new conversation starts with its own history.

In VS Code, ask “How do I run this code?” in a folder whose package.json declares Vite and a plain `vite` dev script. Nexus reads the saved manifest and offers **Run project**. Eligible new builds offer **Save and run** in Workspace mode or **Apply and run** during review. You can also say “Run it” in Agent mode.

Approve only projects you trust. These tasks require Node and npm on the local PATH and Microsoft Edge for browser checks. Nexus installs missing dependencies with lifecycle scripts disabled, asks Vite to compile with file output disabled, starts the dev server on loopback and checks application startup at 1280px and 390px. Project code, build plugins and Vite configuration execute with your permissions. Use **Stop preview** to end the task. **Apply files** by itself skips launching the new Vite project.

For an eligible new Vite app in **Workspace**, the **Save and run** prompt covers up to two repair attempts for compilation or startup failures. The selected project receives a shortened diagnostic, which can include names and source excerpts. Automatic repairs are limited to generated source files that still match the saved draft. Changes to the manifest, tests or files you edited stop automatic repair. A repeated error also stops retries. If the project has interactive elements, Nexus can plan a short check using button names, text fields and expected results. It uses a fresh browser session and blocks external page requests. Check the recorded steps. A missing or ambiguous interaction counts as unverified and cannot trigger an automatic rewrite on its own.

A build can propose up to 24 files at once. The clients check supported JavaScript and TypeScript syntax and static imports, then retry inconsistent drafts while retaining unaffected files. If the model rejects an oversized request, Nexus can omit surrounding context while keeping the target file and current task. A target that is still too large requires a smaller edit. For other npm projects, Agent offers to run the existing test script or an available build script when no tests are defined.

Select **Deep** for an extra design check before building. The client requests medium reasoning for that check and for ordinary Deep chat on supported models. The design check uses a bounded excerpt of the request and selected project context. Only the final design note can inform the draft. Incomplete notes are discarded. Structured JSON generation and continuations use low effort to keep the response focused on the file.

### Compare coding models

In Studio, open **Workspace tools → Evaluation → Coding checks** with two enabled text models. Pick a baseline and candidate, then choose **Compare coding models**. This saves a reusable eight-question suite and runs both base models against the same answers. The checks cover state updates, imports, filtering, grouping, microtasks, binary search, data aggregation and eviction. Inspect failed answers and latency under **Saved evaluations** before choosing a model. No generated program is executed by these short checks. Test real builds separately. Comparing models leaves your published setup unchanged.

To isolate reasoning effort, select the same model twice with different reasoning settings. Low disables extended thinking on supported models. Medium requests extra thinking time within the worker context and evaluation time limits. Compare completed runs and check the actual answers before changing the published project.

### Rank a local table

Choose Review or Workspace. In VS Code, open a saved CSV or TSV in the selected folder and ask “Give me the top 10 videos by views.” You can also include its path in the question in either client. If the folder contains several tables, name one or use the active editor. Local analysis accepts files up to 64 MiB. The smaller attachment limits still apply to chat uploads.

For video exports Nexus sums views across rows by content ID, falling back to the title when an ID is missing. Ask for “top 10 rows by Views” to rank individual records. You can also specify another numeric column. Rankings support 1–1,000 items and show the first 25 in chat. Check the skipped row count for totals and invalid values.

Follow with “Save that to a new Excel file.” The workbook includes the ranking and a summary. Nexus checks for changes to the source, creates a new name if necessary and offers **Show workbook**. Table processing stays local. The project connection authorizes the action without receiving the rows.

## Measure a reply

Turn on **Response timing** from **More actions** in the VS Code sidebar or the Windows app's sidebar. Expand **Activity** for a completed chat answer to see the first nonblank text and total time, including continuations. The clock starts when the client begins the completion request, after any earlier file or tool work. Timings stay in memory. The control starts off. For the separate Studio controls, see [Velocity in Studio](STUDIO_VELOCITY.md).

## Start a conversation

1. On the server PC, choose an installed chat model as the default. The test machine used Qwen3 4B Instruct 2507 Q4_K_M with llama.cpp, four CPU threads and an 8 GiB engine budget.
2. In **Skills & Integrations**, install **Local speech and voice**, then **Kokoro · Heart**. The second download adds a female American English voice. Both use the local CPU. The server uses Piper when Heart is absent. The installer checks the files against [pinned hashes](../workers/studio/media-manifest.json).
3. Open **AI Workspace** via HTTPS or localhost. Click **Talk**, grant microphone access, speak and pause. The microphone pauses during each answer. Use **Skip reply** to cut playback short, **Mute** for a break and **Stop mic** to release the microphone. Keep the tab open. A turn can last just under two minutes. A noisy room or a quiet voice can affect pause detection.
4. For a recording you want to keep, use **Voice note**. In Talk mode the speech service uses temporary audio and the chat retains text. Enabled skills can use that text under their usual permissions.

The server can preload the selected model while the microphone starts if the user can manage models and there is room for speech. It can reuse the worker until idle unloading or memory pressure. There is no hosted inference fee in this setup. Model context, memory, request size and concurrency limits still apply.

## Make it personal

Under **Skills & Integrations → Personal companion**, enter your preferred name, check **I created this personal Nexus companion** if applicable, add your goals and save. This describes your relationship to your companion. It grants no account rights. The profile belongs to this user and workspace, and stays out of project and API prompts.

Try “Remember that I prefer paper notebooks for weather observations.” Open a new general chat and ask “Would I prefer a tablet or a journal for logging rainfall?” A save confirmation follows a successful database write. For other conversations, choose **Memory → Enable memory suggestions** and review proposed notes. Archive outdated facts in Memory. Clearing the profile leaves saved memories and chat history intact.

Nexus retrieves relevant notes and can include up to three additional short preferences or goals when space permits. It can miss a connection. Keep important standing instructions in the profile. Avoid saving secrets.

Use the current six-digit code from your authenticator. Nexus checks [verification time automatically](DEPLOYMENT_GUIDE.md#automatic-verification-time) by default. Five unsuccessful attempts for the same username and network address in 15 minutes can pause retries for up to 15 minutes.

## Organize AI Workspace

Choose **General assistant → Auto** for everyday work. Open **Model & tools** to inspect the proposed model and available skills. Project chats keep their own configuration. External connections, browser actions and private data each keep their own access controls.

Open a chat’s **⋯ → Organize** menu. Type a new folder name or choose an existing one. Use **Pin to top** for important conversations. The folder selector filters history and search. New personal chats inherit the selected folder. Folders are private labels and do not grant access or change the assistant, project or memory scope.

Auto checks enabled chat files and the current memory budget before generation. Without a matching evaluation it estimates capacity from the parameter count and active weight share. Within 15% of the largest estimated active capacity it favors a loaded model and then lower weight traffic. Model size alone cannot establish quality.

Auto looks through your ten most recent successful evaluations for a base-model comparison involving that candidate. It uses one comparison at a time. Within that comparison, more passed checks win, with lower median response time breaking a tie. You can still choose a specific model or a measured evaluation in the selector. Different tasks can favor different models. An older test may not represent a new task.

## Install Nexus AI Workspace

Open **Home → Download for Windows** in Studio. The [Windows client](../apps/desktop/README.md) connects to the published project with its own key. Your PC runs local builds and tests. The project server runs inference.

**Updates**. Studio Downloads offers both the Windows installer and the VSIX. Use the current packages once to enable automatic installation. Connected clients check on startup and every 15 minutes. Desktop stages a verified installer for normal exit. In trusted workspaces, VS Code installs a verified VSIX and lets you reload when convenient. You can disable the extension check with `nexus.automaticUpdates`. Both clients require a published project with VS Code enabled.

In **Agent**, ask “Can you see my PC?” for the active access level. Choose **Find files** to search by name or type `text:budget` to search inside supported text files. Select a result to preview, summarize, rename or reveal it in Explorer. Previews stay local. Summaries and renames ask for approval.

The Windows signing account runs `npm run build` at the repository root. It packages changed clients, updates versions and signs both manifests. Studio can serve local packages from the client dist directories. For a separate server, set `NXLLM_CLIENT_RELEASE_RUNTIME` in the builder environment to the absolute path of the target runtime. A successful build then copies both verified releases to that runtime. See the [release instructions](../apps/desktop/README.md#updates). Keep signing credentials on the builder.

## Long responses and context

When a model signals an output limit, the editor requests the missing text and joins it to the answer. Build mode keeps completed files staged and continues the current file. Repetition, invalid output, user cancellation, loss of connection or a server restriction can still pause work. File permissions and review checks continue to apply.

Expand **Activity** to review progress and reported input and output tokens. As a conversation grows, the editor carries forward excerpts of the original request and recent work alongside the latest turns. The local history window keeps up to 30 turns. Excerpts can omit details. Local actions and unsuccessful turns stay out of that digest. Studio displays a status when it compacts context. The current request must fit the selected model.

## Choose tools per project

- **Web research** uses a configured SearXNG instance with JSON search enabled. Enable research for general chat in preferences. Projects have a separate research switch. Queries can leave your machine via search providers. Keep private details out of searches.
- In **My Projects**, open the project’s skills. Enable transcription and speech for a voice project. Enable **VS Code** for editor assistance, **Browser routines** for page reading and **Windows apps** to launch Calculator, Notepad, Paint or File Explorer. Save the draft and publish. Choose **Connect to VS Code** and verify the project URL in VS Code before pasting its key.
- In VS Code, install the [extension](../apps/vscode/README.md) from the VSIX if needed. Choose **Nexus → Connect Project** in a trusted workspace. Enter the published base URL ending in `/agents/<slug>/v1` and an `agents.invoke` key limited to that project. The extension uses VS Code secret storage. Use **Disconnect** when finished.
- Open **Nexus → Chat**. **Agent** defaults to Workspace access and can save new source files directly in the open folder. Use **Review** for approval before every write. Use **+ File** for existing files. **Browser** can follow same-site links, read more and request approval to expand sections in an isolated Edge session.
- From Studio, try “Open Calculator then visit https://example.org and read the title”. Select **Review in VS Code**. The handoff passes the plain task through a local application link. Keep sensitive text out of it. From VS Code, press **Ctrl+Shift+P → Nexus: Do Task** for the same commands. Choose **Run and save**, name the task “Morning check”, then use “Run automation Morning check” next time. The published project is checked at each run. Results appear in VS Code. Use **Delete Saved Automation** to remove a sequence.
- **Teach Browser Routine** opens a separate Edge session. Use a trusted public HTTPS address without a query or fragment. Alt-click up to 12 pieces of text, return to VS Code, choose **Finish** and review the selectors. **Run Browser Routine** asks before revisiting the page. Check that the page layout still matches. This version only re-reads selected text on one page. It does not sign in, type, submit forms or run on a schedule.

## What the measurements mean

Two disposable Studio evaluations used six identical, short exact-answer prompts on the development PC with four CPU threads, one slot and an 8 GiB engine budget. The times below cover model evaluation and exclude voice playback. One cold start per model is included in each set of six requests.

| Comparison | Passed checks | Median response time |
| --- | ---: | ---: |
| [Qwen2.5 0.5B](../benchmarks/results/2026-12-30T19-59-29-384Z-workspace-auto.json) | 1/6 | 290 ms |
| [OLMoE Instruct](../benchmarks/results/2026-12-30T20-00-38-370Z-workspace-auto.json) | 1/6 | 924 ms |
| Qwen3 4B in both comparisons | 4/6 each | 1,414 ms and 1,405 ms |

Auto chose Qwen3 4B both times. Exact matching penalized extra words, including a correct name embedded in a sentence. These checks measure a narrow combination of reasoning and following format instructions. The development results are separate from live server evaluations. Run a comparison in your own workspace for the tasks you care about.

To reproduce, run `node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/workspace-auto.mjs` with the local model assets. Set `NXLLM_COMPARE_OLMOE=1` for the second pair.

Each Edge run repeated the same short synthetic microphone question. The UI measures from detected end of turn to starting playback, excluding about 0.84 seconds of silence detection.

| Raw test result | First reply | Second reply on the same worker |
| --- | ---: | ---: |
| [Run 1](../benchmarks/results/2026-12-30T19-01-29-257Z-hands-free.json) | 9.8 s | 4.9 s |
| [Run 2](../benchmarks/results/2026-12-30T19-08-22-873Z-hands-free.json) | 11.9 s | 4.9 s |
| [Run 3](../benchmarks/results/2026-12-30T19-12-28-265Z-hands-free.json) | 11.8 s | 5.0 s |

Actual speech, longer answers, computer load and the network affect the delay. These samples cannot establish production latency or concurrent capacity.

The [reasoning check](../benchmarks/results/2026-12-30T18-55-56-763Z-companion.json) used fictional identities. The model corrected an incorrect capital and challenged both parties' claims, but contradicted its own percentage calculation. After adding checked arithmetic for simple relative changes, the [repeat test](../benchmarks/results/2026-12-30T19-17-27-089Z-companion.json) explained both reductions correctly. It still confused who created the companion with who developed the application. Studio now answers direct personal creator questions from the saved creator setting before calling the model. The [integration test](../tests/integration/companion.test.ts) exercises that path. Other wording can still reach the model. A personal profile and instructions cannot guarantee neutrality or accuracy.

For another run with the local test assets installed, build Studio first and use the disposable database wrapper.

```powershell
npm.cmd run build
node scripts/test-postgres.mjs tests/integration/companion.test.ts tests/integration/browser-routines.test.ts
node scripts/test-postgres.mjs tests/integration/studio2.browser.test.ts -t "handles two hands-free"
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/companion.mjs
```

Before rollout, measure median and 95th percentile delay on the actual server with varied utterances and simultaneous sessions. Score recall across unrelated conversations, corrections to previous memories, accidental activation in noisy rooms and factual consistency under opposing user preferences.
