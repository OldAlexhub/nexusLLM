import { spawn } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import { z } from "zod";
import { AppError } from "../shared";
import type { WorkerLease } from "../engine";
import type { CompletionParams } from "./inference";

const response = z.object({
  content: z.string(), finishReason: z.enum(["stop","length"]),
  usage: z.object({ prompt_tokens:z.number(), completion_tokens:z.number(), total_tokens:z.number() }),
  timings: z.object({prompt_ms:z.number(),predicted_ms:z.number(),predicted_n:z.number()}),
});

export async function atlasComplete(
  settings: NonNullable<WorkerLease["atlas"]>,
  p: CompletionParams, signal: AbortSignal,
) {
  if (signal.aborted || !Number.isInteger(p.maxTokens) || p.maxTokens < 1 || p.maxTokens>1024 ||
      p.tools || p.responseFormat || p.stop?.length || p.toolChoice || p.enableThinking ||
      (p.temperature !== undefined && p.temperature !== 0) || p.topP !== undefined ||
      p.messages.some(m=>m.role==="tool" || m.tool_calls || typeof m.content!=="string" ||
        /<\|(?:user|system|assistant|endoftext)\|>/i.test(m.content)))
    throw AppError.invalid("ATLAS accepts plain text and greedy decoding only. Select standard inference for other requests.");
  const line = JSON.stringify({...settings, messages:p.messages.map(({role,content})=>({role,content})), n:p.maxTokens});
  if (Buffer.byteLength(line)>32768) throw AppError.invalid("ATLAS prompt exceeds input limit.");
  const child = spawn("python.exe",["-B",resolve("research/atlas/chat.py")],{windowsHide:true,stdio:["pipe","pipe","ignore"]});
  const abort=()=>child.stdin.end("cancel\n");
  const timer=setTimeout(abort,185000);
  signal.addEventListener("abort",abort,{once:true});
  child.stdin.on("error",()=>{});
  let text="";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data",(part:string)=>{if(text.length<262144) text+=part; else abort()});
  try {
    const finished=once(child,"close");
    child.stdin.write(line+"\n");
    const [code]=await finished;
    if (signal.aborted || code!==0) throw Error();
    return {...response.parse(JSON.parse(text)),toolCalls:null};
  } catch {
    throw AppError.unavailable("ATLAS did not complete. Check the lab lock and memory reserve or select standard inference.");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort",abort);
    child.stdin.destroy();
  }
}
