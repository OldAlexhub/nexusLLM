// One private notebook per client connection. Never use the published
// specialist's shared memory as a personal profile for an API caller.
function memoryRequest(prompt, notes) {
  const text = prompt.trim().replace(/^(?:please |nexus[,\s]+|(?:can|could|would) you )+/i, "");
  if (/^(?:what do you remember(?: about me)?|(?:list|show)(?: me)? (?:my |your )?(?:memories|saved notes|saved memories))[.?!]*$/i.test(text))
    return {answer:notes.length
      ? notes.map((note,i) => (i+1) + ". " + note).join("\n") + "\n\nSay “forget memory 1” to remove a note."
      : "No saved memories in this connection yet. Say “Remember that …” to save one."};
  const forget = text.match(/^forget (?:memory|note) #?(\d+)[.!]?$/i);
  if (forget) {
    const index = Number(forget[1]) - 1;
    if (!notes[index]) return {answer:"There’s no note with that number. Ask “What do you remember?”"};
    return {next:notes.filter((_,i)=>i!==index), answer:"Removed that note from memory. Past chat messages remain in history."};
  }
  const note = text.match(/^remember(?: that)?[,:]?\s+(.+)$/i)?.[1]?.trim();
  if (!note || note.endsWith("?") || /^(?:when|what|who|how|if|why)\b/i.test(note)) return;
  if (/\b(?:password|api[-_ ]?key|secret|access token|private key)\b/i.test(note))
    throw Error("Keep credentials out of saved memory.");
  if (notes.includes(note)) return {answer:"I already have that in memory."};
  if (notes.length >= 30 || note.length > 500 || notes.join("\n").length + note.length > 4000)
    throw Error("Keep each memory under 500 characters. Ask “What do you remember?” to review your saved notes.");
  return {next:[...notes,note], answer:"Remembered for future chats in this connection. Ask “What do you remember?” to review saved notes."};
}
module.exports = { memoryRequest };
