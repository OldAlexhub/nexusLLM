// Render only public progress messages and answer text. Never inject model HTML.
(() => {
  function el(tag, value, cls) {
    const item = document.createElement(tag);
    if (value) item.textContent = value;
    if (cls) item.className = cls;
    return item;
  }
  function disclosure(label, cls) {
    const d = el("details", "", "nexus-fold " + cls);
    d.append(el("summary", label));
    return d;
  }
  function inline(parent, line) {
    for (const part of line.split(/(\*\*[^*]+\*\*|\x60[^\x60]+\x60)/g)) {
      if (part.startsWith("**") && part.endsWith("**"))
        parent.append(el("strong", part.slice(2, -2)));
      else if (part.startsWith("\x60") && part.endsWith("\x60"))
        parent.append(el("code", part.slice(1, -1)));
      else parent.append(part);
    }
  }
  function activity(parent, turn, showTiming = false) {
    const steps = turn.steps || [];
    const total = (turn.usage?.input || 0) + (turn.usage?.output || 0);
    const { firstMs, totalMs } = turn.timing || {};
    const timed =
      showTiming &&
      !turn.failed &&
      !turn.interruption &&
      Number.isSafeInteger(firstMs) &&
      firstMs >= 0 &&
      Number.isSafeInteger(totalMs) &&
      totalMs >= firstMs;
    if (!steps.length && !total && !timed) return;
    const d = disclosure(
      steps.length
        ? "Activity · " +
            steps.length +
            (steps.length === 1 ? " step" : " steps")
        : "Activity",
      "nexus-activity",
    );
    if (timed) {
      const duration = (ms) =>
        ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(2) + " s";
      const row = el(
        "div",
        "First text " + duration(firstMs) + " · Reply " + duration(totalMs),
      );
      row.title =
        "Client clock from the completion request through the last continuation. Excludes earlier tool and file work.";
      d.append(row);
    }
    for (const step of steps) d.append(el("div", step));
    if (total)
      d.append(
        el(
          "div",
          turn.usage.input +
            " input tokens · " +
            turn.usage.output +
            " output tokens",
        ),
      );
    parent.append(d);
  }
  function render(parent, text, streaming = false) {
    const expanded = new Set(
      [...parent.querySelectorAll("details")].map((d, i) => (d.open ? i : -1)),
    );
    const fragment = document.createDocumentFragment();
    let target = fragment;
    const pieces = text.split("\x60\x60\x60");
    for (let i = 0; i < pieces.length; i++) {
      const part = pieces[i];
      if (i % 2) {
        const language = part.match(/^([\w.+#-]*)[ \t]*\r?\n/);
        const code = part.slice(language?.[0].length || 0);
        const count = code.trimEnd().split("\n").length;
        const d = disclosure(
          (language?.[1] || "Code") +
            " · " +
            count +
            (count === 1 ? " line" : " lines"),
          "nexus-code",
        );
        d.open = count <= 5 && !streaming && i !== pieces.length - 1;
        const copy = el("button", "Copy code", "nexus-copy");
        copy.type = "button";
        copy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(code);
            copy.textContent = "Copied";
          } catch {
            copy.textContent = "Select code to copy";
          }
        };
        d.append(copy, el("pre", code));
        target.append(d);
        continue;
      }
      for (const line of part.split(/\r?\n/)) {
        if (!line.trim() || /^ *(?:---+|\*\*\*+) *$/.test(line)) continue;
        const heading = line.match(/^ {0,3}#{1,6}\s+(.+)/);
        if (heading) {
          target = fragment;
          const title = heading[1].replace(/[\x60*]/g, "");
          if (
            /\b(?:steps to set up|setup steps|project setup|installation steps|getting started|prerequisites)\b/i.test(
              title,
            )
          ) {
            target = disclosure(title, "nexus-setup");
            fragment.append(target);
          } else target.append(el("strong", title, "nexus-heading"));
        } else {
          const p = el("div", "", "nexus-line");
          inline(p, line.replace(/^\s*>\s+/, "").replace(/^\s*[-*] /, "• "));
          target.append(p);
        }
      }
    }
    parent.replaceChildren(fragment);
    parent.querySelectorAll("details").forEach((d, i) => {
      if (expanded.has(i)) d.open = true;
    });
  }
  function status(container, text) {
    if (!text) {
      container.hidden = true;
      container.replaceChildren();
      return;
    }
    container.hidden = false;
    let d = container.firstElementChild;
    if (!d) {
      d = disclosure("Thinking…", "nexus-activity");
      container.replaceChildren(d);
    }
    const step = text.replace(/ · \d+ characters$/, "");
    if (d.firstChild.textContent !== step) d.firstChild.textContent = step;
    if (d.children.length === 1 || d.lastChild.textContent !== step)
      d.append(el("div", step));
    if (d.children.length > 19) d.children[1].remove();
  }
  // Render one cumulative snapshot per display frame. The final state from the
  // host is authoritative, even when a hidden window has suspended animation.
  function streamView(paint) {
    let frame = null,
      text = "";
    return {
      reset(initial = "") {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        text = initial;
      },
      append(delta) {
        if (typeof delta !== "string" || !delta) return;
        text += delta;
        if (frame !== null) return;
        frame = requestAnimationFrame(() => {
          frame = null;
          paint(text);
        });
      },
    };
  }
  function totals(files) {
    const stats = el("span", "", "nx-counts");
    if (
      files.length &&
      files.every(
        (f) => Number.isSafeInteger(f.added) && Number.isSafeInteger(f.removed),
      )
    ) {
      const sum = (key) => files.reduce((n, f) => n + f[key], 0);
      stats.append(
        el("span", "+" + sum("added"), "nx-plus"),
        el("span", "-" + sum("removed"), "nx-minus"),
      );
      stats.title = "Lines added and removed";
    }
    return stats;
  }
  function fileLabel(name, action) {
    const label = el(action ? "button" : "span", name, "nx-path");
    if (action) label.onclick = action;
    label.title = name;
    return label;
  }
  function changes(parent, files, open, diff) {
    if (!files?.length) return;
    const d = el("details", "", "nx-files nx-saved");
    const title = el("summary");
    title.append(
      el(
        "span",
        "Changed " + files.length + (files.length === 1 ? " file" : " files"),
      ),
      totals(files),
      el("span", "View changes", "nx-toggle"),
    );
    d.append(title);
    files.forEach((file, index) => {
      const row = el("div", "", "nx-file");
      row.append(
        fileLabel(file.name, open && (() => open(index))),
        totals([file]),
      );
      if (diff) {
        const b = el("button", "Diff", "nx-diff");
        b.title = "Compare before and after";
        b.onclick = () => diff(index);
        row.append(b);
      }
      d.append(row);
    });
    parent.append(d);
  }
  function buildFiles(container, files, preview) {
    if (!files?.length) {
      container.replaceChildren();
      container.hidden = true;
      return;
    }
    container.hidden = false;
    let d = container.firstElementChild;
    if (!d) {
      d = el("details", "", "nx-files nx-drafts");
      d.open = true;
      container.append(d);
    }
    const checked = files.filter((f) => f.stage === "Checked");
    const summary = el("summary");
    summary.append(
      el(
        "span",
        "Building · " + checked.length + "/" + files.length + " checked",
      ),
      totals(checked),
    );
    const rows = files.map((file, index) => {
      const row = el("div", "", "nx-file");
      const ready = file.stage === "Checked";
      row.append(
        el(
          "span",
          ready ? "✓" : file.stage === "Planned" ? "○" : "●",
          "nx-dot",
        ),
        fileLabel(file.name, ready && preview && (() => preview(index))),
      );
      if (ready) row.append(totals([file]));
      if (ready && preview) {
        const btn = el("button", "Preview", "nx-diff");
        btn.onclick = () => preview(index);
        row.append(btn);
      } else row.append(el("span", file.stage, "nx-stage"));
      return row;
    });
    d.replaceChildren(summary, ...rows);
  }
  window.nexusReply = {
    render,
    activity,
    status,
    streamView,
    totals,
    changes,
    buildFiles,
  };
})();
