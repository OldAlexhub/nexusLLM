# AI Workspace

Workspace uses a centered conversation, right-aligned messages and a compact
composer. Your existing projects, models, specialists, attachments and local
voice tools remain available.

## Manage conversations

- **New conversation** starts an empty chat. The compose icon in the chat header
  does the same thing, including on mobile.
- Open **⋯** beside a conversation to **Rename**, **Export conversation**, or
  **Delete conversation**. The current conversation also has a **⋯** menu in its
  header. Long titles are shortened visually; hover to read the full title.
- Deletion asks for confirmation. It permanently removes that conversation,
  its messages, attachments and generated files. Saved memories are managed
  separately. Deleting the current chat returns to an empty composer.
- Search finds conversation titles and message text, including renamed chats.
  Results are restricted to your conversations in the current workspace.
- On mobile, use **Show conversation history** in the chat header to open your
  chats. Choose a chat to close the drawer, or close it by tapping outside or
  pressing Escape.

Conversation changes are disabled while a response or attachment upload is in
progress. A failed rename or deletion displays an error and keeps the dialog
open so you can retry or cancel.

## Write and read

Use **Enter** to send and **Shift + Enter** for a new line. The composer expands
as you write. Use the attachment icon to choose a file, and the **×** on an
attachment chip to remove it. **Attached files** also lists downloads and removal
controls. **Voice**, **Skills and file creation**, and
**Knowledge sources** remain beside the composer. These panels close when you
click elsewhere or press Escape.

**Stop** cancels generation. **Regenerate**, **Copy**, **Branch here**, citations
and generated downloads remain available on responses. Scrolling up while a
response arrives keeps your reading position; **Jump to latest message** returns
to the bottom.

Hide conversation history to gain space. On desktop, **Hide Studio navigation**
in the top bar provides a focused chat view; **Show Studio navigation** brings
the application navigation back. This preference lasts for the browser session.

The selected model, specialist and reasoning profile remain visible above the
conversation. A project playground retains the project's authorized model,
sources and tools.

## Project chat and testing

**Guided setup → Test** uses the saved project draft. The chat shares the screen
with the setup steps and save actions; the save bar does not cover the message
box. On narrower screens, the step tabs scroll horizontally to keep the selected
step visible. Messages and long suggestions scroll inside the conversation area.

Project chat starts with ordinary questions about the project and its documents.
In the Test step, expand **Evaluation questions** to try the saved test cases,
including deliberate attempts to override instructions. These questions are
test inputs, not instructions that the assistant is following. Publishing still
requires the separate Publish step.

The 30 November layout correction passed nine Edge browser tests covering
1634×686, 1280×720 and 390×844 viewports, real draft messaging, the Publish step,
and existing conversation management. TypeScript validation and the production
build passed. [Browser results](../benchmarks/results/2026-11-30-project-chat-layout.json).
These are local UI checks; SERVER-OAH needs the updated application deployment.

## Add a document collection

In **My Projects → your project → Knowledge**, select or drop all the documents
you want to add. Studio sends one file per request and shows each file's progress.
There is no selection-count or combined batch-size limit in this workflow.
The same uploader is available in **Workspace tools → Knowledge Bases**.

- **Pause after current file** pauses transfers; **Resume uploads** continues.
- **Cancel waiting files** removes pending transfers without deleting saved sources.
- **Retry failed files** retries only transfer failures. An unsupported or rejected
  file does not prevent the remaining files from being uploaded.
- Saved files are queued for indexing. Check each source's status below the queue:
  only successfully indexed sources can be retrieved. A damaged document displays
  an indexing error instead of silently becoming ready.
- Keep the current view open until transfers finish. Saved files and indexing jobs
  survive leaving Studio and server restarts; untransferred browser files do not.

The default individual-file allowance is **256 MB** (256 MiB). Platform
administrators can change it under **Upload settings**, from 1 to 1,024 MB,
without editing environment files or restarting. This does not change a reverse
proxy's own transfer allowance or guarantee that every document of that size can
be parsed. Complex PDF/Office documents retain bounded parser resources, and
storage must have room for the originals and search index.

Uploading documents adds searchable, citable knowledge to the project. Model
weight training remains a separate workflow under **Model & Training**, using
reviewed training examples. Uploading a source does not claim a training run.
