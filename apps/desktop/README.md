# Nexus AI Workspace for Windows

Run the x64 installer from `apps/desktop/dist/Nexus-AI-Workspace-Setup.exe`. This local build is unsigned. Connect with the HTTPS server URL or the published project API URL and a project-scoped key. Enable the VS Code skill in Studio and publish the project first. Server URLs list only published specialists visible to the supplied key.

Choose a folder, then select access for this session. Selecting another folder resets access to Review.

## Working in Agent

Ask directly in the composer. “Search the web for Three.js lighting” uses project research and shows source links. The server needs managed SearXNG or a working JSON provider, the Web research skill and explicit public queries enabled on the published project. Only put public information in a search request. For private context, keep the public query separate using **Web**. “Visit https://example.org and find pricing” offers a browser session. “Open Notepad” offers a reviewed PC task.

During a build, **Enter** steers the draft before it can be saved. **Queue** or **Ctrl+Shift+Enter** saves a separate request. During chat, Enter queues a follow-up. Queued messages can be edited, reordered or removed. A stop, error or file review pauses pending messages in history. Select a paused message to put it back in the composer. **Shift+Enter** adds a line. **■** stops the current request.

“Review this project” can propose relevant saved source files to send to the project model. You can decline. Builds check draft syntax where supported and inspect simple HTML entry points for common wiring and lighting problems. Nexus attempts one additional repair for these site checks. Inspect any remaining issues before applying. These checks do not prove a site rendered successfully.

“Remember that I prefer TypeScript” saves a personal note across chats in this desktop connection. “What do you remember?” lists saved notes. “Forget memory 1” removes one. Notes provide context to the project model for chat replies. They stay separate from Studio, VS Code and public search queries. Disconnecting removes local notes and chats. Past messages may contain copies of saved information.

| Access | Local actions |
| --- | --- |
| Read only | Chat, explicit attachments and optional research. No project writes, scripts or PC tasks. |
| Review | Preview changes and approve them before writing. |
| Workspace | Automatically save common new source files and edits to unchanged files Nexus generated in the same thread. Other changes require review. |
| Computer | Workspace plus individually approved npm builds and tests, isolated Edge sessions and supported Windows apps. |

Use Agent for direct build requests, Chat for text replies and Build to force a file plan. Choose Attach for existing files. Only saved files inside the selected folder are editable. Review the planned files, especially when working with unfamiliar code. Run build and Run tests use npm installed on this computer. Scripts run with your user permissions and can act outside the selected folder.

Browser mode requires the Browser routines skill. It uses a separate Edge profile and supports public pages, same-site links, reading and confirmed tab or expander clicks. Task can open Calculator, Notepad, Paint or File Explorer with the Windows apps skill. The Web option sends a separate public query through the project's configured research provider. Image descriptions require the server's local vision skill.

The PC runs the desktop interface, file operations, scripts and browser. The published model on the server plans and generates code. This sends prompts, recent conversation context, selected files, prior generated files and relevant page text to the project. Each plan covers up to ten files. If interrupted, use Resume build in the same session to reuse completed drafts. Closing the app clears unfinished drafts. Windows encrypts saved local chats and the project key.

## Find and manage files

Choose **Review**, **Workspace** or **Computer**. Select a folder or let Nexus ask on the first search. In Agent, try “Find all PDF files on my PC”, “Read notes.txt”, “Summarize it” or “Rename it to ideas.txt”. A follow-up using “it” requires a single file in the previous result. **Find files** also accepts part of a name, `*.pdf`, or `text:budget` to search inside UTF-8 text and source files. Choose **Explorer** to reveal a match without opening it.

Search is limited to the selected folder, 20,000 entries, 50 results and 32 MiB of text. Text search and preview support files up to 256 KiB. Previews show the first 12,000 characters. Nexus skips symbolic links, hard links, dotfiles and protected names. A rename requires approval, the same extension and a free name in the same directory on a filesystem supporting hard links. Searches and previews are saved in encrypted local history and omitted from later chat prompts. Summaries ask before sharing up to 20,000 characters with the project model. Nexus has no live screen feed.

## Updates

Install the latest version from Studio once if you have 0.1.0. Connected clients check at launch and every six hours, or choose **Check for updates**. The server requires a key for a published project with VS Code enabled. Nexus checks the release signature against its bundled public key and verifies the download size and SHA-256 before starting Windows setup with your approval. Save drafts first. Windows may show an unknown publisher because the EXE has no Authenticode signature.

## Build from source

Run `npm ci` and `npm run package` in `apps/desktop` on Windows. The package includes shared tools from `apps/vscode`. Test the packaged app from the repository root using `$env:NEXUS_PACKAGED="1"` followed by `node benchmarks/reasoning/desktop-smoke.mjs`. The test uses a temporary profile and a local fixture gateway.

For official releases, use the original Windows signing account. Its Ed25519 key is protected by Windows DPAPI at `%LOCALAPPDATA%\Nexus Release Signing\desktop-key.dpapi`. Preserve the Windows profile and key together. Do not commit or distribute the private key. An independent fork needs its own signing identity. In a separate checkout without the original public key and under a different Windows profile, run `node signing.mjs --init` in this directory before packaging. Existing clients will not trust a replacement key.

Increment the desktop version for every release. Package and test once. After the first server deployment with update support, run `node apps/desktop/publish.mjs "<absolute server runtime directory>"` from the repository root. This checks the signed package, copies it into `desktop-releases`, verifies the copy and publishes `latest.json`. Newer valid releases become available to Studio and connected clients without restarting the server. The server falls back to the bundled version if the newer manifest or installer fails validation. Commit the matching `release.json` for future deployments.
