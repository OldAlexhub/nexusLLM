// Offline post-authorization policy, no model launch or conversation persistence.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const fixture=JSON.parse(readFileSync(new URL('./protocol.json',import.meta.url),'utf8'));
const baseline=Object.freeze({backend:'stock',reuse:0});
const sha=x=>createHash('sha256').update(x).digest('hex');
const model='d30403ae9877cb261487ff5153df573a3bbaf7497227e35bf4de14f309aa062d';
export function reviewer(){
 let key=null;
 return function decide(req,health,settings){
  const deny=()=>{key=null;return baseline};
  if(!settings?.offline || settings.batch!==32 || !settings.enabled || !health?.authenticated || !health.permitted ||
    !health.watchdog || health.host!=='SERVER-OAH'|| !health.diskOk || !health.identityLocked ||
    health.pin!==model || !Number.isFinite(health.available) || health.available<6806669721+6060564480 ||
    !Number.isFinite(health.commitHeadroom)||health.commitHeadroom<6060564480||
    !req?.temporary || req.profile!=='experimental' || req.modelId!=='velocity-offline' ||
    req.memoryAllowed || req.regenerate || req.spoken || req.kbIds?.length || req.agentConfig || req.skill || req.routing || req.allowResearch ||
    !req.tenantId || !req.userId || !req.conversationId || req.signal?.aborted ||
    typeof req.content!=='string'||!req.content.startsWith(fixture.public)||
    !/^[0-9]\+[0-9]$/.test(req.content.slice(fixture.public.length))) return deny();
  const hash=sha(JSON.stringify([req.tenantId,req.userId,req.conversationId,health.pin,settings,fixture.public]));
  const reuse=key===hash?32:0;
  key=hash;
  return Object.freeze({backend:'offline-replay',reuse});
 }
}

