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
    signal: AbortSignal.any([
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
module.exports = { makeConnection, projectUrl, authorize, request };
