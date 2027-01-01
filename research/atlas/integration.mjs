import assert from "node:assert/strict";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { fixture } from "../../benchmarks/tasks/fixture.mjs";
import { complete, streamCompletion } from "../../apps/server/src/modules/chat/inference.ts";
process.env.NXLLM_LLAMA_SERVER=resolve(".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe");
const {ctx,t,u,env}=await fixture({NXLLM_MAX_THREADS:"4",NXLLM_RAM_BUDGET_MB:"8192"});
try{
  await ctx.automation.stop();
  await ctx.settings.set("resources",{chatSlots:1,threads:4,maxContext:2048});
  const model=await ctx.models.importLocal(resolve(process.env.NVNM_ROOT ?? resolve(process.env.LOCALAPPDATA,"NexusResearch/nvnm"),"models/olmoe-1b-7b-0924-instruct-q4_k_m.gguf"),"reference","ATLAS OLMoE");
  assert.equal(model.sha256,"8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f");
  process.env.NXLLM_ATLAS_MODEL_ID=model.id;process.env.NXLLM_ATLAS_ENABLED="1";
  const query="What is the capital of France? Answer with one word.";
  const signal=AbortSignal.timeout(180000);
  const prepared=await ctx.chat.prepare({tenantId:t,userId:u,modelId:model.id,history:[{role:"user",content:query}],query,memoryAccess:null,maxTokens:16,temperature:0,signal});
  try{
    assert(prepared.lease.atlas);
    const a=await complete(prepared.lease,prepared.params,signal);
    const events=[];
    for await(const event of streamCompletion(prepared.lease,prepared.params,signal))events.push(event);
    assert.equal(a.content,events[0].content);assert(a.content.trim());assert.equal(events.at(-1).type,"done");
    await assert.rejects(()=>complete(prepared.lease,{...prepared.params,temperature:1},signal));
    await assert.rejects(()=>complete(prepared.lease,prepared.params,AbortSignal.abort()));
    const record={host:process.env.COMPUTERNAME,at:new Date().toISOString(),query,answer:a,settings:prepared.lease.atlas,stream:events,sha:model.sha256,synthetic:true};
    writeFileSync(resolve("research/atlas/results",record.host,"integration.json"), JSON.stringify(record));
    console.log("ATLAS integration",a.content,a.usage);
  }finally{prepared.lease.release()}
}finally{await env.cleanup()}

