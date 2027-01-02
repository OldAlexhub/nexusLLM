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
  function activity(parent, turn) {
    const steps = turn.steps || [];
    const total = (turn.usage?.input || 0) + (turn.usage?.output || 0);
    if (!steps.length && !total) return;
    const d = disclosure(
      "Activity · " + steps.length + (steps.length === 1 ? " step" : " steps"),
      "nexus-activity",
    );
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
    d.firstChild.textContent = text;
    if (d.children.length === 1 || d.lastChild.textContent !== text)
      d.append(el("div", text));
    if (d.children.length > 19) d.children[1].remove();
  }
  window.nexusReply = { render, activity, status };
})();
