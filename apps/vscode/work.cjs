const { randomUUID } = require("node:crypto");

// One request owns the steering channel. Only drafting can be superseded.
// File writes, approvals and other side effects are never replayed.
class Work {
  constructor(turn, signal, notify) {
    this.turn = turn;
    this.signal = signal;
    this.notify = notify;
    this.id = randomUUID();
    this.steering = turn.mode === "Build";
    this.original = turn.prompt;
    this.publish();
  }
  state() {
    return {
      id: this.id,
      steer: this.steering,
      prompt: this.turn.prompt,
      queued: this.turn.queued || [],
      files: this.files,
    };
  }
  publish() {
    this.notify(this.state());
  }
  follow({ id, text, queue, remove, edit, up, now }) {
    if (this.id !== id || this.signal.aborted)
      throw Error("This request ended. Your message is still in the composer.");
    const turn = this.turn;
    if (remove || up || now) {
      const items = turn.queued || [];
      const index = items.findIndex((q) => q.id === (remove || up || now));
      if (index < 0) throw Error("This message has already left the queue.");
      const item = items[index];
      if (now) {
        if (!this.steering)
          throw Error("Already saving. The message will run next.");
        if ((turn.prompt + "\n\nFollow-up: " + item.text).length > 12000)
          throw Error("The current request is full.");
        text = item.text;
      }
      items.splice(index, 1);
      if (up) items.splice(Math.max(0, index - 1), 0, item);
      if (!now) {
        this.publish();
        return edit && remove ? item.text : undefined;
      }
    }
    text = typeof text === "string" ? text.trim() : "";
    if (!text || text.length > 12000)
      throw Error("Enter a follow-up up to 12,000 characters.");
    if (!queue && this.steering) {
      const revised = turn.prompt + "\n\nFollow-up: " + text;
      if (revised.length > 12000)
        throw Error(
          "Queue this as a separate request. The current request is full.",
        );
      turn.prompt = revised;
      this.generation?.abort();
    } else {
      turn.queued ||= [];
      if (turn.queued.length >= 8) throw Error("The queue is full.");
      turn.queued.push({ id: randomUUID(), text });
    }
    this.publish();
  }
  async draft(prepare, connection, options) {
    try {
      for (;;) {
        this.signal.throwIfAborted();
        const generation = (this.generation = new AbortController());
        if (this.files) {
          this.drafts = this.files = undefined;
          this.publish();
        }
        const prompt = this.turn.prompt;
        try {
          const plan = await prepare(connection, {
            ...options,
            prompt: options.prompt + prompt.slice(this.original.length),
            signal: AbortSignal.any([this.signal, generation.signal]),
            onFiles: (drafts) => {
              if (generation.signal.aborted || this.signal.aborted) return;
              this.drafts = drafts.slice();
              this.files = drafts.map((file) => ({
                name: file.name,
                stage: file.stage,
                ...(file.stage === "Checked"
                  ? require("./agent.cjs").lineCounts(file)
                  : {}),
              }));
              this.publish();
            },
          });
          this.signal.throwIfAborted();
          if (!generation.signal.aborted) return plan;
        } catch (error) {
          this.signal.throwIfAborted();
          if (!generation.signal.aborted) throw error;
        }
        options.progress?.("Revising the plan with your feedback…");
      }
    } finally {
      this.steering = false;
      this.publish();
    }
  }
}

// Leave pending messages in history after a failure, cancellation or review.
// The next turn inherits remaining messages once it has actually been accepted.
function pending(turn) {
  if (turn?.failed || (turn?.local && !turn.analysis) || !turn?.queued?.length)
    return;
  return {
    mode: ["Chat", "Plan"].includes(turn.requestedMode)
      ? turn.requestedMode
      : "Agent",
    web: turn.web,
    routingMode: turn.routingMode,
    prompt: turn.queued[0].text,
    previous: turn,
  };
}
function accept(turn, previous) {
  if (!previous) return;
  turn.queued = previous.queued.slice(1);
  delete previous.queued;
}
module.exports = { Work, pending, accept };
