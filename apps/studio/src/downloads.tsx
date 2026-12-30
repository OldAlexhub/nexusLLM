import { useState } from "react";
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
  const { data, error, refresh } = useResource<Release>("/desktop");
  const [publishing, setPublishing] = useState(false);
  const [issue, setIssue] = useState("");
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
      await api("/desktop/windows", "POST", body);
      await refresh();
    } catch (e) {
      setIssue((e as Error).message);
    } finally {
      setPublishing(false);
    }
  }
  if (error) return <Notice error>{error}</Notice>;
  if (!data) return <Notice>Checking the Windows release…</Notice>;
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
            <b>Installer pending</b>
          )}
          <span>{bytes(data.bytes)} · EXE · Unsigned</span>
          {compact && <a href="#Downloads">Setup and release details →</a>}
        </div>
      </section>
      {!compact && (
        <>
          {!data.available && (
            <section className="panel">
              <h2>Installer not on this server yet</h2>
              {data.canPublish ? (
                <>
                  <p>
                    Select <b>{data.name}</b> from your PC. Studio checks it
                    against the approved release before making it available to
                    signed-in users.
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
                  {publishing && <p role="status">Uploading and verifying…</p>}
                  {issue && <Notice error>{issue}</Notice>}
                </>
              ) : (
                <p>
                  The platform owner can publish this release from the private
                  Studio network.
                </p>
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
