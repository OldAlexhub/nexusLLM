/** Encode only public connection details or a task explicitly requested by the user.
 * The key is entered separately in VS Code's secret prompt. */
export function openCompanion(request: { url?: string; task?: string }) {
  const payload = btoa(
    String.fromCharCode(...new TextEncoder().encode(JSON.stringify(request))),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  window.location.href =
    "vscode://old-alex-hub.nexus-local-companion/" +
    (request.task ? "task" : "connect") +
    "?" +
    payload;
}
