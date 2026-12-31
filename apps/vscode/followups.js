// Used by both renderers. Host acknowledgements only clear the submitted text.
function followups({ submit, stop, notice }) {
  const get = (id) => document.getElementById(id);
  const box = get("prompt"),
    send = get("send");
  const original = send.textContent;
  const control = (text, title, click) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.onclick = click;
    return button;
  };
  let current;
  function follow(queue) {
    if (!current || !box.value.trim()) return box.focus();
    submit({ id: current.id, text: box.value, queue });
    box.focus();
  }
  const halt = control("■", "Stop", stop);
  const later = control("Queue", "Queue for later (Ctrl+Shift+Enter)", () =>
    follow(true),
  );
  halt.id = "stop";
  later.id = "queue";
  send.before(later);
  send.after(halt);
  const list = document.createElement("div");
  list.id = "queued";
  list.setAttribute("aria-live", "polite");
  get("chips").before(list);
  function restore(text) {
    if (box.value.trim()) {
      notice("Finish the message in the composer first.");
      return false;
    }
    box.value = text;
    box.focus();
    return true;
  }
  function render(work, stoppable, blocked) {
    current = work;
    halt.hidden = !stoppable;
    halt.disabled = !stoppable;
    later.hidden = !work?.steer;
    later.disabled = !work?.steer;
    send.textContent = work ? (work.steer ? "Steer ↑" : "Queue ↑") : original;
    send.classList.toggle("working", !!work);
    const label = work ? (work.steer ? "Steer" : "Queue") : "Send";
    send.title = label + " (Enter)";
    send.setAttribute("aria-label", label);
    send.disabled = blocked && !work;
    if (work) {
      box.disabled = false;
      box.placeholder = work.steer
        ? "Add a detail or change direction…"
        : "Queue a follow-up…";
    }
    list.replaceChildren();
    for (const [i, item] of (work?.queued || []).entries()) {
      const row = document.createElement("div");
      const action = (fields) => submit({ id: work.id, ...fields });
      const edit = control(
        i + 1 + " · " + item.text,
        "Edit queued message",
        () => {
          if (!box.value.trim()) action({ remove: item.id, edit: true });
          else notice("Finish the message in the composer first.");
        },
      );
      row.append(edit);
      if (i) row.append(control("↑", "Move up", () => action({ up: item.id })));
      if (work.steer)
        row.append(
          control("Steer", "Use this now", () => action({ now: item.id })),
        );
      row.append(
        control("×", "Remove from queue", () => action({ remove: item.id })),
      );
      list.append(row);
    }
  }
  box.onkeydown = (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    if (e.shiftKey) {
      if (!current?.steer || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      follow(true);
    } else {
      e.preventDefault();
      send.click();
    }
  };
  return {
    render,
    follow,
    restore,
    accepted(text) {
      if (text && box.value.trim() === text.trim()) box.value = "";
    },
    paused(turn, parent) {
      for (const item of turn.queued || [])
        parent.append(
          control(
            "Paused · " + item.text,
            "Restore follow-up to composer",
            () => restore(item.text),
          ),
        );
    },
  };
}
window.nexusFollowups = followups;
