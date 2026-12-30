/** Only requests written by the current user can propose desktop actions.
 * The desktop independently parses the command and checks published access. */
export function desktopIntent(query: string) {
  const text = query.trim();
  if (text.length > 1500 || /[\r\n]/.test(text)) return null;
  const task = text
    .replace(
      /^(?:(?:hey )?nexus[, ]+)?(?:(?:can|could|would) you )?(?:please )?/i,
      "",
    )
    .replace(/^(?:on my pc[,:]? |do task[,:]? )/i, "")
    .replace(/[?.]$/, "");
  if (
    /^(?:run|start|replay) (?:my )?(?:saved )?(?:automation|routine) .{1,100}$/i.test(
      task,
    )
  )
    return {
      kind: "task",
      task,
      saved: true,
      apps: false,
      browser: false,
    } as const;
  if (
    /^(?:open|start|launch|visit|go to) (?:calculator\b|notepad\b|paint\b|file explorer\b|https:\/\/)/i.test(
      task,
    )
  ) {
    if (/\b(?:summari[zs]e|compare|research)\b/i.test(task)) return null;
    if (
      /[?#@]/.test(task) ||
      /\b(?:sign in|log in|password|submit|purchase|buy|pay|delete|send|upload|type into|fill out)\b/i.test(
        task,
      )
    )
      return { kind: "unsupported" } as const;
    return {
      kind: "task",
      task,
      saved: false,
      apps: /\b(?:open|launch|start) (?:calculator|notepad|file explorer|paint)\b/i.test(
        task,
      ),
      browser: /https:\/\//i.test(task),
    } as const;
  }
  if (
    /^(?:(?:hey )?nexus[, ]+)?(?:can you|could you|are you able to|do you have|what can you|how (?:can|do) (?:you|i))\b/i.test(
      text,
    ) &&
    /\b(?:(?:control|access|use|operate|automate|drive) (?:my |the |this |a )?(?:pc|computer|desktop|browser|web|internet)|(?:browse|surf) (?:the )?(?:web|internet)|(?:go to|visit) (?:a |any )?(?:site|website)|browser (?:control|automation)|desktop control|remember automations?|tinyfish)\b/i.test(
      text,
    ) &&
    !/https?:\/\/|\b(?:search|browse) the web for\b/i.test(text)
  )
    return { kind: "capabilities" } as const;
  return null;
}
