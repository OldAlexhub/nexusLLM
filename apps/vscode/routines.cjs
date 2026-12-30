// Only public page text. No browser profiles, keyboard recording, script imports
// from saved routines, form replay or model-generated actions.
function pageUrl(raw) {
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.port ||
    !url.hostname.includes(".") ||
    /(?:\.(?:localhost|local|lan|internal|home|corp)|\.)$/i.test(
      url.hostname,
    ) ||
    require("node:net").isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error(
      "Use a public HTTPS page without credentials, query parameters or fragments.",
    );
  return url.href;
}
async function openPage(browser, raw) {
  const url = pageUrl(raw);
  const context = await browser.newContext({
    acceptDownloads: false,
    serviceWorkers: "block",
    permissions: [],
  });
  const page = await context.newPage();
  await context.route("**/*", (route) => {
    const req = route.request();
    if (
      !["GET", "HEAD"].includes(req.method()) ||
      (req.isNavigationRequest() && req.url() !== url) ||
      !req.url().startsWith("https://")
    )
      return route.abort();
    return route.continue();
  });
  await context.routeWebSocket(/.*/, (socket) => socket.close());
  context.on("page", (other) => {
    if (other !== page) void other.close().catch(() => {});
  });
  const response = await page.goto(url, {
    waitUntil: "domcontentloaded",
    timeout: 25000,
  });
  if (!response?.ok()) throw Error("The page did not load successfully.");
  if (page.url() !== url)
    throw Error("The page redirected. Use its final address.");
  return page;
}
async function teach(page) {
  await page.evaluate(() => {
    const selected = [];
    // Retain structural paths, never field values, cookies, IDs or page text.
    window.__nexusReadingSteps = selected;
    window.addEventListener(
      "click",
      (event) => {
        if (!event.altKey || !event.isTrusted) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const el = event.target;
        if (
          !(el instanceof HTMLElement) ||
          el.isContentEditable ||
          el.closest("form,input,textarea,select,button,[role=textbox]") ||
          !el.innerText.trim() ||
          el.innerText.length > 1500 ||
          selected.length >= 12
        )
          return;
        const path = [];
        for (
          let node = el;
          node && node !== document.body;
          node = node.parentElement
        ) {
          if (!node.parentElement) return;
          path.unshift(
            node.localName +
              ":nth-child(" +
              (1 + Array.from(node.parentElement.children).indexOf(node)) +
              ")",
          );
        }
        const selector = "body > " + path.join(" > ");
        if (!path.length || selected.includes(selector)) return;
        selected.push(selector);
        el.style.outline = "3px solid #00a385";
      },
      true,
    );
  });
}
function validate(steps) {
  if (
    !Array.isArray(steps) ||
    !steps.length ||
    steps.length > 12 ||
    steps.some(
      (x) =>
        typeof x !== "string" ||
        x.length > 1200 ||
        !/^body( > [a-z][a-z0-9-]*:nth-child\([1-9]\d{0,4}\))+$/.test(x),
    )
  )
    throw Error("Select 1–12 text elements with Alt-click, then finish.");
  return steps;
}
async function read(page, routine) {
  if (page.url() !== pageUrl(routine.url)) throw Error("Unexpected page.");
  const steps = validate(routine.steps);
  const results = [];
  for (const step of steps) {
    const target = page.locator("css=" + step);
    await target.waitFor({ state: "visible", timeout: 5000 });
    await target.scrollIntoViewIfNeeded({ timeout: 5000 });
    const text = await target.evaluate((el) =>
      el instanceof HTMLElement &&
      !el.isContentEditable &&
      !el.closest("form,input,textarea,select,button,[role=textbox]")
        ? el.innerText.trim()
        : "",
    );
    if (!text || text.length > 1500 || page.url() !== routine.url)
      throw Error("Page changed. Teach this routine again.");
    results.push(text);
  }
  return results;
}
module.exports = { pageUrl, openPage, teach, validate, read };
