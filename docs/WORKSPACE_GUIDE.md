# AI Workspace

Workspace uses a centered conversation, right-aligned messages and a compact
composer. Your existing projects, models, specialists, attachments and local
voice tools remain available.

## Organize projects and chats

1. Choose **New project** in the sidebar. In Studio you can add instructions
   for future replies. Open a project to see its chats, then type a message or
   use **New chat in** followed by the project name.
2. Drag a chat onto a project or choose **⋯ → Move to project**. Pick an existing
   project, **New project…** to create one during the move, or **No project**
   to move the thread out. The chat keeps its messages, attachments and pin.
3. Choose **⋯ → Pin chat** for a thread. In Studio use the pin beside a project
   name. On Windows choose **⋯ → Pin project**. Pinned items appear first in
   their respective lists. Repeat the action to unpin.
4. Choose **All chats** to return to the full history. In Studio, hover over
   the left navigation icons or use Tab to reveal their labels.

In Studio, moving to a managed project changes the specialist for future
replies. Moving out releases that project's specialist. The existing messages
stay in the thread, so check their contents before using a different specialist.
Manage project memory and knowledge separately.

In the Windows app, these projects organize encrypted local history on this PC.
They do not sync with Studio. Moving a chat leaves the connected server project,
working folder and access level unchanged. Removing a local project keeps its
chats in **All chats**. Disconnecting the server account clears local history.

## Manage conversations in Studio

- **New chat** at the top of the sidebar starts a general chat. The compose
  icon in the chat header starts a thread in the current project when one is open.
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

New built-in projects use Helpful or General replies. Their purpose guides the
answer without automatically turning it into a list of permitted topics.
Company-specific facts should come from the connected documents; general
explanations should be distinguished from documented policy.

If an existing project keeps refusing ordinary questions, open **Instructions**
or **Guided setup → Boundaries**, then select **Use helpful settings**. This
saves the draft immediately, selects Helpful mode and removes the topic
allow-list and semantic scope gate. Try the question again in the same chat.
Explicit prohibited topics/actions and tool permissions remain configured.
**Optional topic restrictions** contains the advanced controls. Published API
clients keep their existing version until you publish the changed draft.
In Studio, earlier application-generated scope refusals stay visible in the chat but are
excluded from the model's answer history, so they do not become examples for it
to repeat after you change the settings.

**Guided setup → Test** uses the saved project draft. The chat shares the screen
with the setup steps and save actions; the save bar does not cover the message
box. On narrower screens, the step tabs scroll horizontally to keep the selected
step visible. Messages and long suggestions scroll inside the conversation area.

Project chat starts with ordinary questions about the project and its documents.
In the Test step, expand **Evaluation questions** to try the saved test cases,
including deliberate attempts to override instructions. These questions are
test inputs, not instructions that the assistant is following. Publishing still
requires the separate Publish step.

## Delete a project

Use **Delete project** on its card in **My Projects**, or in the open project's
header. Review the confirmation before deleting. The project, its project-only
memories and coding workspace are removed. Conversations and uploaded knowledge
sources remain available; the linked assistant is archived and its published API
is disabled. Source collections remain accessible through the Knowledge tool.
Deletion is restricted to the project owner with the relevant management and,
for a published assistant, publication permissions.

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

## Asking about uploaded documents

Nexus saves searchable passages and page text in PostgreSQL when the upload is indexed. Asking a question retrieves the relevant saved text. Naming a document uses its saved passages without reopening the PDF or running OCR. The model still reads the selected evidence when it answers. Replacing a document indexes the new version. Existing indexed uploads receive a one-time background update after the database upgrade. Keep their original files available for that job.

A message like “I have a question about Division 6” starts the conversation. Ask for the specific term, amount or condition you need. Include the schedule name and year if more than one applies. A follow-up can use the previous question’s division or schedule. Nexus checks project boundaries before sharing private evidence.

Use **•••** beside **Copy** and **Branch here** to export an assistant reply. Files generated as part of a task remain visible with the answer.
