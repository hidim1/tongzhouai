import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createMembraneAgent,publicMembraneAgent,membraneFailure} from '../server/membrane-agent.mjs';
import {publicAssistantJob,assistantOutputSchema,assistantResult} from '../server/preview-search.mjs';

const schema={type:'object',properties:{answer:{type:'string'}},required:['answer'],additionalProperties:false};
const result={answer:'按实际证据核对，缺项仍待确认。'};
const value=r=>JSON.parse(r.contentItems[0].text);
const plan={steps:[{title:'读取与核对',criterion:'实际读取资料，程序校验通过'}]};
function fixture(native,{id='job-test',status='running'}={}) {
  const job={id,projectId:'project-a',type:'bom-audit',status,files:[]};
  const db={jobs:[job]};let saved=0;
  const runner=createMembraneAgent({db,save:()=>saved++,askAI:native});
  return {job,db,run:(options={},task='只核对本项目资料。')=>runner.run(id+'-view-1',task,schema,[],undefined,'low',options),saved:()=>saved};
}
async function prepare(options) {
  const tools=options.tools;
  let page=0;
  do {page=value(await tools.execute('membrane_read_task',{page},'page-'+page)).nextPage;} while(page!==null);
  await tools.execute('membrane_plan',plan,'plan');
}
async function approve(options,candidate=result) {
  const r=value(await options.tools.execute('membrane_validate_result',{candidate},'validate'));
  assert.equal(r.valid,true,JSON.stringify(r));return candidate;
}

test('native Agent receives tools, uses pagination and plan, and cannot deliver before validation',async()=>{
  let count=0;
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    count++;assert.equal(o.completeOnFinal,true);assert.equal(o.allowWebSearch,false);assert.equal(effort,'medium');
    assert.equal(o.responseRetry,1);assert.equal(o.formatRetry,1);
    const names=o.tools.definitions.map(t=>t.name);
    for(const name of ['membrane_read_task','membrane_plan','membrane_calculate','membrane_validate_result','membrane_pump_duty','membrane_loop_estimate'])assert(names.includes(name));
    assert.equal(new Set(names).size,names.length);
    assert.match(o.deliveryInstructions,/工具错误/);
    await prepare(o);
    const loop=value(await o.tools.execute('membrane_loop_estimate',{material:'304',pressure:'PN16',size:'DN80',shells:5,valves:1},'loop'));
    assert.equal(loop.clamps,20);assert.equal(loop.flanges,10);
    await o.tools.execute('membrane_calculate',{expression:'0.1+0.2'},'math');
    return approve(o);
  });
  assert.deepEqual(await f.run({},'资料'.repeat(7000)),result);
  assert.equal(count,1); // One native turn can contain many real tool exchanges.
  assert.equal(publicMembraneAgent(f.job).toolCalls,6);
  assert(f.saved()>3);
});

test('a one-shot final without evidence is rejected, next turn resumes same thread and finishes',async()=>{
  const calls=[];
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    calls.push(o);
    if(calls.length===1){o.onConversation({threadId:'native-task',cwd:o.conversation.cwd,toolsSignature:'v1'});return result;}
    assert.equal(o.conversation.threadId,'native-task');assert.match(prompt,/上一轮不能交付/);
    await prepare(o);return approve(o);
  });
  assert.deepEqual(await f.run(),result);assert.equal(calls.length,2);
  assert.equal(f.job.checkpoint.membraneAgent.runs[0].rounds,2);
});

test('program validation feeds back within a tool loop; corrected candidate is rechecked',async()=>{
  let validations=0;
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    await prepare(o);
    const rejected=value(await o.tools.execute('membrane_validate_result',{candidate:{answer:'虚构来源'}},'bad'));
    assert.equal(rejected.valid,false);assert.match(rejected.issues.join(),/不存在/);
    return approve(o);
  });
  assert.deepEqual(await f.run({agentValidate:r=>{validations++;if(r.answer==='虚构来源')throw Error('引用的资料不存在');}}),result);
  assert.equal(validations,3); // rejected, approved, final delivery checked again
});

test('failed domain tool gives an actionable error to model, does not count as read, and can be retried',async()=>{
  let attempts=0;
  const domain={definitions:[{name:'read_scale',inputSchema:{type:'object',properties:{},additionalProperties:false}}],execute:async()=>{
    if(++attempts===1)throw Error('规模表当前版本不一致');return {success:true,contentItems:[{type:'inputText',text:'{"rows":[]}'}]};
  }};
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    await prepare(o);
    const failed=await o.tools.execute('read_scale',{},'read-bad');assert.equal(failed.success,false);assert.match(failed.contentItems[0].text,/版本不一致/);
    const rejected=value(await o.tools.execute('membrane_validate_result',{candidate:result},'before-read'));assert.equal(rejected.valid,false);
    assert(rejected.issues.some(i=>i.includes('实际读取回执')));
    await o.tools.execute('read_scale',{},'read-ok');return approve(o);
  });
  await f.run({tools:domain});assert.equal(attempts,2);
  assert.equal(f.job.checkpoint.membraneAgent.runs[0].receipts.filter(r=>r.name==='read_scale'&&r.success).length,1);
});

test('bad validation tool arguments can be corrected without permanently poisoning the run',async()=>{
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    await prepare(o);
    assert.equal((await o.tools.execute('membrane_validate_result',{candidate:{answer:5}},'wrong')).success,false);
    return approve(o);
  });
  await f.run();
});

test('missing domain reads, partial input and changed final answer cannot be falsely marked complete',async()=>{
  for(const mode of ['no-domain-read','partial-task','changed-final']){
    let calls=0;
    const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
      calls++;
      if(mode==='partial-task'){
        await o.tools.execute('membrane_read_task',{page:0},'page');await o.tools.execute('membrane_plan',plan,'plan');
      }else await prepare(o);
      await o.tools.execute('membrane_validate_result',{candidate:result},'validate');
      return mode==='changed-final'?{answer:'未经校验的其他结果'}:result;
    });
    const options=mode==='no-domain-read'?{tools:{definitions:[{name:'read_view',inputSchema:{type:'object',properties:{}}}],execute:async()=>{throw Error('不应调用');}}}:{};
    await assert.rejects(f.run(options,mode==='partial-task'?'x'.repeat(13000):'task'),{code:'MEMBRANE_VALIDATION_FAILED'});
    assert.equal(calls,3);assert.equal(f.job.errorCode,'MEMBRANE_VALIDATION_FAILED');
  }
});

test('auth, quota, disconnection and timeout are reported immediately, never retried as a success',async()=>{
  for(const [error,code] of [
    [Error('请在设置中保存 Mikoto API 密钥'),'MEMBRANE_AUTH_REQUIRED'],
    [Error('429 rate limit'),'MEMBRANE_QUOTA'],
    [Error('stream disconnected before response.completed'),'MEMBRANE_CONNECTION_FAILED'],
    [Object.assign(Error('超时'),{code:'AI_TASK_TIMEOUT'}),'MEMBRANE_TIMEOUT'],
  ]){
    let calls=0;const f=fixture(async()=>{calls++;throw error;});
    await assert.rejects(f.run(),{code});assert.equal(calls,1);
    const dto=publicAssistantJob(f.job);assert.equal(dto.errorCode,code);assert.equal(dto.membraneAgent.status,'failed');
    assert.doesNotMatch(JSON.stringify(dto),/Mikoto|API|checkpoint|diagnostic/);
  }
});

test('cancellation invalidates tools, suppresses late final delivery and prevents a second turn',async()=>{
  let retained,calls=0;const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    calls++;retained=o.tools;await prepare(o);f.job.status='cancelled';return result;
  });
  await assert.rejects(f.run(),{code:'MEMBRANE_CANCELLED'});
  await assert.rejects(retained.execute('membrane_read_task',{page:0},'late'),{code:'MEMBRANE_CANCELLED'});assert.equal(calls,1);
});

test('private checkpoints survive saving but are absent from public status including raw errors',async()=>{
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    o.onConversation({threadId:'secret-thread',cwd:o.conversation.cwd});await prepare(o);return approve(o);
  });
  await f.run({},'sensitive-source');f.job.status='completed';
  const dto=publicAssistantJob(f.job);
  assert(dto.membraneAgent);assert.doesNotMatch(JSON.stringify(dto),/secret-thread|sensitive-source|threadId|cwd|receipts|checkpoint/);
  assert.match(JSON.stringify(f.job.checkpoint),/secret-thread/);
  assert.equal(dto.membraneAgent.status,'completed');
});

test('each task invocation has isolated source scope; orphan and concurrent jobs are rejected',async()=>{
  const cwd=[];let release;
  const waiting=new Promise(r=>release=r);
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{cwd.push(o.conversation.cwd);await waiting;await prepare(o);return approve(o);});
  const pending=f.run();await assert.rejects(f.run(),{code:'MEMBRANE_TASK_BUSY'});release();await pending;await f.run();
  assert.notEqual(cwd[0],cwd[1]);
  const orphan=createMembraneAgent({db:{jobs:[]},save:()=>{},askAI:()=>assert.fail('no native call')});
  await assert.rejects(orphan.run('absent','task',schema),{code:'MEMBRANE_TASK_MISSING'});
});

test('native format failure keeps session and repairs with tools instead of falling back to a one-shot call',async()=>{
  let calls=0;
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    if(++calls===1){o.onConversation({threadId:'same-thread',cwd:o.conversation.cwd});o.onResultText('bad-draft');throw Object.assign(Error('JSON'),{code:'AI_RESULT_FORMAT'});}
    assert.match(prompt,/bad-draft/);assert.equal(o.conversation.threadId,'same-thread');await prepare(o);return approve(o);
  });
  await f.run();assert.equal(calls,2);
});

test('controlled arithmetic does not execute code and error messages redact credentials and paths',async()=>{
  const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
    await prepare(o);
    assert.equal((await o.tools.execute('membrane_calculate',{expression:'process.exit()'},'unsafe')).success,false);
    const answer=value(await o.tools.execute('membrane_calculate',{expression:'0.1+0.2'},'safe'));assert.equal(answer.value,0.3);
    return approve(o);
  });
  await f.run();assert.doesNotMatch(membraneFailure(Error('ENOENT /Users/private/key sk-secretsecret')).message,/Users|secret/);
});


test('restart marks budget work interrupted without replay and exposes a specific error',async()=>{
  const {recoverInterruptedTasks}=await import('../server/assistant-startup.mjs');
  const job={id:'restart',projectId:'p',status:'running',type:'bom-audit',checkpoint:{membraneAgent:{runs:[{status:'running',events:[]}]}}};
  recoverInterruptedTasks({sessions:[],jobs:[job],images:[]});
  assert.equal(job.status,'failed');assert.equal(job.errorCode,'MEMBRANE_INTERRUPTED');
  assert.match(publicAssistantJob(job).membraneAgent.error,/从对应步骤重新发起/);
});

test('tool budget stops runaway execution rather than allowing a false completion',async()=>{
  let stopped=0;
  const job={id:'bounded',projectId:'p',status:'running',type:'bom-audit'};
  const agent=createMembraneAgent({db:{jobs:[job]},save:()=>{},cancelAI:async()=>{stopped++;},askAI:async(id,prompt,s,images,progress,effort,o)=>{
    for(let n=0;n<81;n++)await o.tools.execute('membrane_read_task',{page:0},'call-'+n);
    return result;
  }});
  await assert.rejects(agent.run(job.id,'task',schema),{code:'MEMBRANE_TOOL_LIMIT'});
  assert.equal(stopped,1);
});

test('绘图判定限定本版三项工程证据，保留读取、校验及逐次耗时',async()=>{
 const names=['read_project_tables','read_cad_design_reference','read_engineering_audit'];
 const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
  assert.match(o.deliveryInstructions,/沿用本版选型/);
  assert.doesNotMatch(o.deliveryInstructions,/调用泵曲线/);
  assert.deepEqual(o.tools.definitions.map(x=>x.name).sort(),[...names,'membrane_read_task','membrane_plan','membrane_validate_result','membrane_calculate'].sort());
  await prepare(o);
  assert.equal(value(await o.tools.execute('membrane_validate_result',{candidate:result},'early')).valid,false);
  for(const name of names)await o.tools.execute(name,{},name);
  return approve(o);
 });
 const tools={definitions:names.map(name=>({name,inputSchema:{type:'object',properties:{},additionalProperties:false}})),execute:async()=>({success:true,contentItems:[{type:'inputText',text:'{}'}]})};
 assert.deepEqual(await f.run({evidenceScope:'drawing-plan',tools}),result);
 const receipts=f.job.checkpoint.membraneAgent.runs[0].receipts;
 assert.equal(receipts.length,7);
 assert(receipts.every(r=>Number.isFinite(r.elapsedMs)&&r.elapsedMs>=0));
});

test('研发检索向模型明确查询长度，并在执行时拒绝空白和超长查询',async t=>{
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
 const {KnowledgeStore}=await import('../server/knowledge-store.mjs');
 const {researchTools}=await import('../server/membrane-research-tools.mjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'research-limit-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 new KnowledgeStore({dataDir:dir}).close();
 const tools=researchTools(dir),q=tools.definitions.find(t=>t.name==='membrane_research').inputSchema.properties.query;
 assert.equal(q.minLength,1);assert.equal(q.maxLength,240);
 for(const query of ['  ','膜'.repeat(241)])assert.throws(()=>tools.execute('membrane_research',{query}),/240/);
 assert.deepEqual(tools.execute('membrane_research',{query:'膜'.repeat(240)}).sources,[]);
});

test('投标工具指出结构错误位置，拒绝无效输入且不回显陌生键或正文，修正后才交付',async()=>{
 const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
 const str={type:'string'},strings={type:'array',items:str};
 const format=obj({summary:str,sections:{type:'array',minItems:1,items:obj({title:str,body:str,fileIds:strings})},issues:strings});
 const section={title:'供货范围',body:'待确认',fileIds:[]},good={summary:'技术响应',sections:[section,section],issues:[]};
 const job={id:'format',projectId:'isolated',type:'scheme-documents',status:'running',files:[]};
 const secret='勿回显的项目原文';
 const agent=createMembraneAgent({specialty:'招投标',db:{jobs:[job]},save(){},askAI:async(id,prompt,s,images,progress,effort,o)=>{
  await prepare(o);
  const bad=[
   [good,/缺少必填字段 参数\.candidate/],
   [{candidate:JSON.stringify(good)},/candidate 应为 object/],
   [{candidate:{...good,sections:[]}},/sections 至少需要 1 项/],
   [{candidate:{...good,sections:[section,{title:'标题',body:secret}]}},/sections\[1\]\.fileIds/],
   [{candidate:{...good,sections:[section,{...section,fileIds:[secret,2]}]}},/sections\[1\]\.fileIds\[1\] 应为 string/],
   [{candidate:{...good,[secret]:secret}},/第 4 个字段未定义/]
  ];
  for(const [args,pattern]of bad){
   const r=await o.tools.execute('membrane_validate_result',args,'invalid');
   assert.equal(r.success,false);assert.match(value(r).error,pattern);assert.ok(!JSON.stringify(r).includes(secret));
  }
  return approve(o,good);
 }});
 assert.deepEqual(await agent.run(job.id,'隔离投标结构回归',format),good);
 const r=job.checkpoint.membraneAgent.runs[0];
 assert.equal(r.receipts.filter(x=>!x.success).length,6);assert.ok(!JSON.stringify(r.receipts).includes(secret));assert.ok(r.validation.valid);
});

test('枚举、数值范围及可空字段的错误指向定义，错误调用不能沿用上次通过的交付',async()=>{
 const spec={type:'object',properties:{flag:{type:'string',enum:['ok']},count:{anyOf:[{type:'integer',minimum:1,maximum:4},{type:'null'}]}},required:['flag','count'],additionalProperties:false};
 const valid={flag:'ok',count:null},job={id:'limit',projectId:'isolated',type:'bom-audit',status:'running',files:[]};let turns=0;
 const agent=createMembraneAgent({db:{jobs:[job]},save(){},askAI:async(id,prompt,s,images,progress,effort,o)=>{
  if(++turns===1){
   await prepare(o);await approve(o,valid);
   for(const [candidate,re] of [[{...valid,flag:'other'},/flag.*枚举/],[{...valid,count:0},/count.*不得小于 1/],[{...valid,count:5},/count.*不得大于 4/]]){
    const r=await o.tools.execute('membrane_validate_result',{candidate},'bad');assert.equal(r.success,false);assert.match(value(r).error,re);
   }
   return valid;
  }
  assert.match(prompt,/count.*不得大于 4/);return approve(o,valid);
 }});
 assert.deepEqual(await agent.run(job.id,'校验失败必须修正',spec),valid);assert.equal(turns,2);
});

test('共用泵按同一曲线核对两个单泵工况，避免单点截断漏项，保留来源与待确认边界',async()=>{
 const f=fixture(async(id,prompt,s,images,progress,effort,o)=>{
  await prepare(o);
  const point={flow:60,head:30,pressure:0,connection:''};
  const call=async(name,args,tag)=>value(await o.tools.execute(name,args,tag));
  const one=await call('membrane_pump_duty',point,'production');
  assert.equal(one.scope,'single-point');assert(one.candidates.some(c=>c.model==='CDMF125-1'));
  const both=await call('membrane_pump_shared_duty',{...point,cipFlow:60,cipHead:40},'same');
  assert.equal(both.scope,'production-and-cip');assert.equal(both.engineeringApproved,false);
  assert.deepEqual(both.candidates.map(c=>c.headAtDuty),[43,43.5,50]);
  for(const c of both.candidates)assert.deepEqual(c.dutyChecks.map(({mode,q,head,availableHead})=>[mode,q,head,availableHead]),[
   ['production',60,30,c.headAtDuty],['cip',60,40,c.headAtDuty]
  ]);
  const split=await call('membrane_pump_shared_duty',{...point,cipFlow:40,cipHead:42},'different');
  assert.equal(split.candidates.length,3);
  assert(split.candidates.some(c=>c.model==='CDMF65-2-1'&&c.headAtDuty===36&&c.dutyChecks[1].availableHead===44));
  for(const c of split.candidates){
   assert(c.sourcePage&&c.sourceSha256.length===64);assert.equal(c.pressureStatus,'pending');
   assert.deepEqual(c.dutyChecks[0],{mode:'production',q:60,head:30,availableHead:c.headAtDuty});
   assert(c.headAtDuty>=30&&c.dutyChecks[1].q===40&&c.dutyChecks[1].availableHead>=42);
  }
  const outside=await call('membrane_pump_shared_duty',{...point,cipFlow:9999,cipHead:30},'outside');
  assert.deepEqual(outside.candidates,[]);
  return approve(o);
 });
 assert.deepEqual(await f.run(),result);
});
test('双点曲线工具拒绝缺失、非正及无效运行点，不回退单点',async()=>{
 const {researchTools}=await import('../server/membrane-research-tools.mjs');
 const t=researchTools(fileURLToPath(new URL('./fixtures/',import.meta.url)));
 const point={flow:60,head:30,pressure:0,connection:'',cipFlow:40,cipHead:42};
 for(const change of [{cipHead:null},{cipFlow:undefined},{flow:-1},{head:0},{pressure:-1},{cipHead:Infinity}]){
  const r=t.execute('membrane_pump_shared_duty',{...point,...change});assert.deepEqual(r.candidates,[]);assert.equal(r.engineeringApproved,false);
 }
});

for(const specialty of ['膜预算','招投标'])test(specialty+'区分校验字段与最终来源，嵌套依据原样交付',async()=>{
 const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
 const shape=object({point:object({sources:{type:'array',items:{type:'string'}}})});
 const business={point:{sources:['手册第25页']}},wire={...business,sources:[]};
 const job={id:'split',projectId:'qa',type:specialty==='招投标'?'scheme-documents':'bom-audit',status:'running',files:[]};
 const agent=createMembraneAgent({specialty,db:{jobs:[job]},save(){},askAI:async(id,prompt,s,images,progress,effort,o)=>{
  await prepare(o);
  const tool=o.tools.definitions.find(t=>t.name==='membrane_validate_result');
  assert.match(tool.description,/顶层 sources/);assert.match(o.deliveryInstructions,/嵌套来源/);
  assert.deepEqual(tool.inputSchema.properties.candidate,s);
  assert(assistantOutputSchema(s).required.includes('sources'));
  const bad=await o.tools.execute(tool.name,{candidate:wire},'extra');
  assert.equal(bad.success,false);assert.match(value(bad).error,/从 candidate 顶层移除 sources/);
  await approve(o,business);
  const parsed=assistantResult(JSON.stringify(wire),s,v=>v);
  assert.deepEqual(parsed.sources,[]);return parsed.output;
 }});
 assert.deepEqual(await agent.run(job.id,'核验来源格式',shape),business);
});

test('同版图数量核对只开放本轮证据，仍需真实读取与校验',async()=>{
 const f=fixture(async(_id,_prompt,_s,_i,_p,_e,o)=>{
  assert.match(o.deliveryInstructions,/不重复取图/);
  assert(!o.tools.definitions.some(t=>t.name==='membrane_research'||t.name==='membrane_pump_duty'));
  await prepare(o);
  const invalid=value(await o.tools.execute('membrane_validate_result',{candidate:result},'early'));
  assert(!invalid.valid);assert.match(invalid.issues.join(' '),/read_view/);
  await o.tools.execute('read_view',{},'v');await o.tools.execute('read_scale',{},'s');
  return approve(o);
 });
 const tools={definitions:['read_view','read_scale'].map(name=>({name,description:name,inputSchema:{type:'object',properties:{},required:[],additionalProperties:false}})),execute:async()=>({success:true,contentItems:[{type:'inputText',text:'{}'}]})};
 assert.deepEqual(await f.run({tools,evidenceScope:'native-quantity'}),result);
});
