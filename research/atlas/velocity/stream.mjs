// Request-local tap for Studio's existing event envelopes. Never persist text, IDs or raw events.
export function observe(snapshot,enabled=false){
 const safe=()=>({backend:'stock',decision:'fallback'});
 if(!enabled)return ()=>safe();
 let first=null,closed=false,previous=0;
 const minBudget=6060564480;
 return function event(packet,elapsedMs,sidecar=null){
  if(!packet||typeof packet.event!=='string'){closed=true;return safe()}
  const {event,data}=packet;
  if(closed||!Number.isFinite(elapsedMs)||elapsedMs<previous){closed=true;return safe()}
  previous=elapsedMs;
  if(event==='error'||(event==='delta'&&typeof data?.text!=='string')){closed=true;return safe()}
  if(event==='delta'&&typeof data?.text==='string'&&data.text.length&&first===null)first=elapsedMs;
  if(event!=='done')return null;
  closed=true;
  const stats=data?.stats;
  if(data?.status!=='complete'||!stats||first===null||!Number.isFinite(stats.latencyMs)||
    stats.latencyMs<=0 || !Number.isFinite(stats.ttftMs) || stats.ttftMs<0 || stats.ttftMs>stats.latencyMs || elapsedMs<=0||snapshot?.host!=='SERVER-OAH'||snapshot?.verified!==true||
    snapshot.healthy!==true||snapshot.watchdog!==true||!Number.isFinite(snapshot.available)||
    snapshot.available<6806669721+minBudget||!Number.isFinite(snapshot.commitHeadroom)||
    snapshot.commitHeadroom<minBudget||snapshot.pin!=='d30403ae9877cb261487ff5153df573a3bbaf7497227e35bf4de14f309aa062d')return safe();
  const trace={backend:'stock',decision:'diagnostics only',firstDeltaMs:first,wallMs:elapsedMs,
   engineMs:stats.latencyMs,reportedFirstMs:Number.isFinite(stats.ttftMs)?stats.ttftMs:null,
   useful:null,quality:snapshot.qualityPassed===true?'checked':'unverified'};
  // A text delta may contain several tokens. Only a native, request-scoped trace supplies exact timing.
  if(sidecar?.pin===snapshot.pin&&sidecar.scope===snapshot.scope&&snapshot.scope&&sidecar.validated===true){
   const times=sidecar.contentMs;
   if(typeof sidecar.started!=='boolean'||!Array.isArray(times)||!times.length||times.length>1024||
    !times.every((x,i)=>Number.isFinite(x)&&x>=0&&x<=elapsedMs&&(!i||x>=times[i-1])))return safe();
   const gaps=times.slice(1).map((x,i)=>x-times[i]).sort((a,b)=>a-b);
   trace.useful={count:times.length,firstMs:times[0],p95Ms:gaps[Math.ceil(.95*gaps.length)-1]??null,
    tps:times.at(-1)>times[0]?1000*gaps.length/(times.at(-1)-times[0]):null,
    startup:sidecar.started===true?'new worker':'warm worker'};
  }
  return trace;
 };
}


