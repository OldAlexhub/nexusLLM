# Coding Workspace

Studio's Coding Workspace stores a private source snapshot for each project. Upload a ZIP **of the repository contents**, select a file, search source, inspect JavaScript/TypeScript symbols and imports, edit the source, and review a patch before applying it. Folder names in the ZIP are preserved; remove a GitHub download's enclosing folder before creating a ZIP if you want patches relative to the repository root.

Applying a patch updates the private database snapshot. Download the Git patch, run `git apply --check nexus-changes.patch` in the matching local checkout, then `git apply nexus-changes.patch`. Review the result and run the project's tests before committing. Nexus does not execute repository scripts, install its dependencies, run Git hooks, commit, push, or change host source files.

## Analysis and review

The fixed TypeScript parser extracts declarations, import/export/require references and syntax diagnostics for JS/TS variants. Relative dependencies resolve against included files using common extensions and index files; package aliases and project-specific resolution rules are not evaluated. JSON syntax is also checked. Other included text languages can be searched and edited without syntax validation. A syntactically valid patch can still contain type errors, functional defects or insecure code. **No project test runner is implemented.**

Each proposal records the source revision, original SHA-256 hashes and complete revised contents. Approval rechecks ownership, revision, hashes and syntax in a transaction. An import or another approved patch makes old proposals stale. Conflicting proposals cannot overwrite newer source. Rejected patches and applied patches remain exportable until their owner deletes the record. Deleting a patch record does not undo applied source changes.

AI requests read saved source, not unsaved editor drafts. The browser selects one file; the API accepts up to three files totaling 12,000 characters. Requests pin the chosen installed model and source revision. They run through the local inference worker with at most two generation attempts, at most 2,048 requested output tokens per attempt, and a three-minute deadline including queue time. Malformed JSON or syntax errors trigger one correction attempt. Attempts are reserved durably across job recovery. Context truncation is rejected. A final proposal with syntax errors can be inspected and exported but cannot be applied. Checkpoint recovery returns an already-saved proposal without repeating inference.

## Ownership and limits

- Snapshots, files, patches and source-bearing job payloads are private to their creator and workspace, including against other platform administrators. Every operation checks the active user's authorization.
- One snapshot per project; at most 20 per user/workspace. ZIP upload: 10 MiB; expanded included text: 20 MiB; at most 1,000 included files and 5,000 archive entries; 200,000 UTF-8 bytes per file. Total source per user/workspace is the lesser of 100 MiB and the configured workspace storage allowance.
- Paths must be relative, compatible with Windows filenames, and free of traversal or case collisions. Generated folders, `.git`, `node_modules`, `.env*` and common private-key extensions are excluded. This filename filter is not a content secret scanner: review what you upload.
- Parsing runs in a worker thread with a 256 MiB V8 old-generation limit and a 30-second timeout; only one parser runs at a time per server process. These are parser resource guards, not an OS sandbox for executing uploaded code.
- Manual API proposals can change/add/delete up to ten source files, with at most 1 MiB of revised text. The browser edits existing files. Saved history is limited to 100 patches per snapshot and 50 MiB per user/workspace. Patch exports preserve UTF-8, CRLF, BOMs, empty files and missing final newlines, but not executable modes or binary files.
- One queued/running AI coding task per user; one worker globally; up to 500 retained coding tasks per user/workspace. Deleting a completed AI patch also removes its job payload. Deleting a source snapshot or project cancels and removes associated coding tasks and source records. Project conversations are preserved.

## Studio API

All routes use the authenticated Studio session. Mutations require `X-Nexus-LLM: studio`.

| Route | Purpose |
|---|---|
| `GET /api/studio/coding` | List your snapshots |
| `POST /api/studio/projects/:id/repository` | Import/replace a multipart ZIP |
| `GET /api/studio/coding/:id` | File metadata, symbols, dependencies, diagnostics |
| `GET /api/studio/coding/:id/file?path=...` | Read source |
| `GET /api/studio/coding/:id/search?q=...` | Literal source search, up to 50 matching lines |
| `GET, POST /api/studio/coding/:id/changes` | List summaries or propose `{revision,instruction,edits:[{path,beforeSha,content}]}` |
| `GET, DELETE /api/studio/coding/:id/changes/:changeId` | Read/delete a saved proposal |
| `POST /api/studio/coding/:id/changes/:changeId/decision` | Review with `{apply:true}` or `{apply:false}` |
| `GET /api/studio/coding/:id/changes/:changeId/diff` | Download a Git patch |
| `POST /api/studio/coding/:id/ask` | Queue `{instruction,paths,modelId?}`; poll owner-private Studio jobs |
| `DELETE /api/studio/coding/:id` | Delete source, patches and associated tasks |

Full autonomous debugging, sandboxed project test execution, remote Git hosting integration and larger-model coding quality remain incomplete. This feature is standard application engineering using TypeScript, PostgreSQL and llama.cpp; it is not an original inference optimization.
