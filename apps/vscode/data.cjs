const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { parse } = require("csv-parse");
const limit = 64 * 1024 * 1024;
const isTable = (name) => /\.(?:csv|tsv)$/i.test(name || "");
function namedFile(prompt) {
  const quoted = prompt.match(/["“]([^"”\r\n]+\.(?:csv|tsv))["”]/i);
  const absolute = prompt.match(
    /(?:^|\s)((?:[a-z]:[\\/]|\/)[^<>"\r\n]*?\.(?:csv|tsv)\b)/i,
  );
  if (quoted || absolute) return quoted?.[1] || absolute[1];
  for (const line of prompt.split(/\r?\n/)) {
    const m = line.trim().match(/^(.+?\.(?:csv|tsv))\s*$/i);
    if (
      m &&
      !/\b(?:analy[sz]e|give|please|rank|top|read|list|show|open)\b/i.test(m[1])
    )
      return m[1];
  }
}
function request(
  { mode, prompt, query },
  { attachments = [], activeFile, prior } = {},
) {
  if (query || !["Agent", "Build", "Chat", "Files"].includes(mode)) return;
  const source = namedFile(prompt);
  const table =
    attachments.length === 1 && isTable(attachments[0].name)
      ? attachments[0]
      : null;
  const active = isTable(activeFile) ? activeFile : null;
  const exportFile =
    /\b(?:excel|xlsx|spreadsheet|workbook)\b/i.test(prompt) &&
    /\b(?:give|export|create|save|write|put|make|generate|send|download|convert|provide|as|into|new|to)\b|^(?:excel|xlsx|spreadsheet|workbook)(?: please)?[.!]?$/i.test(
      prompt.trim(),
    ) &&
    !/\b(?:no|without|do not|don't|never|avoid|how|why)\b/i.test(prompt);
  const count = prompt.match(
    /\b(?:top|bottom|highest|lowest|first)\s*(\d+)\b/i,
  );
  const rank =
    !!count ||
    /\b(?:most viewed|highest views|most views|rank by|rank the|least viewed)\b/i.test(
      prompt,
    );
  const pathOnly =
    source && prompt.trim().replace(/^["“]|["”]$/g, "") === source;
  if (
    !pathOnly &&
    !rank &&
    !exportFile &&
    !/\b(?:analy[sz]e|summari[sz]e|statistics|insights)\b/i.test(prompt)
  )
    return;
  if (
    !table &&
    !source &&
    !active &&
    !prior?.analysis &&
    !/\.(csv|tsv)\b/i.test(prompt) &&
    !(rank && /\b(?:this data|this file|csv|tsv)\b/i.test(prompt))
  )
    return;
  if (
    /\b(?:build|write|generate|implement|create|fix|edit|modify|update|develop|make)\b[^\n]*\b(?:script|program|app|python|function|website|component|parser|tool|code|dashboard|page|api|react|javascript)\b/i.test(
      prompt,
    )
  )
    return;
  if (
    !source &&
    !table &&
    !rank &&
    !exportFile &&
    !/\b(?:data|table|csv|tsv|file|records|spreadsheet|this|it)\b/i.test(prompt)
  )
    return;
  if (attachments.length && !table)
    return { type: "data", error: "Select a single CSV or TSV for analysis." };
  const follow =
    prior?.analysis &&
    !source &&
    !table &&
    !/\.(csv|tsv)\b/i.test(prompt) &&
    (exportFile ||
      !active ||
      /\b(?:same|instead|now|those|these|it)\b/i.test(prompt));
  return {
    type: "data",
    source:
      table?.localCsv || source || (follow ? prior.analysis.name : undefined),
    active,
    table: table?.localCsv ? null : table,
    exportFile,
    reuse: follow ? prior.analysis : undefined,
    count: count ? Number(count[1]) : follow ? prior.analysis.count : 10,
    bottom:
      /\b(?:bottom|lowest|least)\b/i.test(prompt) ||
      (!rank && !!follow && prior.analysis.bottom),
    question: !rank && follow ? prior.analysis.question : prompt,
    rank: rank || !!follow,
  };
}
async function sourceName(root, action) {
  if (action.source)
    return path.isAbsolute(action.source)
      ? path.relative(root, action.source)
      : action.source;
  const names = (await fs.readdir(root, { withFileTypes: true }))
    .filter((f) => f.isFile() && isTable(f.name) && !f.name.startsWith("."))
    .map((f) => f.name);
  const matches = names
    .filter((n) => action.question.toLowerCase().includes(n.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1 || /\.(?:csv|tsv)\b/i.test(action.question))
    throw Error("Specify one CSV or TSV name from this folder.");
  if (action.active) return path.relative(root, action.active);
  if (names.length === 1) return names[0];
  throw Error(
    "Open the CSV in the editor or specify one file from the selected folder.",
  );
}
const clean = (s) =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, " ");
function number(value) {
  const s = value.trim();
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s)) return;
  const n = Number(s.replaceAll(",", ""));
  if (Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER) return n;
}
function columns(headers, question) {
  const labels = headers.map(clean);
  const title = labels.findIndex((h) =>
    /^(?:video title|title|video name)$/.test(h),
  );
  const id = labels.findIndex((h) =>
    /^(?:content|video id|content id)$/.test(h),
  );
  const q = clean(question.replace(namedFile(question) || "", ""));
  const candidates = labels
    .map((h, i) => ({ h, i }))
    .filter(
      ({ h, i }) =>
        h &&
        i !== title &&
        i !== id &&
        (" " + q.replace(/[,.!?]/g, " ") + " ").includes(" " + h + " "),
    )
    .sort((a, b) => b.h.length - a.h.length);
  let metric = candidates[0]?.i;
  const views = labels.findIndex((h) =>
    /^(?:views|view count|video views|total views)$/.test(h),
  );
  if (
    views >= 0 &&
    (/\b(?:views?|viewed)\b/.test(q) ||
      (metric == null &&
        !/\b(?:by|likes?|comments?|revenue|shares?|subscribers?|watch time)\b/.test(
          q,
        )))
  )
    metric = views;
  if (metric == null || labels.filter((h) => h === labels[metric]).length !== 1)
    throw Error(
      "Specify one numeric column to rank. Columns include " +
        headers.slice(0, 15).join(", ") +
        ".",
    );
  const video =
    metric === views &&
    (title >= 0 || id >= 0) &&
    !/\b(?:rows?|dates?|days?|daily)\b/i.test(q);
  const label = video
    ? title >= 0
      ? title
      : id
    : labels.findIndex((_, i) => i !== metric);
  return { metric, title, id, label, video };
}
async function analyze(stream, name, action, signal, progress) {
  if (
    !Number.isInteger(action.count) ||
    action.count < 1 ||
    action.count > 1000
  )
    throw Error("Choose a ranking size from 1 to 1,000.");
  const hash = createHash("sha256");
  let headers,
    cols,
    scanned = 0,
    skipped = 0,
    total = 0,
    used = 0,
    bytes = 0;
  const groups = new Map(),
    best = [];
  const compare = (a, b) =>
    (action.bottom ? 1 : -1) * (a.value - b.value) || a.pos - b.pos;
  const remember = (row) => {
    if (best.length === action.count && compare(row, best.at(-1)) >= 0) return;
    let left = 0,
      right = best.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (compare(row, best[mid]) < 0) right = mid;
      else left = mid + 1;
    }
    best.splice(left, 0, row);
    if (best.length > action.count) best.pop();
  };
  const parser = parse({
    bom: true,
    delimiter: /\.tsv$/i.test(name) ? "\t" : ",",
    skip_empty_lines: true,
    max_record_size: 512 * 1024,
  });
  await pipeline(
    stream,
    async function* (chunks) {
      for await (const chunk of chunks) {
        bytes += chunk.length;
        if (bytes > limit) throw Error("Use a CSV under 64 MiB.");
        hash.update(chunk);
        yield chunk;
      }
    },
    parser,
    async (rows) => {
      for await (const row of rows) {
        signal.throwIfAborted();
        if (!headers) {
          headers = row;
          cols = columns(row, action.question);
          continue;
        }
        scanned++;
        if (scanned % 25000 === 0)
          progress("Analyzed " + scanned.toLocaleString("en-US") + " rows…");
        const value = number(row[cols.metric]);
        const id = row[cols.id]?.trim() || "",
          label = row[cols.label]?.trim() || id;
        if (
          value === undefined ||
          /^(?:grand total|total|totals)$/i.test(id || label) ||
          (cols.video && !id && !label)
        ) {
          skipped++;
          continue;
        }
        total += value;
        used++;
        if (!Number.isSafeInteger(Math.trunc(total)))
          throw Error("Numeric totals exceed safe precision.");
        const item = {
          label: label || "Row " + (scanned + 1),
          id,
          pos: scanned,
          value,
          rows: 1,
        };
        if (!cols.video) {
          remember(item);
          continue;
        }
        const key = id ? "id:" + id : "title:" + label;
        const prev = groups.get(key);
        if (!prev) groups.set(key, item);
        else {
          prev.value += value;
          prev.rows++;
          if (label) prev.label = label;
        }
        if (groups.size > 150000)
          throw Error(
            "Too many unique videos. Split this export into smaller files.",
          );
      }
    },
    { signal },
  );
  if (!used)
    throw Error(
      "No numeric records found to rank. Check the selected file and column.",
    );
  for (const item of groups.values()) remember(item);
  return {
    name,
    metric: headers[cols.metric],
    label: headers[cols.label] || "Record",
    video: cols.video,
    scanned,
    skipped,
    total,
    items: cols.video ? groups.size : used,
    best,
    hash: hash.digest("hex"),
  };
}
async function workbook(result) {
  const Excel = require("exceljs");
  const book = new Excel.Workbook();
  const sheet = book.addWorksheet("Ranking", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.columns = [
    { header: "Rank", width: 10 },
    { header: result.label, width: 58 },
    { header: result.video ? "Content ID" : "CSV record", width: 22 },
    { header: result.metric, width: 19 },
    { header: "Source rows", width: 16 },
  ];
  result.best.forEach((r, i) =>
    sheet.addRow([
      i + 1,
      r.label,
      result.video ? r.id : r.pos,
      r.value,
      r.rows,
    ]),
  );
  sheet.getColumn(4).numFmt = "#,##0.##";
  sheet.autoFilter = "A1:E1";
  const summary = book.addWorksheet("Analysis");
  summary.columns = [
    { header: "Measure", width: 28 },
    { header: "Value", width: 65 },
  ];
  summary.addRows([
    ["Source", result.name],
    ["Rows scanned", result.scanned],
    ["Rows skipped", result.skipped],
    ["Ranked items", result.items],
    ["Total " + result.metric, result.total],
    [
      "Method",
      result.video
        ? "Sum across records by content ID, falling back to title"
        : "Rank individual CSV records",
    ],
  ]);
  for (const tab of [sheet, summary]) {
    const head = tab.getRow(1);
    head.height = 24;
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF164563" },
    };
  }
  return book.xlsx.writeBuffer();
}
const recent = new WeakMap();
async function run(
  action,
  turn,
  { root, prior, signal, progress, confirm, dirty, access, inspect, validate },
) {
  if (action.error) throw Error(action.error);
  const name = action.table?.name || (await sourceName(root, action));
  if (
    !isTable(name) ||
    path.isAbsolute(name) ||
    name.split(/[\\/]/).includes("..")
  )
    throw Error("Choose a CSV inside the selected project folder.");
  if (action.reuse && prior.folder !== root)
    throw Error("Return to the folder used for this analysis.");
  progress("Reading " + name + " locally…");
  let result;
  if (action.reuse?.attached && !action.table) {
    result = recent.get(prior);
    if (
      !result ||
      action.count !== action.reuse.count ||
      action.bottom !== action.reuse.bottom
    )
      throw Error("Reattach the CSV to refresh this analysis.");
  } else {
    let input;
    if (action.table)
      input = Readable.from([Buffer.from(action.table.content)]);
    else {
      const { file, stat } = await inspect(root, name);
      if (dirty?.(file)) throw Error("Save the CSV before analysis.");
      if (stat.size > limit) throw Error("Use a CSV under 64 MiB.");
      input = require("node:fs").createReadStream(file);
    }
    result = await analyze(input, name, action, signal, progress);
    if (action.reuse && result.hash !== action.reuse.hash)
      throw Error(
        "The source has changed. Analyze the new version before exporting.",
      );
  }
  const { best, metric, video, total, scanned, skipped, items } = result;
  const fmt = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 6 });
  const title =
    (action.bottom ? "Lowest " : "Top ") +
    best.length +
    (video ? " videos" : " records") +
    " by " +
    metric;
  turn.answer = [
    title,
    ...best
      .slice(0, 25)
      .map(
        (r, i) =>
          i +
          1 +
          ". " +
          r.label.replace(/\s+/g, " ").slice(0, 160) +
          (video && r.id && r.id !== r.label
            ? " [" + r.id.replace(/\s+/g, " ").slice(0, 100) + "]"
            : "") +
          " — " +
          fmt(r.value),
      ),
    (best.length > 25 ? "Showing 25 of " + best.length + ". " : "") +
      name +
      " · " +
      fmt(scanned) +
      " rows · " +
      fmt(items) +
      " " +
      (video ? "videos" : "records") +
      " · " +
      fmt(skipped) +
      " skipped · " +
      fmt(total) +
      " total " +
      metric,
    video
      ? "Summed across dates by content ID, using the title when an ID was missing."
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  turn.analysis = {
    name,
    hash: result.hash,
    count: action.count,
    bottom: action.bottom,
    question: action.question.slice(0, 500),
    attached: !!(action.table || action.reuse?.attached),
  };
  if (turn.analysis.attached) recent.set(turn, result);
  if (!action.exportFile) return;
  const base = path
    .basename(name, path.extname(name))
    .replace(/[^\p{L}\p{N} _-]/gu, "_")
    .slice(0, 100);
  const output =
    (base || "Analysis") +
    " - " +
    (action.bottom ? "Bottom " : "Top ") +
    best.length;
  if (
    access === "Review" &&
    !(await confirm(
      "Save the ranking to Excel?",
      path.join(root, output + ".xlsx"),
      "Save workbook",
    ))
  )
    return;
  progress("Creating Excel workbook…");
  const buffer = await workbook(result);
  await validate?.();
  if ((await fs.realpath(root)) !== root) throw Error("Folder changed.");
  for (let n = 1; n <= 100; n++) {
    signal.throwIfAborted();
    const filename = output + (n > 1 ? " (" + n + ")" : "") + ".xlsx";
    const file = path.join(root, filename);
    let handle;
    try {
      handle = await fs.open(file, "wx");
    } catch (e) {
      if (e.code === "EEXIST") continue;
      throw e;
    }
    try {
      await handle.writeFile(buffer);
      await handle.close();
    } catch (e) {
      await handle.close();
      await fs.unlink(file);
      throw e;
    }
    turn.workbook = filename;
    turn.answer += "\n\nSaved " + filename;
    return;
  }
  throw Error("Choose another folder for the workbook.");
}
module.exports = { request, run, analyze, workbook };
