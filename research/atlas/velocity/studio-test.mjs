import {readFileSync} from 'node:fs';
import {hostname} from 'node:os';
import {stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {reviewer} from './studio.mjs';
assert.equal(hostname().toUpperCase(),'SERVER-OAH');
const prefix=JSON.parse(readFileSync('protocol.json','utf8')).public;
const source=readFileSync('../../../apps/server/src/http/routes/studio-chat.ts','utf8');
const fn=source.slice(source.indexOf('  app.post("/api/studio/conversations/:id/messages"'),source.indexOf('  app.post("/api/studio/feedback"'));
const policy=reviewer();
let handler,result;
const health={authenticated:true,permitted:true,watchdog:true,host:'SERVER-OAH',diskOk:true,identityLocked:true,
pin:'d30403ae9877cb261487ff5153df573a3bbaf7497227e35bf4de14f309aa062d',available:16e9,commitHeadroom:9e9};
const settings={enabled:false,offline:true,batch:32};
const noop=()=>{};
const stub=new Proxy(()=>stub,{get:()=>stub});
const principal={tenantId:'test',userId:'fixture'};
const context={app:{post:(path,f)=>{assert.equal(path,'/api/studio/conversations/:id/messages');handler=f}},
 ctx:{chat:{conversation:()=>({}),studioSend:async function*(req){result=policy(req,health,settings);yield {event:'review',data:result}}}},
 requireStudioHeader:noop,requireUser:()=>principal,requirePerm:noop,parse:(_,x)=>x,z:stub,profileEnum:stub,effortEnum:stub,modeSchema:stub,strategySchema:stub,invocationSchema:stub,
 disconnectSignal:()=>new AbortController(),userCan:()=>false,openSse:()=>({event:noop,end:noop})};
runInNewContext(stripTypeScriptTypes(fn),context,{timeout:2000});
let count=0;
async function test(expected,id='one',content='3+4'){
 result=null;
 await handler({params:{id},body:{content:prefix+content,modelId:'velocity-offline',profile:'experimental',temporary:true,kbIds:[],regenerate:false,spoken:false}}, {});
 assert.deepEqual(result,{backend:expected<0?'stock':'offline-replay',reuse:Math.max(expected,0)});count++;
}
await test(-1);settings.enabled=true;await test(0);await test(32,'one','4+5');
await test(0,'two');await test(0);principal.userId='other';await test(0);principal.tenantId='different';await test(0);
settings.batch=16;await test(-1);settings.batch=32;await test(0);
for(const [key,value] of Object.entries({available:0,commitHeadroom:0,pin:'changed',diskOk:false,watchdog:false,identityLocked:false,host:'other',permitted:false,authenticated:false})){
 const prev=health[key];health[key]=value;await test(-1);health[key]=prev;await test(0);
}
await test(-1,'one','unrelated');await test(0);settings.enabled=false;await test(-1);
console.log(count,'offline route checks passed');

