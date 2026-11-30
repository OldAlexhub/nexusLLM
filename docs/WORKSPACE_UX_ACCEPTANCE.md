# AI Workspace interface acceptance — 30 November 2026

This change uses the existing authenticated conversation APIs. It exposes rename,
export and confirmed deletion, adds title search, and improves the composer,
message layout, focused view and mobile history. No model, environment, runtime
or deployment configuration is changed.

The new browser checks use real Edge, a disposable PostgreSQL database and the
application's actual HTTP routes. Presentation messages are synthetic seeded
text; sending exercises the actual calculator skill. They do not measure model
quality. The checks cover:

- Rename persistence, reload and title search.
- Arabic, single-character and literal punctuation search; message search;
  owner isolation, CSRF enforcement and rejection of blank names.
- Cancelled and confirmed deletion, including actual attachment/generated-file
  cascade and invalidation of the private download URL.
- A simulated HTTP failure that leaves the conversation intact and permits retry.
- Deleting the active conversation, clearing saved selection and reloading safely.
- Mobile history, rename/delete, a multiline composer and a real submitted answer.

The final six UI checks pass, including delayed conversation loading, dialog
focus restoration, Escape behavior, composed-text Enter handling, button text
contrast and Markdown export. The production build and type checking pass.

The complete regression ran 247 tests across 42 files: 245 passed and two failed.
The attachment test found that automatic panel closing hid its removal control.
Visible attachment chips now have their own Remove button; the **unchanged**
attachment test passes on the final build alongside its setup and actual-inference
prerequisites (3 selected tests; 11 intentionally filtered out). Final UI checks
were rerun after the attachment, dialog-focus, loading and contrast refinements.
The other full-run failure was an actual live-search no-results response; it is
retained as a failure, not relabeled as a successful cited answer.
One normal retry of that live-search case also returned no results. Across the
full run and final targeted reruns, 246 of the 247 distinct checks have passing
evidence; live cited research remains the sole failing check in this follow-up.
This does not erase the earlier successful Studio 2.0 measurements or establish
a clean full-suite pass today.

[Validation and source hashes](../benchmarks/results/2026-11-30-workspace-ux-validation.json),
[full regression](../benchmarks/results/2026-11-30-workspace-ux-regression.json),
[final UI](../benchmarks/results/2026-11-30-workspace-ux-browser.json),
[attachment rerun](../benchmarks/results/2026-11-30-workspace-ux-attachments.json),
[live-search retry](../benchmarks/results/2026-11-30-workspace-ux-research-retry.json).

The archived application commit `6d4b151` passes **62/62 compiled Nexus release
checks**, including a clean install/build, actual Studio assets, database
environment injection/migrations, restart, PostgreSQL backup/restore and retained
private data. This rehearsal uses the default disposable runtime directory; the
optional installed-science-runtime extension was not requested for this UI change.
[Release receipt](../benchmarks/results/2026-11-30-workspace-ux-release.json).

Previews use synthetic local acceptance conversations:
[desktop](images/workspace-desktop.png), [mobile](images/workspace-mobile.png),
[delete confirmation](images/workspace-delete.png).

Run `node scripts/test-postgres.mjs tests/integration/workspace.browser.test.ts`
after `npm run build`. `npm test` runs the complete regression including real
inference, training, OCR, voice, scientific runtimes and live research. The live
research check requires its public upstream providers to return actual results;
an honest no-results response is not a passing cited-answer result.

The application changes are local until the validated `main` commit is deployed
through Nexus. Production data was not edited or deleted by this validation.
