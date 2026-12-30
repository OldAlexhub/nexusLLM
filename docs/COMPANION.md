# Set up your Nexus companion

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

Sign-in throttling checks the username and network address before the server can verify ownership. Five failures in 15 minutes can pause retries for up to 15 minutes. Check the displayed remaining time and the saved login details. An ordinary sign-in screen alone does not indicate a lockout.

## Choose tools per project

- **Web research** uses a configured SearXNG instance with JSON search enabled. Enable research for general chat in preferences. Projects have a separate research switch. Queries can leave your machine via search providers. Keep private details out of searches.
- In **My Projects**, open the project’s skills. Enable transcription and speech for a voice project. Enable **VS Code** for editor assistance or **Browser routines** for page reading. Publish the changes to update desktop access. Draft changes do not affect an existing published version.
- In VS Code, install the [extension](../apps/vscode/README.md) from the VSIX if needed. Choose **Nexus → Connect Project** in a trusted workspace. Enter the published base URL ending in `/agents/<slug>/v1` and an `agents.invoke` key limited to that project. The extension uses VS Code secret storage. Use **Disconnect** when finished.
- Use **Explain Selection** or **Propose Edit** on non-sensitive code. You review a diff before applying an unsaved edit. **Ask Project** sends your question to the published specialist. A project can have its own tools and memory.
- **Teach Browser Routine** opens a separate Edge session. Use a trusted public HTTPS address without a query or fragment. Alt-click up to 12 pieces of text, return to VS Code, choose **Finish** and review the selectors. **Run Browser Routine** asks before revisiting the page. Check that the page layout still matches. This version only re-reads selected text on one page. It does not sign in, type, submit forms or run on a schedule.

## What the measurements mean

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
