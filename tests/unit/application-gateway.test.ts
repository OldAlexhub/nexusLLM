import { afterEach, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { testContext } from '../helpers';
import { buildServer } from '../../apps/server/src/http/server';
import { Projects } from '../../apps/server/src/modules/projects';
const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => { vi.restoreAllMocks(); for (const fn of cleanups.splice(0).reverse()) await fn(); });
async function fixture() {
  const env = await testContext(); cleanups.push(env.cleanup);
  const { ctx } = env;
  const user = await ctx.identity.createUser({ username:'application-owner', displayName:'Owner', password:'application fixture password', platformRole:'owner' });
  const tenant = await ctx.tenants.create('Application fixture');
  const projects = new Projects(ctx);
  const p = await projects.create(tenant.id, user.id, { name:'Application fixture', description:'Personal organization and conversations.', templateId:'general', });
  await ctx.agents.update(tenant.id, p.agent!.id, { config:{ memory:'customer', boundaries: { ...p.agent!.draft.boundaries!, mode:'general', semanticValidation:false, allowedSubjects:[], prohibitedSubjects:['forbiddenfixture'], prohibitedActions:[] } } }, user.id);
  await ctx.agents.publish(tenant.id, p.agent!.id, 'Fixture', user.id);
  const { key } = await ctx.apiKeys.create({ tenantId:tenant.id, name:'Application client', scopes:['agents.invoke'], agentIds:[p.agent!.id], createdBy:user.id });
  const app = await buildServer(ctx); cleanups.push(() => app.close());
  const application = { name:'nexus-life', instructions:'Return requested records for the calling application to validate and save.' };
  const format = { type:'json_schema', json_schema:{name:'fixture', schema:{type:'object',properties:{text:{type:'string'}},required:['text']}} };
  const ask = (content: string, extra: object = {}) => app.inject({ method:'POST',url:`/agents/${p.agent!.slug}/v1/chat/completions`,headers:{authorization:`Bearer ${key}`},payload:{messages:[{role:'user',content}],nexus_application:application,response_format:format,user:'isolated-fixture',...extra} });
  return { ctx, app, ask, application, format, config:await ctx.agents.publishedConfig((await ctx.agents.require(tenant.id,p.agent!.id))), tenant };
}
it('passes real application intent and its schema to inference without Studio shortcuts or memory side effects', async () => {
  const { ctx, ask, application, format } = await fixture();
  let body: any;
  const engine = createServer(async (req, res) => {
    let raw=''; for await (const c of req) raw+=c;
    body=JSON.parse(raw); res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{message:{content:'{"text":"Prepared application work"}'},finish_reason:'stop'}]}));
  });
  await new Promise<void>(resolve => engine.listen(0,'127.0.0.1',resolve));
  cleanups.push(() => new Promise<void>((resolve,reject)=>engine.close(e=>e?reject(e):resolve())));
  const direct=vi.spyOn(ctx.chat,'directReply');
  const memory=vi.spyOn(ctx.memory,'add');
  const prepare=vi.spyOn(ctx.chat,'prepare').mockImplementation(async input => ({
    lease:{baseUrl:`http://127.0.0.1:${(engine.address() as any).port}`,apiKey:'fixture',ctxPerSlot:8192,release(){}},
    model:{name:'fixture'},params:{messages:input.history,maxTokens:100,responseFormat:{type:'json_object'}},citations:[],memories:[],effort:'low',droppedMessages:0,
  } as any));
  for (const query of ['hello','Remember that I study after breakfast.','Remind me to review the checklist tomorrow.']) {
    const result=await ask(query);
    expect(result.statusCode).toBe(200);
    expect(result.json().nexus.application).toBe('nexus-life');
    expect(prepare.mock.lastCall?.[0]).toMatchObject({query,application});
    expect(body.response_format).toEqual(format);
  }
  expect(direct).not.toHaveBeenCalled(); expect(memory).not.toHaveBeenCalled();
});
it('enforces published boundaries before invoking any model in application mode', async () => {
  const {ctx,ask}=await fixture();
  const acquire=vi.spyOn(ctx.engine.pool,'acquire');
  const result=await ask('forbiddenfixture');
  expect(result.statusCode).toBe(403); expect(acquire).not.toHaveBeenCalled();
});
it('requires structured output and rejects mixed application/skill execution', async () => {
  const {ask}=await fixture();
  expect((await ask('hello',{response_format:{type:'text'}})).statusCode).toBe(400);
  expect((await ask('hello',{nexus_skill:{id:'time',input:{operation:'now'}}})).statusCode).toBe(400);
  expect((await ask('hello',{response_format:{type:'json_schema'}})).statusCode).toBe(400);
});

it('keeps the application contract with specialist policy when old conversation history is dropped', async () => {
  const {ctx,tenant,config,application}=await fixture();
  vi.spyOn(ctx.chat,'chooseModel').mockResolvedValue({id:'fixture',name:'fixture',capabilities:[]} as any);
  vi.spyOn(ctx.models,'workerModel').mockReturnValue({} as any);
  vi.spyOn(ctx.engine.pool,'acquire').mockResolvedValue({ctxPerSlot:8192,release(){}} as any);
  vi.spyOn(ctx.knowledge,'search').mockResolvedValue([]);
  const prepared=await ctx.chat.prepare({tenantId:tenant.id,config:config!,application,
    history:[{role:'user',content:'old irrelevant turn '.repeat(5000)},{role:'user',content:'Save my study preference: after breakfast.'}],
    query:'Save my study preference: after breakfast.',memoryAccess:null,maxTokens:1000,signal:AbortSignal.timeout(10000)});
  expect(prepared.params.messages[0]!.content).toContain(application.instructions);
  expect(prepared.params.messages[0]!.content).toContain('forbiddenfixture');
  expect(prepared.params.messages.at(-1)?.content).toContain('after breakfast');
  expect(prepared.droppedMessages).toBeGreaterThan(0);
});
