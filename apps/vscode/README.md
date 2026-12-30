# Nexus Companion

In Studio, select **My Projects → Skills** and enable the desktop skills you need. Save the draft, publish it, choose **Connect to VS Code** and paste a key limited to that project into the VS Code password prompt. Check the destination before entering a key. You can also use **Nexus: Connect Project** in the command palette.

Press **Ctrl+Shift+P → Nexus: Do Task**. For example, try “Open Calculator then open https://example.org and read the title”. Review the steps, choose **Run and save**, and give it a name. Later choose **Nexus: Run Saved Automation** or type “Run automation Morning check” in Do Task or Studio. Select **Review in VS Code** for requests from Studio. Opening the link passes the task text to VS Code. Keep secrets out of it.

**Windows apps** launches Calculator, Notepad, Paint or File Explorer on Windows. **Browser routines** uses an isolated Edge window for public HTTPS pages. Chain up to eight steps with “then”. Try “follow Details” for a unique link on the same site, “find Pricing”, “read the headings”, “read the title” or “read the page”. Use a trusted site with a stable layout. The extension cannot type into forms or sign in. Results appear in an unsaved VS Code document. Tasks are stored on this device by project URL and require review on each run.

Open the Nexus icon in VS Code. Connect a published project using its API base URL and a project-scoped key. Enable the desktop skills you want on the project's Skills page, then publish again. The extension checks the published settings before each operation.

**Ask Project** sends only the text you enter. **Explain Selection** and **Propose Edit** send only your selection and instructions. Check the diff before applying. No shell commands run, and edits remain unsaved.

**Teach Browser Routine** opens an isolated Edge window. On a public HTTPS page, Alt-click up to twelve pieces of text to check again. Return to VS Code and choose Finish. Review the page and selectors before saving locally. **Run Browser Routine** revisits the same URL and shows the current text. Layout changes can change what matches. Routines never submit forms or replay typed input. Results remain in VS Code unless you explicitly send a selection. Use **Delete Browser Routine** to remove a saved routine.

Each connection uses the published specialist API. Personal Studio history and personal memory remain separate. Use a trusted project, avoid selecting credentials, and disconnect when finished. Do not install on shared machines with a shared user account.
