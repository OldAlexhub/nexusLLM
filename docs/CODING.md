# Coding Workspace

Studio's Coding Workspace stores a private source snapshot for each project. Upload a ZIP **of the repository contents**, select a file, search source, inspect JavaScript/TypeScript symbols and imports, edit the source, and review a patch before applying it. Folder names in the ZIP are preserved; remove a GitHub download's enclosing folder before creating a ZIP if you want patches relative to the repository root.

Applying a patch updates the private database snapshot. Download the Git patch, run `git apply --check nexus-changes.patch` in the matching local checkout, then `git apply nexus-changes.patch`. Connected GitHub repositories can also publish a reviewed commit from Studio, as described below. Isolated tests execute supported source inside WebAssembly. Nexus does not install repository dependencies, run Git hooks or change host source files.

## Working in a conversation

Open a snapshot and type in **Nexus / Code**. Press Enter to send or Shift+Enter for a new line. Select a saved file to focus the request, or leave file selection automatic. **Find related source** previews the files, selection reasons and omissions before sending.

- **Ask** explains the saved source. Try “Where does the app decide which model to use?”
- **Plan** proposes steps without writing files. **Implement plan** starts an editable Agent request in the same conversation.
- **Agent** proposes a patch. Pick a test under **Verify proposed patch** to run it against the proposal and protect the test file from edits. Use **Review diff** before applying changes.

The selector shows conversations from your latest 60 requests for this snapshot. Follow-ups use up to three successful turns in the same thread. **New chat** starts a separate thread. Review the revision number when returning to an older answer.

## Looking up public information

**Web auto** recognizes requests such as “Use the latest React hooks documentation.” Automatic coding searches use public terms from the current request. Keep explicit search queries free of confidential details. Code files, prior messages and test logs are excluded from automatic search queries. Use **Web off** to work locally.

In **Skills & Integrations**, configure and enable SearXNG and select **Allow web research for current-information questions**. Check that Routing allows automatic research. The [VS Code companion](../apps/vscode/README.md) also needs a published project with web research and external research enabled. The search provider receives the query and may contact third-party search engines.

## Remote GitHub repositories

Choose a project, expand **Import from GitHub**, and enter the owner, repository and existing branch (default `main`). Public repositories need no credential. Private repositories need a repository-scoped GitHub token with Contents read permission. Import resolves the branch to an immutable commit, checks the recursive Git tree and verifies every imported file against its Git blob hash. Archives with checkout-attribute conversions, such as CRLF PowerShell files, are repaired from verified immutable blobs (at most ten such files per import).

The archive limit is 10 MiB, the Git tree limit is 5,000 entries, and the snapshot retains at most 1,000 files / 20 MiB of text. Individual remote files above 200,000 bytes, symlinks, submodules, generated folders and common secret files are excluded; Studio reports the skipped count. Excluded remote files remain protected from publication. ZIP uploads retain their existing strict oversized-file rejection. Importing a replacement checks the reviewed snapshot revision and detaches the previous remote connection atomically.

After applying local source patches, use **Review remote changes** to see the combined diff against the imported commit. Enter a commit message, check the publication approval box, and select **Publish reviewed commit**. Publication needs Contents write permission and respects GitHub branch protection. It changes the selected existing branch; it does not create branches, force-push, or bypass reviews configured in GitHub. The [GitHub commit API](https://docs.github.com/en/graphql/reference/commits#createcommitonbranch) atomically checks the expected branch head. A changed remote branch or stale local review stops publication. The [file-change input](https://docs.github.com/en/graphql/reference/git#filechanges) carries complete base64-encoded file bytes without newline normalization.

One publication supports up to ten changed regular non-executable text files and 1 MiB of source. Existing executable files, symlinks, submodules, excluded paths and case-only collisions require patch export. New text files and deletions are supported. Local source, review metadata and GitHub baseline updates are serialized with snapshot changes. A lost remote response is reported as unconfirmed: check GitHub history before retrying. If the remote moved, export local patches and import its latest state into a separate project to reconcile changes; automatic conflict merging is not implemented.

Tokens are encrypted with the application's secret key, never returned in listings, and private to their owner/workspace. Use **Repository access** to replace or remove the saved token. Deleting/replacing a snapshot removes its stored connection. Network calls are bounded and restricted to GitHub's API/archive hosts, with verified TLS, public DNS address pinning and repository/commit-specific archive redirects. Each owner can run one remote operation at a time, up to ten operations/minute.

Validation includes owner isolation, encrypted credentials, hostile paths/redirects, archive/blob integrity, revision and remote-head races, uncertain responses, CSRF, a complete browser review/publish flow with a controlled GitHub response, and application of the proposed publication to real local Git. A [real read-only GitHub import](../benchmarks/results/2026-11-29-remote-git-import.json) imported 237 verified files from this repository and excluded 25 entries. Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/coding/remote-git-smoke.mjs`.

[Live authenticated publication passed](../benchmarks/results/2026-11-29T17-01-16-509Z-github-publication-acceptance.json): Nexus imported 251 files, proposed and approved one new validation receipt, published it to this repository's existing `main` using the atomic expected-head API, and verified the resulting remote blob bytes and updated application baseline. The run took 7.117 seconds. [Published commit](https://github.com/OldAlexhub/nexusLLM/commit/3cb31ec7c5d4c91e7f8e1fb3ebc2da3d7492ccb9). An earlier acceptance-script diff-format assertion stopped before publication; its failed report is retained. The opt-in reproduction is `node scripts/test-postgres.mjs --script --import tsx benchmarks/coding/github-publication.mjs --publish-main-receipt`; it requires this repository's clean, pushed `main` and existing authorized Git credentials and **creates one new receipt commit**. SERVER-OAH execution remains unverified. Other Git hosts and SSH remotes are not implemented.

## Analysis and review

The fixed TypeScript parser extracts declarations, import/export/require references and syntax diagnostics for JS/TS variants. Relative dependencies resolve against included files using common extensions and index files; package aliases and project-specific resolution rules are not evaluated. JSON syntax is also checked. Other included text languages can be searched and edited without syntax validation. A syntactically valid patch can still contain type errors, functional defects or insecure code. Supported JavaScript/TypeScript tests can execute in the isolated runner below.

**Find related source** scans the snapshot for paths, symbols and source terms related to the instruction, then considers imports, dependents and affected test files. Studio shows why each file was selected and reports omitted files and unresolved relative imports. Selection keeps complete files within the chosen model's estimated context budget, at most three files / 12,000 characters. It checks available model memory without loading a worker. Changing the instruction, source revision, selected file or model invalidates the review. This is bounded lexical and dependency analysis, not whole-program type checking or proof that all relevant code was found.

Each proposal records the source revision, original SHA-256 hashes and complete revised contents. Approval rechecks ownership, revision, hashes and syntax in a transaction. An import or another approved patch makes old proposals stale. Conflicting proposals cannot overwrite newer source. Rejected patches and applied patches remain exportable until their owner deletes the record. Deleting a patch record does not undo applied source changes.

AI requests read saved source, not unsaved editor drafts. The browser defaults to the selected file and can use the reviewed related-source selection; the API accepts up to three files totaling 12,000 characters. Requests pin the chosen installed model and source revision. They run through the local inference worker with at most two generation attempts, at most 2,048 requested output tokens per attempt, and a three-minute deadline including queue time. Malformed JSON or syntax errors trigger one correction attempt. Attempts are reserved durably across job recovery. Context truncation is rejected. A final proposal with syntax errors can be inspected and exported but cannot be applied. Checkpoint recovery returns an already-saved proposal without repeating inference.

## Isolated tests and verified correction

Select a saved **Test entry** and choose **Run isolated tests**. Results retain the source revision, a SHA-256 fingerprint of the executable snapshot and entry list, assertion counts, failures and bounded output. Editing source makes earlier results historical. Test jobs are private to the owner/workspace; cancelling a run terminates its worker. Deleting the source snapshot removes its test jobs.

Tests use a deliberately small synchronous API:

```ts
import { test, assert } from 'nexus:test';
import { add } from './math.js';
test('adds numbers', () => assert.equal(add(2, 3), 5));
```

`assert` supports `ok`, strict `equal`/`strictEqual`, recursive enumerable-key `deepEqual`/`deepStrictEqual` for ordinary JSON-like data, `throws` with an optional regular expression, and `fail`. Cyclic/deep comparisons remain subject to interpreter bounds. Small `node:test` and `node:assert/strict` aliases expose only these functions, not complete Node APIs. Every test must execute an assertion; caught failed assertions still fail the report. Empty suites and async work fail explicitly.

The fixed TypeScript compiler transpiles source without reading repository configuration or loading plugins. Only `.ts`, `.js`, `.mjs`, `.cjs` and `.json` files are supplied to QuickJS 0.32.0 WebAssembly. Relative imports resolve within that immutable snapshot, including `.js` references to `.ts` files. No host callback or module loader is installed. The guest has no Node process, environment, filesystem, network, installed packages or native APIs. This is an interpreter sandbox, not a Docker/OS sandbox for arbitrary project commands. Python, npm scripts, DOM/framework runners, native dependencies and async tests remain unsupported.

Limits are 100 supported files / 1 MiB source, ten entries, 100 named tests, 10,000 assertions, 4,000 output characters, 32 MiB QuickJS heap, 256 KiB interpreter stack and two seconds of guest execution. The trusted worker also has a 192 MiB V8 old-generation limit and a 30-second deadline, with a 384 MiB engine reservation and the existing system reserve. These individual limits are not a hard total-process RSS guarantee. One interpreter runs per application process; each owner can retain 500 runs and start at most six per minute. A queued job expires after five minutes.

For an AI patch, select **Verify proposed patch**. The selected test entry is excluded from editable files. Nexus executes the candidate snapshot before saving the proposal. A failure supplies bounded test feedback to the one remaining correction attempt; a second failure stops the task. A passing proposal still requires review and explicit application. Tests are user-supplied evidence and can be incomplete or misleading; passing them does not prove security or general correctness. Other implementation files, including helpers used by tests, remain reviewable changes.

Validation includes real interpreter execution, time/memory exhaustion, cancellation, import isolation, private PostgreSQL history, revision checks, and a real local-model browser flow from a failing function through candidate verification and approved retest. The reproducible six-task benchmark is `benchmarks/coding/verified-debugging.mjs`; a completed raw report is required before claiming a task score.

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
| `POST /api/studio/projects/:id/repository/github` | Import `{owner,name,branch,token?,expectedRevision,confirm:true}` |
| `GET /api/studio/coding/:id/remote` | Read connection metadata without credentials |
| `PUT /api/studio/coding/:id/remote/credential` | Replace/remove `{token:string|null}` |
| `POST /api/studio/coding/:id/remote/preview` | Review cumulative changes against the imported GitHub commit |
| `POST /api/studio/coding/:id/remote/publish` | Publish `{revision,reviewHash,message,confirm:true}` with an atomic expected-head check |
| `GET /api/studio/coding/:id` | File metadata, symbols, dependencies, diagnostics |
| `GET /api/studio/coding/:id/file?path=...` | Read source |
| `GET /api/studio/coding/:id/search?q=...` | Literal source search, up to 50 matching lines |
| `POST /api/studio/coding/:id/context` | Review related files for `{instruction,paths?,modelId?}` within the model context budget |
| `GET, POST /api/studio/coding/:id/changes` | List summaries or propose `{revision,instruction,edits:[{path,beforeSha,content}]}` |
| `GET, DELETE /api/studio/coding/:id/changes/:changeId` | Read/delete a saved proposal |
| `POST /api/studio/coding/:id/changes/:changeId/decision` | Review with `{apply:true}` or `{apply:false}` |
| `GET /api/studio/coding/:id/changes/:changeId/diff` | Download a Git patch |
| `POST /api/studio/coding/:id/ask` | Queue `{instruction,paths,modelId?,revision?,testEntries?}`; poll owner-private Studio jobs |
| `GET, POST, DELETE /api/studio/coding/:id/tests` | List private results, queue `{revision,entries}`, or clear completed history while preserving source/active jobs |
| `DELETE /api/studio/coding/:id` | Delete source, patches and associated tasks |

The real CPU coding study passed 6/6 small trials with Qwen3 4B Instruct 2507, including separate held-out tests and a two-file fix; 0.5B passed 0/6. Earlier resource failures led to idle inference-worker reclamation before test reservations, while active and queued requests remain protected. See [all runs and limits](BENCHMARKS.md#larger-model-coding-and-memory-admission-29-november-2026).

General autonomous debugging, arbitrary project test environments, other Git providers and broad larger-model coding quality remain incomplete. These features are standard application engineering using TypeScript, QuickJS, PostgreSQL, GitHub APIs and llama.cpp; they are not original inference optimizations.
