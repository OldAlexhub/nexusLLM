// 20 ms input frames. Bound the idle buffer to 300 ms so pauses do not
// accumulate audio. Discard isolated clicks and stop after a natural pause.
export class VoiceTurn {
  private frames: Float32Array[] = [];
  private loud = 0;
  private quiet = 0;
  private voiced = 0;
  private floor = 0.003;
  started = false;
  push(frame: Float32Array) {
    let power = 0;
    for (const sample of frame) power += sample * sample;
    const rms = Math.sqrt(power / frame.length);
    const active = rms >= Math.max(0.012, this.floor * 3);
    this.frames.push(frame);
    if (!this.started) {
      if (this.frames.length > 15) this.frames.shift();
      if (!active) this.floor = 0.95 * this.floor + 0.05 * rms;
      this.loud = active ? this.loud + 1 : 0;
      if (this.loud < 4) return;
      this.started = true;
      this.voiced = this.loud;
    } else if (active) {
      this.voiced++;
      this.quiet = 0;
    } else {
      this.quiet++;
    }
    if (this.frames.length >= 5950)
      throw Error("Voice turn too long. Please try again in shorter parts.");
    if (this.quiet < 42) return;
    const frames = this.frames;
    this.frames = [];
    this.started = false;
    this.quiet = this.loud = 0;
    if (this.voiced < 9) return;
    const samples = new Float32Array(frame.length * frames.length);
    frames.forEach((part, i) => samples.set(part, i * frame.length));
    return samples;
  }
}

// Keep the full reply and its citations in the chat. Avoid reading code,
// raw URLs or a research appendix out loud.
export function spokenText(reply: string) {
  const clean = reply
    .split("\n\nSources and retrieved evidence:")[0]!
    .replace(/```[\s\S]*?(?:```|$)/g, " See the code in chat. ")
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+|\s*\[\d+\]/g, "")
    .replace(/[*#`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "See the details in chat.";
  if (clean.length <= 600) return clean;
  const end = clean.slice(0, 600).match(/^.*[.!?](?=\s)/)?.[0];
  return (
    (end ?? clean.slice(0, 600).replace(/\s+\S*$/, "") + "…") +
    " You can read the rest in chat."
  );
}
