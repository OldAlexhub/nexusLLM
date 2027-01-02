import { useEffect, useState } from "react";
import { api, bytes } from "./api";
import { useResource, Notice } from "./ui";
import "./downloads.css";

type Release = {
  name: string;
  version: string;
  bytes: number;
  sha256: string;
  available: boolean;
  canPublish: boolean;
};
export function DesktopDownload({ compact = false }: { compact?: boolean }) {
  return (
    <>
      <ClientDownload compact={compact} editor={false} />
      {!compact && <ClientDownload compact={false} editor />}
    </>
  );
}
function ClientDownload({
  compact,
  editor,
}: {
  compact: boolean;
  editor: boolean;
}) {
  const { data, error, refresh } = useResource<Release>(
    editor ? "/vscode" : "/desktop",
  );
  const endpoint = editor ? "/vscode/vsix" : "/desktop/windows";
  const [publishing, setPublishing] = useState(false);
  const [issue, setIssue] = useState("");
  useEffect(() => {
    if (publishing) return;
    const check = () => {
      if (!document.hidden) void refresh();
    };
    const timer = window.setInterval(check, 30000);
    window.addEventListener("focus", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [data?.available, publishing, refresh]);
  async function upload(file: File) {
    setIssue("");
    if (file.size !== data?.bytes) {
      setIssue("Select the installer built for version " + data?.version + ".");
      return;
    }
    setPublishing(true);
    try {
      const body = new FormData();
      body.append("installer", file);
      await api(endpoint, "POST", body, AbortSignal.timeout(300000));
      await refresh();
    } catch (e) {
      setIssue(
        (e as Error).name === "TimeoutError"
          ? "Upload timed out. Check your connection and try again."
          : (e as Error).message,
      );
      await refresh();
    } finally {
      setPublishing(false);
    }
  }
  if (error) return <Notice error>{error}</Notice>;
  if (!data)
    return (
      <Notice>Checking the {editor ? "VS Code" : "Windows"} release…</Notice>
    );
  if (editor)
    return (
      <section className="desktop-release compact">
        <div>
          <small>VS CODE · V{data.version}</small>
          <h2>Nexus Companion</h2>
          <p>
            Use Install from VSIX in VS Code for the first installation. From
            0.5.2, connected clients check every 15 minutes in trusted
            workspaces. Reload when convenient to activate an update.
          </p>
          <details>
            <summary>VSIX SHA-256</summary>
            <code className="release-hash">{data.sha256}</code>
          </details>
        </div>
        <div className="release-action">
          {data.available ? (
            <a
              className="download-vsix"
              href={"/api/studio" + endpoint}
              download={data.name}
            >
              ↓ Download for VS Code
            </a>
          ) : data.canPublish ? (
            <label>
              Publish VSIX
              <input
                type="file"
                accept=".vsix"
                disabled={publishing}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (file) void upload(file);
                }}
              />
            </label>
          ) : (
            <b>Extension pending</b>
          )}
          <span>{bytes(data.bytes)} · VSIX</span>
          {issue && <Notice error>{issue}</Notice>}
        </div>
      </section>
    );
  const Heading = compact ? "h2" : "h1";
  return (
    <>
      <section className={"desktop-release" + (compact ? " compact" : "")}>
        <svg aria-hidden="true" viewBox="0 0 48 48">
          <path
            d="M12 36V12L36 36V12M12 12H20M36 36H28"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div>
          <small>WINDOWS · 64-BIT · V{data.version}</small>
          <Heading>Nexus AI Workspace</Heading>
          <p>
            Build in local folders, review changes and run tests on your PC.
            Your model stays on your Nexus server.
            {!compact &&
              " From 0.1.4, connected clients check every 15 minutes and install verified updates when you close the app."}
          </p>
        </div>
        <div className="release-action">
          {data.available ? (
            <a
              className="download-exe"
              href="/api/studio/desktop/windows"
              download={data.name}
            >
              ↓ Download for Windows
            </a>
          ) : (
            <b role="status">
              {publishing
                ? "Uploading and verifying…"
                : data.canPublish
                  ? "Upload required"
                  : "Installer not published"}
            </b>
          )}
          <span>{bytes(data.bytes)} · EXE · Unsigned</span>
          {compact && (
            <a href="#Downloads">
              {!data.available && data.canPublish
                ? "Publish installer →"
                : "Setup and release details →"}
            </a>
          )}
        </div>
      </section>
      {!compact && (
        <>
          {!data.available && (
            <section className="panel">
              <h2>
                {data.canPublish
                  ? "Publish the Windows installer"
                  : "How to make this download available"}
              </h2>
              {data.canPublish ? (
                <>
                  <p>
                    Choose <b>{data.name}</b> from your PC to start the upload.
                    Studio verifies the file before sharing it with signed-in
                    users.
                  </p>
                  <label>
                    Publish Windows installer
                    <input
                      type="file"
                      disabled={publishing}
                      accept=".exe"
                      onChange={(e) => {
                        const f = e.currentTarget.files?.[0];
                        e.currentTarget.value = "";
                        if (f) void upload(f);
                      }}
                    />
                  </label>
                  {issue && <Notice error>{issue}</Notice>}
                </>
              ) : (
                <p>
                  The platform owner needs to upload <b>{data.name}</b> once
                  from Downloads in private Studio. This page updates
                  automatically after the upload.
                </p>
              )}
              {!publishing && (
                <button type="button" onClick={() => void refresh()}>
                  Check again
                </button>
              )}
            </section>
          )}
          <div className="grid two">
            <section className="panel">
              <h2>Connect your PC</h2>
              <ol className="release-steps">
                <li>
                  In <a href="#My%20Projects">My Projects</a>, enable the VS
                  Code skill, save and publish your project.
                </li>
                <li>
                  Install Nexus AI Workspace. Enter the published API URL and
                  the key for that project.
                </li>
                <li>
                  Choose a local folder. Keep Review on to approve changes, or
                  select Workspace to save new code automatically.
                </li>
              </ol>
            </section>
            <section className="panel">
              <h2>What runs where</h2>
              <p>
                Chat and code generation use your project server. Requests can
                include attachments, earlier messages and files generated in
                this thread.
              </p>
              <p>
                File writes, Edge and npm run on your PC. Computer access asks
                before launching supported apps or running scripts.
              </p>
              <details>
                <summary>Installer SHA-256</summary>
                <code className="release-hash">{data.sha256}</code>
              </details>
            </section>
          </div>
        </>
      )}
    </>
  );
}
