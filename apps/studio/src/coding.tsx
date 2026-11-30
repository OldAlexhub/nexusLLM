import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Action, Notice, useResource } from "./ui";
import { GitHubImport, GitHubRemote } from "./coding-remote";
import { CodingTests } from "./coding-tests";

type Diagnostic = { line: number; column: number; message: string };
type Source = {
  path: string;
  content: string;
  sha256: string;
  language: string;
  diagnostics: Diagnostic[];
  symbols: { name: string; line: number }[];
  dependencies?: {
    specifier: string;
    path: string | null;
    external: boolean;
  }[];
};
type Repository = {
  id: string;
  name: string;
  project_id: string;
  revision: number;
  files: number;
};
type Patch = {
  id: string;
  instruction: string;
  status: string;
  base_revision: number;
  diff: string;
  edits: { path: string; content: string | null; analyzed: Source | null }[];
};
type Draft = { content: string; beforeSha: string; revision: number };
type ContextSelection = {
  revision: number;
  modelId: string;
  scannedFiles: number;
  sourceCharacters: number;
  maxSourceCharacters: number;
  selected: { path: string; reasons: string[]; test: boolean }[];
  omitted: { path: string; reason: string }[];
  affectedDependents: { path: string; test: boolean }[];
  unresolvedImports: { path: string; specifier: string }[];
  instruction: string;
  anchor: string;
  modelChoice: string;
};

export function CodingWorkspace({
  initialProjectId = "",
}: { initialProjectId?: string } = {}) {
  const projects = useResource<{ id: string; name: string }[]>("/projects");
  const repositories = useResource<Repository[]>("/coding");
  const [projectId, setProjectId] = useState(initialProjectId);
  const [repositoryId, setRepositoryId] = useState("");
  const [upload, setUpload] = useState<File | null>(null);
  const [imported, setImported] = useState("");
  const [projectName, setProjectName] = useState("");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Coding Workspace</h1>
          <p>
            Explore source, review changes, and publish to GitHub or export a
            Git patch.
          </p>
        </div>
      </div>
      <section className="panel coding-import">
        <h2>Source snapshots</h2>
        <p>
          Import a ZIP of your repository contents. Folder names are preserved.
          Your snapshot is private to you; applying a patch updates this copy.
          Uploads are limited to 10 MB, 1,000 source files and 20 MB of expanded
          text.
        </p>
        {projects.error && <Notice error>{projects.error}</Notice>}
        {repositories.error && <Notice error>{repositories.error}</Notice>}
        <div className="coding-controls">
          <label>
            Project
            <select
              aria-label="Project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">Choose a project</option>
              {projects.data
                ?.filter((p) => !initialProjectId || p.id === initialProjectId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Repository ZIP
            <input
              type="file"
              accept=".zip,application/zip"
              onChange={(e) => setUpload(e.target.files?.[0] ?? null)}
            />
          </label>
          <Action
            disabled={!projectId || !upload}
            run={async () => {
              if (!upload || !projectId) return;
              if (
                repositories.data?.some((r) => r.project_id === projectId) &&
                !window.confirm(
                  "Replace this project's source snapshot? Existing patches will retain their original revision and cannot be applied to the replacement.",
                )
              )
                return;
              const body = new FormData();
              body.append("file", upload);
              const result = await api(
                `/projects/${projectId}/repository`,
                "POST",
                body,
              );
              setImported(
                `Imported ${result.files} source files; skipped ${result.skipped} excluded entries.`,
              );
              setRepositoryId("");
              await repositories.refresh();
              setRepositoryId(result.id);
            }}
          >
            Import source
          </Action>
        </div>
        <GitHubImport
          projectId={projectId}
          revision={
            repositories.data?.find((r) => r.project_id === projectId)
              ?.revision ?? 0
          }
          imported={async (id, files, skipped) => {
            setRepositoryId("");
            await repositories.refresh();
            setRepositoryId(id);
            setImported(
              `Imported ${files} source files from the selected GitHub commit; skipped ${skipped} excluded entries. Review its files below.`,
            );
          }}
        />
        <details>
          <summary>Create a project here</summary>
          <div className="coding-controls">
            <label>
              New project name
              <input
                value={projectName}
                maxLength={120}
                onChange={(e) => setProjectName(e.target.value)}
              />
            </label>
            <Action
              disabled={!projectName.trim()}
              run={async () => {
                const project = await api("/projects", "POST", {
                  name: projectName,
                });
                await projects.refresh();
                setProjectId(project.id);
                setProjectName("");
              }}
            >
              Create coding project
            </Action>
          </div>
        </details>
        {imported && <Notice>{imported}</Notice>}
        <label>
          Open snapshot
          <select
            aria-label="Open snapshot"
            value={repositoryId}
            onChange={(e) => setRepositoryId(e.target.value)}
          >
            <option value="">Choose a snapshot</option>
            {repositories.data
              ?.filter(
                (r) => !initialProjectId || r.project_id === initialProjectId,
              )
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {projects.data?.find((p) => p.id === r.project_id)?.name ??
                    r.name}{" "}
                  / {r.files} files
                </option>
              ))}
          </select>
        </label>
      </section>
      {repositoryId && (
        <RepositoryEditor
          key={repositoryId}
          id={repositoryId}
          removed={async () => {
            setRepositoryId("");
            await repositories.refresh();
          }}
        />
      )}
    </>
  );
}

function RepositoryEditor({
  id,
  removed,
}: {
  id: string;
  removed: () => Promise<void>;
}) {
  const base = `/coding/${id}`;
  const snapshot = useResource<{ repository: Repository; files: Source[] }>(
    base,
  );
  const changes = useResource<
    { id: string; instruction: string; status: string; files: number }[]
  >(`${base}/changes`);
  const jobs = useResource<any[]>("/jobs", 2000);
  const models = useResource<any>("/models");
  const [path, setPath] = useState("");
  const source = useResource<Source>(
    path ? `${base}/file?path=${encodeURIComponent(path)}` : null,
  );
  const [selectedPatch, setSelectedPatch] = useState("");
  const patch = useResource<Patch>(
    selectedPatch ? `${base}/changes/${selectedPatch}` : null,
  );
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<
    { path: string; line: number; text: string }[] | null
  >(null);
  const [instruction, setInstruction] = useState("");
  const [modelId, setModelId] = useState("");
  const [testEntry, setTestEntry] = useState("");
  const [contextSelection, setContextSelection] =
    useState<ContextSelection | null>(null);
  const [jobId, setJobId] = useState("");
  const completed = useRef("");
  const job = jobs.data?.find((j) => j.id === jobId);
  useEffect(() => {
    if (
      !job ||
      !["succeeded", "failed", "cancelled"].includes(job.status) ||
      completed.current === job.id
    )
      return;
    completed.current = job.id;
    void changes.refresh();
    if (job.result?.changeId) setSelectedPatch(job.result.changeId);
  }, [job, changes.refresh]);
  const file = source.data?.path === path ? source.data : null;
  const meta = snapshot.data?.files.find((f) => f.path === path);
  const draft = drafts[path];
  const revision = snapshot.data?.repository.revision;
  const currentContext =
    contextSelection &&
    contextSelection.revision === revision &&
    contextSelection.instruction === instruction &&
    contextSelection.anchor === path &&
    contextSelection.modelChoice === modelId
      ? contextSelection
      : null;
  const stale =
    !!draft &&
    (draft.beforeSha !== file?.sha256 || draft.revision !== revision);
  const diagnostics =
    patch.data?.edits.flatMap((e) =>
      (e.analyzed?.diagnostics ?? []).map((d) => ({ ...d, path: e.path })),
    ) ?? [];
  const working = job && ["queued", "running"].includes(job.status);
  async function refreshSource() {
    await Promise.all([
      snapshot.refresh(),
      source.refresh(),
      changes.refresh(),
      patch.refresh(),
    ]);
  }
  return (
    <>
      {[snapshot.error, source.error, changes.error, patch.error, jobs.error]
        .filter(Boolean)
        .map((error, i) => (
          <Notice key={i} error>
            {error}
          </Notice>
        ))}
      <GitHubRemote id={id} revision={revision} />
      <CodingTests
        key={id}
        id={id}
        revision={revision}
        files={snapshot.data?.files ?? []}
      />
      <div className="coding-layout">
        <section className="panel coding-files">
          <h2>
            Files <small>revision {revision}</small>
          </h2>
          <label>
            Search source
            <input
              value={query}
              maxLength={200}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <Action
            disabled={!query.trim()}
            run={async () =>
              setHits(
                await api(`${base}/search?q=${encodeURIComponent(query)}`),
              )
            }
          >
            Search repository
          </Action>
          {hits && (
            <>
              <h3>{hits.length} matches (up to 50)</h3>
              {hits.map((hit, i) => (
                <button
                  className="code-hit"
                  key={i}
                  onClick={() => setPath(hit.path)}
                >
                  <b>
                    {hit.path}:{hit.line}
                  </b>
                  <small>{hit.text}</small>
                </button>
              ))}
            </>
          )}
          <div className="code-tree">
            {snapshot.data?.files.map((f) => (
              <button
                className={`code-file ${path === f.path ? "selected" : ""}`}
                key={f.path}
                onClick={() => setPath(f.path)}
              >
                {f.path}
                {drafts[f.path] ? " *" : ""}
                {f.diagnostics.length ? " (syntax errors)" : ""}
              </button>
            ))}
          </div>
          <Action
            run={async () => {
              if (
                window.confirm(
                  "Delete this source snapshot, its saved patches and coding tasks?",
                )
              ) {
                await api(base, "DELETE");
                await removed();
              }
            }}
          >
            Delete snapshot
          </Action>
        </section>
        <section className="panel coding-source">
          <h2>{path || "Choose a source file"}</h2>
          {file && (
            <>
              <p>
                {[
                  "ts",
                  "tsx",
                  "mts",
                  "cts",
                  "js",
                  "jsx",
                  "mjs",
                  "cjs",
                  "json",
                ].includes(file.language)
                  ? "Source analysis checks syntax. Run isolated tests separately; full project type checking is unavailable."
                  : "This language is searchable and editable; syntax and tests are not checked."}
              </p>
              {!!file.diagnostics.length && (
                <Notice error>
                  {file.diagnostics.map((d, i) => (
                    <div key={i}>
                      Line {d.line}:{d.column}: {d.message}
                    </div>
                  ))}
                </Notice>
              )}
              <label>
                Source editor
                <textarea
                  aria-label="Source editor"
                  className="code-editor"
                  spellCheck={false}
                  value={draft?.content ?? file.content}
                  onChange={(e) =>
                    setDrafts((previous) => ({
                      ...previous,
                      [path]: {
                        content: e.target.value,
                        beforeSha: previous[path]?.beforeSha ?? file.sha256,
                        revision: previous[path]?.revision ?? revision!,
                      },
                    }))
                  }
                />
              </label>
              {stale && (
                <Notice error>
                  This draft belongs to an older revision. Copy it if needed,
                  then reload the current source before creating a patch.
                </Notice>
              )}
              <div className="coding-controls">
                <Action
                  disabled={!draft || stale}
                  run={async () => {
                    if (!draft) return;
                    const result = await api(`${base}/changes`, "POST", {
                      revision: draft.revision,
                      instruction: `Edit ${path}`,
                      edits: [
                        {
                          path,
                          beforeSha: draft.beforeSha,
                          content: draft.content,
                        },
                      ],
                    });
                    setSelectedPatch(result.id);
                    await changes.refresh();
                  }}
                >
                  Review edited file
                </Action>
                <Action
                  run={async () => {
                    if (
                      draft &&
                      !window.confirm(
                        "Discard this unsaved draft and reload the source?",
                      )
                    )
                      return;
                    setDrafts((previous) => {
                      const next = { ...previous };
                      delete next[path];
                      return next;
                    });
                    await refreshSource();
                  }}
                >
                  Reload source
                </Action>
              </div>
              <details>
                <summary>Symbols and imports</summary>
                {meta?.symbols.map((s, i) => (
                  <div key={i}>
                    {s.name} / line {s.line}
                  </div>
                ))}
                {meta?.dependencies?.map((d, i) => (
                  <div key={i}>
                    {d.path ? (
                      <button
                        className="text-button"
                        onClick={() => setPath(d.path!)}
                      >
                        {d.specifier} → {d.path}
                      </button>
                    ) : (
                      `${d.specifier} (${d.external ? "external" : "unresolved"})`
                    )}
                  </div>
                ))}
              </details>
              <h3>Ask for a patch</h3>
              <p>
                The model reads saved source. Find related files to include
                dependencies and affected tests, then review the selection.
                Manual edits must be applied first. AI proposals require your
                approval.
              </p>
              <label>
                Coding model
                <select
                  aria-label="Coding model"
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                >
                  <option value="">Default local model</option>
                  {models.data?.installed
                    ?.filter((m: any) => m.enabled && m.kind === "chat")
                    .map((m: any) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Requested code change
                <textarea
                  aria-label="Requested code change"
                  value={instruction}
                  maxLength={3000}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="Describe the bug, expected behavior, and constraints."
                />
              </label>
              <Action
                disabled={instruction.trim().length < 4 || !!working}
                run={async () => {
                  const selection = await api(`${base}/context`, "POST", {
                    instruction,
                    paths: [path],
                    modelId: modelId || null,
                  });
                  setContextSelection({
                    ...selection,
                    instruction,
                    anchor: path,
                    modelChoice: modelId,
                  });
                }}
              >
                Find related source
              </Action>
              {currentContext && (
                <Notice>
                  <p>
                    Scanned {currentContext.scannedFiles} files; selected{" "}
                    {currentContext.selected.length} complete files (
                    {currentContext.sourceCharacters}/
                    {currentContext.maxSourceCharacters} estimated source
                    characters).
                  </p>
                  <ul>
                    {currentContext.selected.map((file) => (
                      <li key={file.path}>
                        <code>{file.path}</code>
                        {file.test ? " (test)" : ""} — {file.reasons.join("; ")}
                      </li>
                    ))}
                  </ul>
                  {!!currentContext.affectedDependents.length && (
                    <p>
                      Other affected dependents:{" "}
                      {currentContext.affectedDependents
                        .map((file) => file.path)
                        .join(", ")}
                    </p>
                  )}
                  {!!currentContext.omitted.length && (
                    <details>
                      <summary>Files outside this request</summary>
                      {currentContext.omitted.map((file) => (
                        <p key={file.path}>
                          {file.path}: {file.reason}
                        </p>
                      ))}
                    </details>
                  )}
                  {!!currentContext.unresolvedImports.length && (
                    <p>Some imports could not be resolved from the snapshot.</p>
                  )}
                </Notice>
              )}
              <Action
                disabled={!!working || !!draft || instruction.trim().length < 4}
                run={async () => {
                  const next = await api(`${base}/ask`, "POST", {
                    instruction,
                    paths: (
                      currentContext?.selected.map((file) => file.path) ?? [
                        path,
                      ]
                    ).filter((p) => p !== testEntry),
                    modelId: currentContext?.modelId ?? (modelId || null),
                    revision,
                    testEntries: testEntry ? [testEntry] : [],
                  });
                  setJobId(next.id);
                  await jobs.refresh();
                }}
              >
                Propose AI patch
              </Action>
              <label>
                Verify proposed patch
                <select
                  aria-label="Verify proposed patch"
                  value={testEntry}
                  onChange={(e) => setTestEntry(e.target.value)}
                >
                  <option value="">Syntax checks only</option>
                  {snapshot.data?.files
                    .filter(
                      (f) =>
                        f.path !== path && /\.(?:[cm]?js|ts)$/.test(f.path),
                    )
                    .map((f) => (
                      <option key={f.path} value={f.path}>
                        {f.path}
                      </option>
                    ))}
                </select>
              </label>
              {testEntry && (
                <small>
                  The chosen test file stays unchanged. A failing draft gets one
                  correction attempt before the task stops. Review the final
                  patch before applying it.
                </small>
              )}
              {job && (
                <Notice>
                  {job.title}: {job.status}
                  {job.result?.verification && (
                    <p>
                      Candidate verification:{" "}
                      {job.result.verification.tests.length} isolated tests
                      passed on the proposed source. Saved source changes only
                      after approval.
                    </p>
                  )}
                  {job.status === "failed" && job.progress?.verification && (
                    <details>
                      <summary>Failed verification</summary>
                      {job.progress.verification.error && (
                        <p>{job.progress.verification.error}</p>
                      )}
                      <ul>
                        {job.progress.verification.tests.map(
                          (test: any, i: number) => (
                            <li key={i}>
                              {test.name}: {test.error ?? "passed"}
                            </li>
                          ),
                        )}
                      </ul>
                    </details>
                  )}
                  {job.status === "failed" && job.progress?.draftPreview && (
                    <details>
                      <summary>Last unapproved draft</summary>
                      <pre>{job.progress.draftPreview}</pre>
                    </details>
                  )}
                  {job.error
                    ? ` — ${typeof job.error === "string" ? job.error : JSON.stringify(job.error)}`
                    : ""}
                  {working && (
                    <Action
                      run={async () => {
                        await api(`/jobs/${job.id}/cancel`, "POST");
                        await jobs.refresh();
                      }}
                    >
                      Cancel coding task
                    </Action>
                  )}
                </Notice>
              )}
            </>
          )}
        </section>
      </div>
      <section className="panel coding-review">
        <h2>Patch review</h2>
        <label>
          Saved patches
          <select
            aria-label="Saved patches"
            value={selectedPatch}
            onChange={(e) => setSelectedPatch(e.target.value)}
          >
            <option value="">Choose a patch</option>
            {changes.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.status}: {p.instruction} ({p.files} files)
              </option>
            ))}
          </select>
        </label>
        {patch.data && patch.data.id === selectedPatch && (
          <>
            <p>
              {patch.data.instruction} / {patch.data.status} / source revision{" "}
              {patch.data.base_revision}
            </p>
            <pre className="code-diff" tabIndex={0}>
              {patch.data.diff}
            </pre>
            {!!diagnostics.length && (
              <Notice error>
                {diagnostics.map((d, i) => (
                  <div key={i}>
                    {d.path}:{d.line}:{d.column} {d.message}
                  </div>
                ))}
              </Notice>
            )}
            {patch.data.status === "pending" &&
              patch.data.base_revision !== revision && (
                <Notice error>
                  This patch is stale. Create a new patch against the current
                  source.
                </Notice>
              )}
            <div className="coding-controls">
              {patch.data.status === "pending" && (
                <>
                  <Action
                    className="primary"
                    disabled={
                      !!diagnostics.length ||
                      patch.data.base_revision !== revision
                    }
                    run={async () => {
                      const applied = patch.data!;
                      await api(
                        `${base}/changes/${selectedPatch}/decision`,
                        "POST",
                        { apply: true },
                      );
                      setDrafts((previous) => {
                        const next = { ...previous };
                        for (const edit of applied.edits)
                          if (next[edit.path]?.content === edit.content)
                            delete next[edit.path];
                        return next;
                      });
                      await refreshSource();
                    }}
                  >
                    Apply to snapshot
                  </Action>
                  <Action
                    run={async () => {
                      await api(
                        `${base}/changes/${selectedPatch}/decision`,
                        "POST",
                        { apply: false },
                      );
                      await Promise.all([changes.refresh(), patch.refresh()]);
                    }}
                  >
                    Reject patch
                  </Action>
                </>
              )}
              <a
                className="button secondary"
                href={`/api/studio${base}/changes/${selectedPatch}/diff`}
                download
              >
                Download Git patch
              </a>
              <Action
                run={async () => {
                  if (
                    !window.confirm(
                      "Delete this saved patch record? Applied source changes will remain.",
                    )
                  )
                    return;
                  await api(`${base}/changes/${selectedPatch}`, "DELETE");
                  setSelectedPatch("");
                  await changes.refresh();
                }}
              >
                Delete patch record
              </Action>
            </div>
            <p>
              To apply the downloaded patch in your local repository, run{" "}
              <code>git apply --check nexus-changes.patch</code>, then{" "}
              <code>git apply nexus-changes.patch</code>. Review and run your
              project's tests before committing.
            </p>
          </>
        )}
      </section>
    </>
  );
}
