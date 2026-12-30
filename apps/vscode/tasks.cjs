const routines = require("./routines.cjs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { projectUrl } = require("./client.cjs");

const apps = new Map([
  ["calculator", ["Calculator", "System32", "calc.exe"]],
  ["notepad", ["Notepad", "System32", "notepad.exe"]],
  ["file explorer", ["File Explorer", "explorer.exe"]],
  ["paint", ["Paint", "System32", "mspaint.exe"]],
]);
function literal(s) {
  const text = s.trim().replace(/^["“](.+)["”]$/, "$1");
  if (
    !text ||
    text.length > 100 ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text)
  )
    throw Error("Use a short, plain text label.");
  return text;
}
function parseTask(raw) {
  if (
    typeof raw !== "string" ||
    raw.length > 1500 ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(raw)
  )
    throw Error("Enter a short task on one line.");
  const task = raw
    .trim()
    .replace(
      /^(?:(?:hey )?nexus[, ]+)?(?:(?:can|could|would) you )?(?:please )?/i,
      "",
    )
    .replace(/^(?:on my pc[,:]? |do task[,:]? )/i, "")
    .replace(/[.]$/, "");
  const saved = task.match(
    /^(?:run|start|replay) (?:my )?(?:saved )?(?:automation|routine) (.+)$/i,
  );
  if (saved) return { saved: literal(saved[1]) };
  const steps = [];
  let hasPage = false;
  for (const part of task.split(
    /,?\s+(?:(?:and )?then|and)\s+(?=open |start |launch |visit |go to |follow |click |read |find |look for )/i,
  )) {
    if (steps.length >= 8) throw Error("Keep each automation to eight steps.");
    const open = part.match(/^(?:open|launch|start|visit|go to) (.+)$/i);
    if (open) {
      const name = open[1].toLowerCase();
      if (apps.has(name)) steps.push({ type: "app", value: apps.get(name)[0] });
      else if (/^https:\/\/[^\s]+$/i.test(open[1])) {
        const url = routines.pageUrl(open[1]);
        if (hasPage) throw Error("Use one starting page per automation.");
        hasPage = true;
        steps.push({ type: "visit", value: url });
      } else
        throw Error(
          "Choose Notepad, Calculator, Paint, File Explorer or a public https:// page.",
        );
      continue;
    }
    if (
      hasPage &&
      /^read (?:the |this )?(?:page|text|headings|title)$/i.test(part)
    ) {
      steps.push({ type: "read", value: part.split(" ").pop().toLowerCase() });
      continue;
    }
    const target = part.match(
      /^(follow|click|find|look for) (?:the link )?(.+)$/i,
    );
    if (hasPage && target) {
      steps.push({
        type: /^(follow|click)$/i.test(target[1]) ? "follow" : "find",
        value: literal(target[2]),
      });
      continue;
    }
    throw Error(
      "Try “Open Notepad then open https://example.org and read the page”. Only named links and text on a single site are supported.",
    );
  }
  return {
    steps,
    skills: [
      ...(steps.some((s) => s.type === "app") ? ["desktop_apps"] : []),
      ...(hasPage ? ["browser_read"] : []),
    ],
  };
}
function decodeLink(uri) {
  if (
    uri.authority !== "old-alex-hub.nexus-local-companion" ||
    !["/task", "/connect"].includes(uri.path) ||
    uri.fragment ||
    !/^[A-Za-z0-9_-]{1,4096}$/.test(uri.query)
  )
    throw Error("Invalid Nexus request.");
  const request = JSON.parse(
    Buffer.from(uri.query, "base64url").toString("utf8"),
  );
  const url = request.url ? projectUrl(request.url) : undefined;
  if (uri.path === "/connect") {
    if (!url) throw Error("Missing project URL.");
    return { id: "connect", url };
  }
  if (typeof request.task !== "string") throw Error("Missing task.");
  parseTask(request.task);
  return { id: "task", task: request.task, url };
}
async function launch(name) {
  const app = apps.get(name.toLowerCase());
  if (
    !app ||
    process.platform !== "win32" ||
    !path.isAbsolute(process.env.SystemRoot || "")
  )
    throw Error("This app requires Windows.");
  const [, ...parts] = app;
  await new Promise((resolve, reject) => {
    // Only fixed, interactive Windows applications. No shell or arguments.
    const child = spawn(path.join(process.env.SystemRoot, ...parts), [], {
      shell: false,
      stdio: "ignore",
      detached: true,
    });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}
async function perform(steps, { visit, start = launch, progress }) {
  let page;
  const results = [];
  for (const { type, value } of steps) {
    progress?.(type + " " + value);
    if (type === "app") {
      await start(value);
      results.push("Launched " + value);
    } else if (type === "visit") {
      page = await visit(value);
      results.push("Opened " + page.url());
    } else if (type === "follow" && page) {
      const link = page.getByRole("link", { name: value, exact: true });
      await link.first().waitFor({ state: "visible", timeout: 5000 });
      if ((await link.count()) !== 1)
        throw Error("Choose a unique visible link.");
      const href = await link.evaluate((el) =>
        el instanceof HTMLAnchorElement && !el.hasAttribute("download")
          ? el.href
          : "",
      );
      const url = routines.pageUrl(href);
      if (new URL(url).origin !== new URL(page.url()).origin)
        throw Error(
          "That link goes to another site. Start a separate task for it.",
        );
      const next = await visit(url);
      await page.close();
      page = next;
      results.push("Followed " + value + " to " + page.url());
    } else if (type === "find" && page) {
      const el = page.getByText(value, { exact: false }).first();
      await el.waitFor({ state: "visible", timeout: 5000 });
      await el.scrollIntoViewIfNeeded({ timeout: 5000 });
      results.push((await el.innerText({ timeout: 5000 })).slice(0, 1500));
    } else if (type === "read" && page) {
      const text =
        value === "title"
          ? await page.title()
          : value === "headings"
            ? (await page.getByRole("heading").allInnerTexts()).join("\n")
            : await page.locator("body").innerText({ timeout: 5000 });
      results.push(text.trim().slice(0, 8000) || "No readable text.");
    } else throw Error("Unsupported task step.");
  }
  return results;
}
module.exports = { parseTask, perform, decodeLink, literal };
