# Nexus AI Workspace for Windows

Run the x64 installer from `apps/desktop/dist/Nexus-AI-Workspace-Setup.exe`. This local build is unsigned. Connect with the HTTPS server URL or the published project API URL and a project-scoped key. Enable the VS Code skill in Studio and publish the project first. Server URLs list only published specialists visible to the supplied key.

Choose a folder, then select access for this session. Selecting another folder resets access to Review.

| Access | Local actions |
| --- | --- |
| Read only | Chat, explicit attachments and optional research. No project writes, scripts or PC tasks. |
| Review | Preview changes and approve them before writing. |
| Workspace | Automatically save common new source files and edits to unchanged files Nexus generated in the same thread. Other changes require review. |
| Computer | Workspace plus individually approved npm builds and tests, isolated Edge sessions and supported Windows apps. |

Use Agent for direct build requests, Chat for text replies and Build to force a file plan. Choose Attach for existing files. Only saved files inside the selected folder are editable. Review the planned files, especially when working with unfamiliar code. Run build and Run tests use npm installed on this computer. Scripts run with your user permissions and can act outside the selected folder.

Browser mode requires the Browser routines skill. It uses a separate Edge profile and supports public pages, same-site links, reading and confirmed tab or expander clicks. Task can open Calculator, Notepad, Paint or File Explorer with the Windows apps skill. The Web option sends a separate public query through the project's configured research provider. Image descriptions require the server's local vision skill.

The PC runs the desktop interface, file operations, scripts and browser. The published model on the server plans and generates code. This sends prompts, recent conversation context, selected files, prior generated files and relevant page text to the project. Each plan covers up to ten files. If interrupted, use Resume build in the same session to reuse completed drafts. Closing the app clears unfinished drafts. Windows encrypts saved local chats and the project key.

## Build from source

Run `npm ci` and `npm run package` in `apps/desktop` on Windows. The package includes shared tools from `apps/vscode`. Test the packaged app from the repository root using `$env:NEXUS_PACKAGED="1"` followed by `node benchmarks/reasoning/desktop-smoke.mjs`. The test uses a temporary profile and a local fixture gateway.
