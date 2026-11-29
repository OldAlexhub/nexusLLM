import { useEffect, useState } from "react";
import { api } from "./api";
import { Action, Notice, useResource } from "./ui";

export function GitHubImport({
  projectId,
  revision,
  imported,
}: {
  projectId: string;
  revision: number;
  imported: (id: string, files: number, skipped: number) => Promise<void>;
}) {
  const [owner, setOwner] = useState("");
  const [name, setName] = useState("");
  const [branch, setBranch] = useState("main");
  const [token, setToken] = useState("");
  return (
    <details>
      <summary>Import from GitHub</summary>
      <p>
        Select a project above. Import a branch into your private workspace,
        then review and publish changes here. Public repositories need no token;
        private repositories require Contents read access.
      </p>
      <div className="coding-controls">
        <label>
          Repository owner
          <input
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
            placeholder="organization or username"
          />
        </label>
        <label>
          Repository name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Branch
          <input value={branch} onChange={(e) => setBranch(e.target.value)} />
        </label>
        <label>
          GitHub token (optional)
          <input
            type="password"
            autoComplete="new-password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
        <Action
          disabled={
            !projectId || !owner.trim() || !name.trim() || !branch.trim()
          }
          run={async () => {
            if (
              revision &&
              !window.confirm(
                "Replace this project's source with the selected GitHub branch? Export any unpublished patches first.",
              )
            )
              return;
            try {
              const result = await api(
                `/projects/${projectId}/repository/github`,
                "POST",
                {
                  owner: owner.trim(),
                  name: name.trim(),
                  branch: branch.trim(),
                  ...(token ? { token } : {}),
                  expectedRevision: revision,
                  confirm: true,
                },
              );
              await imported(result.id, result.files, result.skipped);
            } finally {
              setToken("");
            }
          }}
        >
          Import GitHub branch
        </Action>
      </div>
      <p>
        Tokens are encrypted and can be removed after import. Import limits are
        10 MB per archive and 1,000 source files. Files above 200 KB, symlinks,
        generated files and common secret files are excluded and left unchanged
        on GitHub. No repository scripts are executed.
      </p>
    </details>
  );
}

type Remote = {
  owner: string;
  name: string;
  branch: string;
  base_commit: string;
  authenticated: boolean;
};
type Review = {
  revision: number;
  reviewHash: string;
  diff: string;
  files: number;
  baseCommit: string;
  owner: string;
  name: string;
  branch: string;
  authenticated: boolean;
};
export function GitHubRemote({
  id,
  revision,
}: {
  id: string;
  revision: number | undefined;
}) {
  const base = `/coding/${id}/remote`;
  const remote = useResource<Remote | null>(base);
  const [review, setReview] = useState<Review | null>(null);
  const [approved, setApproved] = useState(false);
  const [message, setMessage] = useState("");
  const [token, setToken] = useState("");
  const [published, setPublished] = useState<{
    commit: string;
    url: string;
  } | null>(null);
  useEffect(() => {
    setReview(null);
    setApproved(false);
  }, [id, revision]);
  if (remote.error) return <Notice error>{remote.error}</Notice>;
  if (!remote.data) return null;
  const r = remote.data;
  return (
    <section className="panel">
      <h2>Connected GitHub branch</h2>
      <p>
        {r.owner}/{r.name} · {r.branch} · imported commit{" "}
        <code>{r.base_commit.slice(0, 12)}</code>
      </p>
      <details>
        <summary>Repository access</summary>
        <p>
          {r.authenticated
            ? "An encrypted repository token is saved."
            : "No token is saved. Add a token with Contents write access to publish."}{" "}
          Branch protection remains enforced by GitHub.
        </p>
        <label>
          New GitHub token
          <input
            type="password"
            autoComplete="new-password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
        <Action
          disabled={!token}
          run={async () => {
            try {
              await api(`${base}/credential`, "PUT", { token });
              setReview(null);
              setApproved(false);
              await remote.refresh();
            } finally {
              setToken("");
            }
          }}
        >
          Save repository token
        </Action>
        {r.authenticated && (
          <Action
            run={async () => {
              await api(`${base}/credential`, "PUT", { token: null });
              setReview(null);
              setApproved(false);
              await remote.refresh();
            }}
          >
            Remove saved token
          </Action>
        )}
      </details>
      <Action
        run={async () => {
          setReview(null);
          setApproved(false);
          setPublished(null);
          setReview(await api(`${base}/preview`, "POST", {}));
        }}
      >
        Review remote changes
      </Action>
      {review && (
        <>
          <p>
            {review.files
              ? `${review.files} changed ${review.files === 1 ? "file" : "files"} will be committed to ${review.owner}/${review.name}, branch ${review.branch}.`
              : "The saved snapshot has no unpublished changes."}
          </p>
          {!!review.files && (
            <>
              <pre className="code-block" tabIndex={0}>
                {review.diff}
              </pre>
              <label>
                Commit message
                <input
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={200}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={approved}
                  onChange={(e) => setApproved(e.target.checked)}
                />
                I reviewed these changes and approve publishing to{" "}
                {review.branch}.
              </label>
              <Action
                disabled={
                  !approved ||
                  !message.trim() ||
                  !r.authenticated ||
                  review.revision !== revision
                }
                run={async () => {
                  const result = await api(`${base}/publish`, "POST", {
                    revision: review.revision,
                    reviewHash: review.reviewHash,
                    message: message.trim(),
                    confirm: true,
                  });
                  setPublished(result);
                  setReview(null);
                  setApproved(false);
                  setMessage("");
                  await remote.refresh();
                }}
              >
                Publish reviewed commit
              </Action>
            </>
          )}
        </>
      )}
      {published && (
        <Notice>
          Published{" "}
          <a href={published.url} target="_blank" rel="noreferrer">
            commit {published.commit.slice(0, 12)}
          </a>
          .
        </Notice>
      )}
    </section>
  );
}
