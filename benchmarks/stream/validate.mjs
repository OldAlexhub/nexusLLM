// Correctness smoke check, not a speedup benchmark. Uses local weights and never downloads models.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { environment, storageInfo, preflight, startSampler } from "../lib/system.mjs";
import { compareLogits } from "../trace/verify.mjs";

const args=process.argv.slice(2);
const opt=(name,fallback)=>args.includes(`--${name}`)?args[args.indexOf(`--${name}`)+1]:fallback;
const bin=resolve(opt("bin",".nxllm-dev/build/engine-msvc/bin"));
const baselineBin=resolve(opt("baseline-bin",bin));
const model=resolve(opt("model",".nxllm-dev/models/olmoe-1b-7b-0924-instruct-q4_k_m.gguf"));
const sha=opt("model-sha256","8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f");
const cache=Number(opt("cache-mib","512")),gen=Number(opt("gen","2")),policy=opt("policy","lru");
const compareOrder=args.includes("--compare-order"),repeats=Number(opt("repeats","1"));
const compareAsync=args.includes("--compare-async"),ioDepth=Number(opt("io-depth",compareAsync ? "2" : "0")),readOrder=opt("read-order","expert");
if(![0,1,2,4].includes(ioDepth)||!["expert","file"].includes(readOrder)||(compareAsync&&ioDepth===0))throw new Error("Invalid read-order or io-depth (0 sync, 1/2/4 overlapped); compare-async needs depth > 0");
const adaptiveReserve=Number(opt("adaptive-reserve-mib","0"));
if(!Number.isInteger(adaptiveReserve)||(adaptiveReserve!==0&&(adaptiveReserve<4096||adaptiveReserve>16384)))throw new Error("Adaptive reserve must be 0 or 4096..16384 MiB");
const readyWaitSeconds=Number(opt("ready-wait-seconds","0"));
if(!Number.isInteger(readyWaitSeconds)||readyWaitSeconds<0||readyWaitSeconds>120)throw new Error("Readiness wait must be 0..120 seconds; all original resource guards remain enforced");
const promptPath=opt("prompt-file",null);
const prompt=promptPath ? readFileSync(resolve(promptPath),"utf8") : "<|endoftext|><|user|>\nSay hello.\n<|assistant|>\n";
if(!Number.isInteger(cache)||cache<64||cache>16384||!Number.isInteger(gen)||gen<1||gen>32||!["lru","lfu"].includes(policy)||!Number.isInteger(repeats)||repeats<1||repeats>3||!prompt.length||Buffer.byteLength(prompt)>65536)throw new Error("Invalid cache/generation/policy/repetition/prompt limits");
const label=new Date().toISOString().replace(/[:.]/g,"-")+"-e4-stream-smoke";
const out=resolve(".nxllm-dev/stream-validation",label);
mkdirSync(out,{recursive:true});
const reportPath=resolve("benchmarks/results",`${label}.json`);
const size=statSync(model).size;
const requiredBytes=size+Math.min(size,cache*1024**2)+1.5*1024**3;
const report={status:"started",scope:"correctness smoke only; startup prefetch and OS cache are not isolated; no upstream speedup or total-memory claim",environment:environment({ storage: storageInfo(model),model:basename(model),modelBytes:size}),binaryDirectories:{stream:bin,baseline:baselineBin},cacheMiB:cache,policy,gen,repeats,compareOrder,compareAsync,ioDepth,readOrder,adaptiveReserveMiB:adaptiveReserve,prompt,promptSha256:createHash("sha256").update(prompt).digest("hex"),runs:[],artifacts:{}};
const checkpoint=()=>writeFileSync(reportPath,JSON.stringify(report,null,2)+"\n");
report.readyWaitSeconds=readyWaitSeconds;
report.readinessChecks=[];
report.harnessSha256=createHash("sha256").update(readFileSync(new URL(import.meta.url))).digest("hex");
checkpoint();
async function ready(name) {
  const deadline=Date.now()+readyWaitSeconds*1000;
  while(true) {
    const pf=preflight({requiredBytes,diskPath:dirname(model)});
    report.readinessChecks.push({name,at:new Date().toISOString(),...pf});checkpoint();
    if(pf.ok || Date.now()+10000>deadline || pf.problems.some(p=>p.startsWith("invalid")||p.startsWith("free disk")))return pf;
    console.log(`Waiting for unchanged resource guards before ${name}: ${pf.problems.join("; ")}`);
    await new Promise(resolve=>setTimeout(resolve,10000));
  }
}
async function run(name,exe,extra,runtimeBin=bin) {
  const pf=await ready(name);
  if(!pf.ok)throw new Error(`Preflight refused ${name}: ${pf.problems.join("; ")}`);
  console.log(`Starting ${name}; available ${(pf.memory.availableBytes/1024**3).toFixed(2)} GiB, CPU ${pf.cpuBusyPercent.toFixed(1)}%.`);
  const verification=join(out,`${name}.nxlg`);
  const command=["-m",model,"--prompt-file",join(out,"prompt.txt"),"--verify-out",verification,"-n",String(gen),"-t","4","-c","4096","-b","32","-ub","32","--no-repack","-ngl","0",...extra];
  const child=spawn(join(runtimeBin,exe),command,{windowsHide:true,stdio:["ignore","pipe","pipe"]});
  let stdout="",stderr="",aborted="";
  child.stdout.on("data",data=>stdout=(stdout+data).slice(-65536));
  child.stderr.on("data",data=>stderr=(stderr+data).slice(-262144));
  const timer=setTimeout(()=>{aborted="eight-minute run deadline";child.kill();},480000);
  const sampler=startSampler({pid:child.pid,onAbort:reason=>{aborted=reason;child.kill();}});
  let code=null,spawnError=null,resources;
  try { code=await new Promise((done,reject)=>{child.once("error",reject);child.once("close",done);}); }
  catch(error) { spawnError=error.message; }
  finally { clearTimeout(timer);resources=await sampler.stop(); }
  writeFileSync(join(out,`${name}.stderr.log`),stderr);
  writeFileSync(join(out,`${name}.stdout.log`),stdout);
  const line=stdout.split(/\r?\n/).findLast(line=>line.startsWith("{"));
  let summary;
  try {summary=line?JSON.parse(line):null;}catch{summary=null;}
  const result={name,code,aborted,spawnError,preflight:pf,summary,resources};
  report.runs.push(result);checkpoint();
  if(code!==0||aborted||summary?.gen_tokens!==gen||!summary.text_bytes||!existsSync(verification))
    throw new Error(`${name} did not complete: ${spawnError||aborted||stderr.slice(-1800)}`);
  if(name.startsWith("stream")) {
    if(summary.total.peak_committed_bytes>cache*1024**2)throw new Error("Expert cache exceeded its byte bound");
    if(summary.total.bounce_bytes>128*1024**2 || summary.total.peak_outstanding_reads>Math.max(1,summary.io_depth))throw new Error("Staging memory or I/O queue exceeded its bound");
    if(summary.io_depth!==Number(extra[extra.indexOf("--io-depth")+1]))throw new Error("Reader did not use requested I/O depth");
  }
  console.log(`${name} completed; decode ${summary.decode_tps.toFixed(3)} tok/s (smoke timing only).`);
  return readFileSync(verification);
}
try {
  report.preflight=await ready("initial");
  if(!report.preflight.ok)throw new Error(`Preflight refused: ${report.preflight.problems.join("; ")}`);
  const hash=createHash("sha256");
  for await(const part of createReadStream(model))hash.update(part);
  report.modelSha256=hash.digest("hex");
  if(report.modelSha256!==sha)throw new Error("Model checksum mismatch");
  for(const [directory,files] of [[bin,["nexus-stream.exe","llama.dll","llama-common.dll","ggml-base.dll","ggml-cpu-alderlake.dll"]],[baselineBin,["nexus-trace-e2v3-recorded.exe","llama.dll","llama-common.dll","ggml-base.dll","ggml-cpu-alderlake.dll"]]])
    for(const file of files) report.artifacts[`${directory}/${file}`]=createHash("sha256").update(readFileSync(join(directory,file))).digest("hex");
  writeFileSync(join(out,"prompt.txt"),prompt);
  checkpoint();
  const upstream=await run("upstream","nexus-trace-e2v3-recorded.exe",["--no-trace"],baselineBin);
  const reference=await run("reference","nexus-stream.exe",["--cache-mib","0"]);
  report.referenceCorrectness=compareLogits(upstream,reference,gen);checkpoint();
  if(!report.referenceCorrectness.pass)throw new Error("Reference initialization changed tokens or logits");
  report.comparisons=[];
  for(let repeat=0;repeat<repeats;repeat++) {
    const orders=compareOrder ? ["expert","file"] : [readOrder];
    const depths=compareAsync ? [0,ioDepth] : [ioDepth];
    const configurations=orders.flatMap(order=>depths.map(depth=>({order,depth})));
    if(repeat%2)configurations.reverse();
    for(const {order,depth} of configurations) {
      const name=`stream-${order}-d${depth}-r${repeat}`;
      const streamed=await run(name,"nexus-stream.exe",["--cache-mib",String(cache),"--policy",policy,"--read-order",order,"--io-depth",String(depth),"--adaptive-reserve-mib",String(adaptiveReserve)]);
      const correctness=compareLogits(upstream,streamed,gen);
      report.comparisons.push({name,correctness});report.streamCorrectness=correctness;checkpoint();
      if(!correctness.pass)throw new Error(`${name} changed tokens or logits`);
    }
  }
  report.status="passed correctness smoke";
} catch(error) {
  report.status="incomplete";report.error=error.message;process.exitCode=1;
} finally {
  report.finishedAt=new Date().toISOString();checkpoint();
  console.log(JSON.stringify({report:reportPath,status:report.status,error:report.error,correctness:report.streamCorrectness}));
}
