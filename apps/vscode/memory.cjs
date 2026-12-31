// One private notebook per client connection. Never use the published
// specialist's shared memory as a personal profile for an API caller.
function memoryRequest(prompt, notes) {
  const text = prompt
    .trim()
    .replace(/^(?:please |nexus[,\s]+|(?:can|could|would) you )+/i, "");
  if (
    /^(?:what do you remember(?: about me)?|(?:list|show)(?: me)? (?:my |your )?(?:memories|saved notes|saved memories))[.?!]*$/i.test(
      text,
    )
  )
    return {
      answer: notes.length
        ? notes.map((note, i) => i + 1 + ". " + note).join("\n") +
          "\n\nSay “forget memory 1” to remove a note."
        : "No saved memories in this connection yet. Say “Remember that …” to save one.",
    };
  const forget = text.match(/^forget (?:memory|note) #?(\d+)[.!]?$/i);
  if (forget) {
    const index = Number(forget[1]) - 1;
    if (!notes[index])
      return {
        answer: "There’s no note with that number. Ask “What do you remember?”",
      };
    return {
      next: notes.filter((_, i) => i !== index),
      answer:
        "Removed that note from memory. Past chat messages remain in history.",
    };
  }
  if (
    /^(?:what were the next steps|continue where we left off|let['’]s continue where we left off|كم[ّ]?ل من آخر مرة)[.?!؟]*$/i.test(
      text,
    )
  ) {
    const context = notes
      .filter((x) =>
        /project|milestone|decided|next step|issue|مشروع|قررنا|خطوة/i.test(x),
      )
      .slice(-5);
    return {
      answer: context.length
        ? "From this connection’s saved notes. Check current files before applying these decisions.\n" +
          context.join("\n")
        : "Which project should I resume? I have no saved project notes for this connection.",
    };
  }
  const edit = text.match(/^update (?:memory|note) #?(\d+)\s*[:,-]\s*(.+)$/i);
  if (edit && !notes[Number(edit[1]) - 1])
    return { answer: "Choose a saved note number." };
  const note =
    edit?.[2] ??
    text
      .match(
        /^(?:remember(?: that)?|keep this in mind|from now on|خليك فاكر|افتكر|من دلوقتي)[,،:]?\s+(.+)$/i,
      )?.[1]
      ?.trim();
  if (
    !note ||
    /[?؟\n“”"]|(?:this assignment only|hypothetical|rewrite|translate|افترض|لو )/i.test(
      note,
    ) ||
    /^(?:when|what|who|how|if|why)\b/i.test(note)
  )
    return;
  if (
    /\b(?:password|api[-_ ]?key|secret|token|private key|otp|cvv|session cookie|verification code|passphrase|security code)\b|كلمة المرور|كود التحقق|sk-[a-z0-9]|nx_live_/i.test(
      note,
    )
  )
    throw Error("Keep credentials out of saved memory.");
  if (notes.includes(note)) return { answer: "I already have that in memory." };
  if (
    (!edit && notes.length >= 30) ||
    note.length > 500 ||
    notes.join("\n").length + note.length > 4000
  )
    throw Error(
      "Keep each memory under 500 characters. Ask “What do you remember?” to review your saved notes.",
    );
  if (edit)
    return {
      next: notes.map((x, i) => (i === Number(edit[1]) - 1 ? note : x)),
      answer: "Updated the saved note for this connection.",
    };
  return {
    next: [...notes, note],
    answer:
      "Remembered for future chats in this connection. Ask “What do you remember?” to review saved notes.",
  };
}
function relevantNotes(prompt, notes) {
  if (/for this (?:assignment|task) only|this time only|المرة دي/i.test(prompt))
    return [];
  const tags = (s) =>
    s
      .toLowerCase()
      .replace(
        /statistic\w*|[اإ]حصائ\w*|التحليل الإحصائي|التحليل الاحصائي/gu,
        " statistics ",
      )
      .replace(/مشروع|milestones?|architecture|continue|decided/g, " project ")
      .match(/[\p{L}\p{N}]{3,}/gu) || [];
  const keys = new Set(
    tags(prompt).filter(
      (x) =>
        !/^(?:the|that|what|how|use|for|can|this|your|you|why|are|with|from|which)$/.test(
          x,
        ),
    ),
  );
  return notes.filter((n) => tags(n).some((x) => keys.has(x))).slice(-5);
}
module.exports = { memoryRequest, relevantNotes };
