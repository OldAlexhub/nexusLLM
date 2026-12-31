const { randomUUID } = require("node:crypto");

// These IDs only organize encrypted local history. They never select a remote
// specialist, a filesystem root, a key, or an access level.
function groupId(groups, id) {
  if (id === null || id === undefined) return null;
  if (!groups.some((g) => g.id === id))
    throw Error("Choose an existing project.");
  return id;
}
function label(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 120)
    throw Error("Choose a name between 1 and 120 characters.");
  return value.trim();
}
function editLibrary({ groups, threads, selected }, edit) {
  if (edit.kind === "create") {
    const group = { id: randomUUID(), name: label(edit.name), pinned: false };
    return { groups: [group, ...groups], threads, selected: group.id };
  }
  const project = edit.type === "project";
  const items = project ? groups : threads;
  const item = items.find((x) => x.id === edit.id);
  if (!item || (!project && edit.type !== "chat"))
    throw Error("Item no longer available.");
  if (project && edit.kind === "remove") {
    return {
      groups: groups.filter((g) => g !== item),
      threads: threads.map((t) =>
        t.groupId === item.id ? { ...t, groupId: null } : t,
      ),
      selected: selected === item.id ? null : selected,
    };
  }
  let patch;
  if (edit.kind === "pin") patch = { pinned: !item.pinned };
  else if (edit.kind === "rename")
    patch = project ? { name: label(edit.name) } : { title: label(edit.name) };
  else if (!project && edit.kind === "move") {
    if (edit.groupId === "new") {
      const group = { id: randomUUID(), name: label(edit.name), pinned: false };
      groups = [group, ...groups];
      patch = { groupId: group.id };
    } else patch = { groupId: groupId(groups, edit.groupId) };
  } else throw Error("Unknown library action.");
  const updated = items.map((x) => (x === item ? { ...item, ...patch } : x));
  return {
    groups: project ? updated : groups,
    threads: project ? threads : updated,
    selected,
  };
}
function summarize(groups, threads) {
  const byPin = (a, b) => Number(!!b.pinned) - Number(!!a.pinned);
  return {
    groups: [...groups].sort(byPin),
    threads: threads
      .map((t) => ({
        id: t.id,
        title: t.title || t.turns[0]?.prompt.slice(0, 56) || "New chat",
        pinned: !!t.pinned,
        groupId: t.groupId ?? null,
      }))
      .sort(byPin),
  };
}
module.exports = { editLibrary, groupId, summarize };
