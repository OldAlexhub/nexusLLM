import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hostname} from 'node:os';
import {observe} from './stream.mjs';
assert.equal(hostname().toUpperCase(),'SERVER-OAH');
const route=readFileSync('../../../apps/server/src/modules/chat/index.ts','utf8');
for(const text of ['event: "delta"','event: "done"','ttftMs: ttft','latencyMs: Date.now() - started','status === "complete"'])assert.ok(route.includes(text));
const traces=JSON.parse(readFileSync('public-traces.json','utf8'));
let checked=0;
for(const t of traces){
 const scope=Symbol(),s={scope,pin:t.pin,host:'SERVER-OAH',available:16e9,commitHeadroom:9e9,healthy:true,watchdog:true,verified:true};
 const delta={event:'delta',data:{text:'private test content'}};
 const done={event:'done',data:{status:'complete',stats:{latencyMs:t.wall,ttftMs:t.contentMs[0]}}};
 const fn=observe(s,true);assert.equal(fn(delta,t.contentMs[0]),null);
 const r=fn(done,t.wall,{...t,scope,validated:true});
 assert.equal(r.useful.count,t.contentMs.length);assert.equal(r.quality,'unverified');
 assert.equal(r.backend,'stock');assert.ok(!JSON.stringify(r).includes('private'));
 assert.equal(fn(done,t.wall).decision,'fallback');
 for(const bad of [{pin:'other'},{healthy:false},{available:NaN},{commitHeadroom:0},{verified:false},{watchdog:false}]){
  const f=observe({...s,...bad},true);f(delta,1);assert.equal(f(done,t.wall).decision,'fallback');
 }
 for(const override of [undefined,{...t,validated:true,scope:Symbol()}]){
  const f=observe(s,true);f(delta,1);assert.equal(f(done,t.wall,override).useful,null);
 }
 assert.equal(observe(s)(delta,1).decision,'fallback');checked++;
}
console.log(checked,'request-scoped stream replays passed');
const scope=Symbol();
const snap={host:'SERVER-OAH',pin:traces[0].pin,scope,healthy:true,watchdog:true,verified:true,available:15e9,commitHeadroom:10e9};
const normal={event:'done',data:{status:'complete',stats:{latencyMs:500,ttftMs:100}}};
const open=()=>{const f=observe(snap,true);f({event:'delta',data:{text:'x'}},100);return f};
for(const stats of [null,{}, {latencyMs:500},{ttftMs:100},...[null,NaN,Infinity,undefined,'1',-3,501].map(ttftMs=>({ttftMs,latencyMs:500}))]){
 assert.equal(open()({event:'done',data:{status:'complete',stats}},500).decision,'fallback');
}
for(const event of [null,undefined,{},{event:'delta',data:{text:4}},{event:'error'}])assert.equal(open()(event,120).decision,'fallback');
for(const at of [null,undefined,'500',99,NaN,Infinity])assert.equal(open()(normal,at).decision,'fallback');
for(const times of [null,undefined,{},[],[1,0],[510],[NaN],[false],['x'],[-1],[Infinity]]){
 assert.equal(open()(normal,500,{validated:true,scope,pin:snap.pin,started:true,contentMs:times}).decision,'fallback');
}
console.log('Malformed and absent timing checks passed');
