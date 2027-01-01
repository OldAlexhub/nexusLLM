import { AppError } from "../shared";
import type { WorkerLease } from "../engine";
import { estimateTokens } from "../reasoning";
import { atlasComplete } from "./atlas";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: unknown;
}

export interface CompletionParams {
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  topP?: number;
  stop?: string[];
  seed?: number;
  /** Structured output: OpenAI response_format passthrough (json_object / json_schema). */
  responseFormat?: unknown;
  tools?: unknown;
  toolChoice?: unknown;
  /** For thinking-capable chat templates (Qwen3): false disables thinking. */
  enableThinking?: boolean;
}

export type StreamEvent =
  | { type: "delta"; content: string }
  | { type: "reasoning"; content: string }
  | { type: "tool_calls"; delta: unknown }
  | {
      type: "done";
      finishReason: string | null;
      usage: Usage | null;
      timings: Timings | null;
    };

export interface Usage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface Timings {
  prompt_ms?: number;
  prompt_per_second?: number;
  predicted_ms?: number;
  predicted_per_second?: number;
  predicted_n?: number;
  prompt_n?: number;
}

function body(p: CompletionParams, stream: boolean) {
  return JSON.stringify({
    messages: p.messages,
    max_tokens: p.maxTokens,
    ...(p.temperature !== undefined ? { temperature: p.temperature } : {}),
    ...(p.topP !== undefined ? { top_p: p.topP } : {}),
    ...(p.stop?.length ? { stop: p.stop } : {}),
    ...(p.seed !== undefined ? { seed: p.seed } : {}),
    ...(p.responseFormat ? { response_format: p.responseFormat } : {}),
    ...(p.tools ? { tools: p.tools } : {}),
    ...(p.toolChoice ? { tool_choice: p.toolChoice } : {}),
    ...(p.enableThinking !== undefined
      ? { chat_template_kwargs: { enable_thinking: p.enableThinking } }
      : {}),
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  });
}

async function engineError(res: Response): Promise<AppError> {
  let msg = `The AI engine returned an error (${res.status}).`;
  try {
    const j = (await res.json()) as { error?: { message?: string } };
    if (j.error?.message) {
      if (/context|exceeds|too long/i.test(j.error.message))
        return AppError.invalid(
          "The conversation is too long for this model's context. Start a new conversation or use a model with a larger context.",
        );
      msg = `The AI engine refused the request: ${j.error.message}`;
    }
  } catch {
    /* not json */
  }
  return res.status === 400 ? AppError.invalid(msg) : AppError.unavailable(msg);
}

/** Streams a chat completion from a worker, normalising llama-server's OpenAI-compatible SSE. */
export async function* streamCompletion(
  lease: WorkerLease,
  p: CompletionParams,
  signal: AbortSignal,
): AsyncGenerator<StreamEvent> {
  if (lease.atlas) {
    const {content, finishReason, usage, timings} = await atlasComplete(lease.atlas, p, signal);
    if (content) yield {type:"delta",content};
    yield {type:"done",finishReason,usage,timings};
    return;
  }
  const res = await fetch(`${lease.baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${lease.apiKey}`,
    },
    body: body(p, true),
    signal,
  });
  if (!res.ok || !res.body) throw await engineError(res);
  const decoder = new TextDecoder();
  let buf = "";
  let finishReason: string | null = null;
  let usage: Usage | null = null;
  let timings: Timings | null = null;
  let producedContent = false;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(chunk, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      let j: {
        choices?: {
          delta?: {
            content?: string | null;
            reasoning_content?: string | null;
            tool_calls?: unknown;
          };
          finish_reason?: string | null;
        }[];
        usage?: Usage;
        timings?: Timings;
        error?: { message?: string };
      };
      try {
        j = JSON.parse(data);
      } catch {
        continue;
      }
      if (j.error)
        throw AppError.unavailable(
          `The AI engine stopped: ${j.error.message ?? "unknown error"}`,
        );
      const c = j.choices?.[0];
      if (c?.delta?.reasoning_content)
        yield { type: "reasoning", content: c.delta.reasoning_content };
      if (c?.delta?.content) {
        producedContent = true;
        yield { type: "delta", content: c.delta.content };
      }
      if (c?.delta?.tool_calls)
        yield { type: "tool_calls", delta: c.delta.tool_calls };
      if (c?.finish_reason) finishReason = c.finish_reason;
      if (j.usage) usage = j.usage;
      if (j.timings) timings = j.timings;
    }
  }
  if (!finishReason)
    throw AppError.unavailable(
      "The inference stream ended before a completed response. Please retry.",
    );
  if (producedContent) lease.recordSuccess?.();
  yield { type: "done", finishReason, usage, timings };
}

/** Non-streaming completion (used for drafts, evaluation and non-stream API calls). */
export async function complete(
  lease: WorkerLease,
  p: CompletionParams,
  signal: AbortSignal,
) {
  if (lease.atlas) return atlasComplete(lease.atlas, p, signal);
  const res = await fetch(`${lease.baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${lease.apiKey}`,
    },
    body: body(p, false),
    signal,
  });
  if (!res.ok) throw await engineError(res);
  const j = (await res.json()) as {
    choices: {
      message: {
        content: string | null;
        reasoning_content?: string;
        tool_calls?: unknown;
      };
      finish_reason: string;
    }[];
    usage?: Usage;
    timings?: Timings;
  };
  const c = j.choices[0]!;
  if (c?.message.content?.trim() && c.finish_reason) lease.recordSuccess?.();
  return {
    content: c.message.content ?? "",
    toolCalls: c.message.tool_calls ?? null,
    finishReason: c.finish_reason,
    usage: j.usage ?? null,
    timings: j.timings ?? null,
  };
}

export async function embed(
  lease: WorkerLease,
  inputs: string[],
  signal?: AbortSignal,
): Promise<Float32Array[]> {
  const res = await fetch(`${lease.baseUrl}/v1/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${lease.apiKey}`,
    },
    body: JSON.stringify({ input: inputs }),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) throw await engineError(res);
  const j = (await res.json()) as {
    data: { index: number; embedding: number[] }[];
  };
  return j.data
    .sort((a, b) => a.index - b.index)
    .map((d) => normalize(Float32Array.from(d.embedding)));
}

export function normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] = v[i]! / n;
  return v;
}

/**
 * Keeps the system/context messages and as much recent history as fits the token budget (oldest dropped first).
 * The final user message is always kept.
 */
export function fitMessages(
  fixed: ChatMessage[],
  history: ChatMessage[],
  budgetTokens: number,
): { messages: ChatMessage[]; dropped: number } {
  let used = fixed.reduce((a, m) => a + estimateTokens(m.content), 0);
  const kept: ChatMessage[] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i]!;
    const t = estimateTokens(m.content);
    if (kept.length > 0 && used + t > budgetTokens) break;
    kept.unshift(m);
    used += t;
  }
  return {
    messages: [...fixed, ...kept],
    dropped: history.length - kept.length,
  };
}
