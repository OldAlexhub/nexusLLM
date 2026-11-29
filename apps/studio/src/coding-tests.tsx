import { useState } from "react";
import { api } from "./api";
import { Action, Notice, useResource } from "./ui";

export function CodingTests({
  id,
  revision,
  files,
}: {
  id: string;
  revision?: number;
  files: { path: string }[];
}) {
  const [entry, setEntry] = useState("");
  const history = useResource<{ revision: number; runs: any[] }>(
    `/coding/${id}/tests`,
    2000,
  );
  const active = history.data?.runs.some((r) =>
    ["queued", "running"].includes(r.status),
  );
  return (
    <section className="panel">
      <h2>Isolated tests</h2>
      {!!history.data?.runs.some(
        (r) => !["queued", "running"].includes(r.status),
      ) && (
        <Action
          run={async () => {
            if (
              !window.confirm(
                "Delete completed test history for this snapshot? Saved source and active tests are preserved.",
              )
            )
              return;
            await api(`/coding/${id}/tests`, "DELETE");
            await history.refresh();
          }}
        >
          Clear completed test history
        </Action>
      )}
      <p>
        Run synchronous JavaScript or TypeScript tests against the saved
        snapshot. Relative source imports and <code>nexus:test</code> are
        available. Each test must assert a result. Limits: 100 source files, 1
        MiB of source, 32 MiB interpreter memory and two seconds of execution.
      </p>
      <p>
        Node services, network, files on the server, installed packages and
        asynchronous tests are unavailable. These tests check your examples; a
        passing run does not establish that a change is correct for every input.
      </p>
      <details>
        <summary>Test example</summary>
        <pre>{`import { test, assert } from 'nexus:test';
import { add } from './math.js';
test('adds two numbers', () => assert.equal(add(2, 3), 5));`}</pre>
      </details>
      {history.error && <Notice error>{history.error}</Notice>}
      <label>
        Test entry
        <select
          aria-label="Test entry"
          value={entry}
          onChange={(e) => setEntry(e.target.value)}
        >
          <option value="">Choose a test file</option>
          {files
            .filter((f) => /\.(?:[cm]?js|ts)$/.test(f.path))
            .map((f) => (
              <option key={f.path} value={f.path}>
                {f.path}
              </option>
            ))}
        </select>
      </label>
      <Action
        disabled={
          !entry || !revision || active || !files.some((f) => f.path === entry)
        }
        run={async () => {
          await api(`/coding/${id}/tests`, "POST", {
            revision,
            entries: [entry],
          });
          await history.refresh();
        }}
      >
        Run isolated tests
      </Action>
      {history.data?.runs.map((run) => {
        const result = run.result;
        const stale =
          run.payload.revision !== (history.data?.revision ?? revision);
        return (
          <div key={run.id} className="card">
            <h3>
              Revision {run.payload.revision}:{" "}
              {result
                ? result.passed
                  ? "Tests passed"
                  : "Tests failed"
                : run.status}
              {stale ? " (older source)" : ""}
            </h3>
            <small>{run.payload.entries.join(", ")}</small>
            {run.error && <Notice error>{run.error}</Notice>}
            {result && (
              <>
                <p>
                  {result.tests.length} tests, {result.assertions} assertions.{" "}
                  {result.elapsedMs} ms.
                </p>
                {result.error && <Notice error>{result.error}</Notice>}
                <ul>
                  {result.tests.map((test: any, i: number) => (
                    <li key={i}>
                      {test.passed ? "Pass" : "Fail"}: {test.name}
                      {test.error ? ` — ${test.error}` : ""}
                    </li>
                  ))}
                </ul>
                {!!result.logs.length && (
                  <details>
                    <summary>Test output</summary>
                    <pre>{result.logs.join("\n")}</pre>
                  </details>
                )}
              </>
            )}
            {["queued", "running"].includes(run.status) && (
              <Action
                run={async () => {
                  await api(`/jobs/${run.id}/cancel`, "POST");
                  await history.refresh();
                }}
              >
                Cancel test run
              </Action>
            )}
          </div>
        );
      })}
    </section>
  );
}
