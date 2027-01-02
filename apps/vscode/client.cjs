const { randomUUID } = require("node:crypto");
function projectUrl(raw) {
  const url = new URL(raw.trim());
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/agents\/[a-z0-9-]+\/v1\/?$/.test(url.pathname)
  )
    throw Error(
      "Use a project API base URL ending in /agents/project-name/v1. HTTPS is required outside localhost.",
    );
  return url.href.replace(/\/$/, "");
}
function makeConnection(raw, key) {
  return {
    url: projectUrl(raw),
    key: key.trim(),
    user: "vscode-" + randomUUID(),
  };
}
async function request(connection, path, body, signal) {
  const response = await fetch(projectUrl(connection.url) + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + connection.key,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    // Streaming callers supply a resettable idle deadline for slow local models.
    signal:
      body?.stream && signal
        ? signal
        : AbortSignal.any([
            AbortSignal.timeout(body ? 300000 : 10000),
            ...(signal ? [signal] : []),
          ]),
  });
  if (response.ok && body?.stream) return response;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = Error(
      data?.error?.message ||
        "Nexus request failed (HTTP " + response.status + ").",
    );
    error.status = response.status;
    throw error;
  }
  return data;
}
async function authorize(connection, skill, signal) {
  const info = await request(connection, "/info", undefined, signal);
  if (!info.version || !Array.isArray(info.capabilities?.desktopSkills))
    throw Error("Publish the project on an updated Nexus server.");
  if (skill && !info.capabilities.desktopSkills.includes(skill))
    throw Error(
      "Enable " + skill + " in project skills and publish the project.",
    );
  return info;
}
// One-time Studio pairing is separate from project API credentials.
async function assignmentControl(connection, command, confirm, signal) {
  const match =
    /^\/assignment (status|pause|resume|cancel)\s+([\w-]+)\.([0-9a-f]{64})$/.exec(
      command,
    );
  if (!match)
    throw Error(
      "Enter /assignment status followed by the private code from Link client.",
    );
  await authorize(connection, "vscode", signal);
  const origin = new URL(projectUrl(connection.url)).origin;
  const [, op, id, token] = match;
  if (
    !(await confirm(
      "Request assignment " + op + "?",
      origin + " · " + id,
      "Continue",
    ))
  )
    throw Error("Request declined.");
  const res = await fetch(
    origin + "/api/assignment-client/" + id + "/control",
    {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ op }),
    },
  );
  if (!res.ok)
    throw Error(
      "Review the current assignment and client link in Task Center.",
    );
  const state = await res.json();
  return (
    "Assignment " +
    state.status +
    " · " +
    state.verified +
    "/" +
    state.total +
    " verified."
  );
}
async function pairInventory(
  connection,
  command,
  client,
  root,
  confirm,
  signal,
) {
  const match = /^\/pair\s+([\w-]+)\.([0-9a-f]{64})$/.exec(command);
  if (!match || !root)
    throw Error(
      "Select a project folder and enter /pair followed by the Task Center pairing code.",
    );
  await authorize(connection, "vscode", signal);
  const origin = new URL(projectUrl(connection.url)).origin;
  const dir = await require("node:fs/promises").opendir(root);
  const entries = [];
  for await (const f of dir) {
    if (
      f.isSymbolicLink() ||
      f.name.startsWith(".") ||
      /secret|password|credential|token|\.pem$|\.key$/i.test(f.name)
    )
      continue;
    if (entries.length >= 200)
      throw Error("Choose a smaller folder (up to 200 top-level entries).");
    entries.push(f.name);
  }
  if (
    !(await confirm(
      "Share folder inventory?",
      origin +
        " · " +
        match[1] +
        "\nOnly the following top-level names will be shared. No contents.\n" +
        entries.join("\n"),
      "Share inventory",
    ))
  )
    throw Error("Inventory not shared.");
  const res = await fetch(origin + "/api/assignment-client/" + match[1], {
    method: "POST",
    redirect: "error",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + match[2],
    },
    body: JSON.stringify({ client, entries }),
  });
  if (!res.ok || !(await res.json()).accepted)
    throw Error("Open the waiting assignment in Task Center and pair again.");
  return (
    "Shared " +
    entries.length +
    " entry names. Open Task Center to review the assignment."
  );
}
module.exports = {
  makeConnection,
  projectUrl,
  authorize,
  request,
  pairInventory,
  assignmentControl,
};
