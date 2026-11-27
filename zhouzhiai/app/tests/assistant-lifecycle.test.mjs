import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssistant} from '../server/preview-assistant.mjs';
import {recoveryInfo} from '../server/assistant-recovery.mjs';
import {requestClarification} from '../server/assistant-clarify.mjs';
import {taskPlan,runTaskLoop} from '../server/assistant-workflow.mjs';
test('明确继续自身恢复任务不会被自己的pendingRecovery挡住，含重启后已排队状态',async()=>{
 for(const persisted of [false,true]){
  const s={id:'own',interactionMode:'chat',files:[],messages:[],pendingRecovery:{jobId:'resume-own',kind:'repair_failed'},queuePaused:true},j={id:'resume-own',sessionId:'own',type:'general',interactionMode:'chat',message:'解释完成率',status:persisted?'queued':'failed',canResume:!persisted,resumeRequested:persisted,fileIds:[],files:[],checkpoint:{version:1,stage:'analysis'}},db={sessions:[s],jobs:[j]};let calls=0;
  const api=createAssistant({db,save(){},fileContext:()=>[],imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,askAI:async()=>{calls++;return{answer:'已继续'};}});
  if(persisted)api.resume(s.id);else api.continue(j.id);for(let i=0;i<30&&j.status!=='completed';i++)await new Promise(r=>setImmediate(r));assert.equal(j.status,'completed');assert.equal(calls,1);assert.equal(s.pendingRecovery,undefined);
 }
});
test('自身恢复放行不跨越另一任务的恢复门槛，也不把普通排队当作明确继续',async()=>{
 for(const kind of ['other','not-explicit']){
  const s={id:'held',interactionMode:'chat',files:[],messages:[],pendingRecovery:{jobId:kind==='other'?'different':'self'},queuePaused:true},j={id:'self',sessionId:'held',type:'general',interactionMode:'chat',message:'解释',status:kind==='other'?'failed':'queued',canResume:true,fileIds:[],files:[],checkpoint:{}},other={id:'different',sessionId:'held',type:'general',interactionMode:'chat',status:'failed'},db={sessions:[s],jobs:kind==='other'?[j,other]:[j]};let calls=0;
  const api=createAssistant({db,save(){},fileContext:()=>[],imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,askAI:async()=>{calls++;return{answer:'不应开始'};}});if(kind==='other')api.continue(j.id);else api.resume(s.id);
  for(let i=0;i<15;i++)await new Promise(r=>setImmediate(r));assert.equal(calls,0);assert.equal(j.status,'queued');assert.equal(s.pendingRecovery.jobId,kind==='other'?'different':'self');
 }
});
const flush=()=>new Promise(r=>setImmediate(r));
const settled=async()=>{for(let i=0;i<5;i++)await flush();};
const verdict=status=>({ready:status==='passed',checks:[{id:'request',status,reason:status==='passed'?'要求已覆盖':'缺少业务口径'}]});
test('取消清理未结束就恢复队列，清理后仍继续；未恢复时不能自动越过暂停',async()=>{
 for(const resumeEarly of [true,false]){
  const s={id:'s',interactionMode:'chat',files:[],messages:[]},db={sessions:[s],jobs:[]};let release,calls=0;
  const api=createAssistant({db,save(){},cancelAI:async()=>{},steerAI:async()=>false,askAI:async()=>{calls++;if(calls===1)await new Promise(r=>release=r);return{answer:'下一条独立消息已处理'};},artifact(){throw Error('不应生成文件');},fileContext:()=>[],imageInputs:()=>[]});
  await api.submit('s',{message:'第一条',requestId:'cancel_first_0001'});await settled();await api.submit('s',{message:'排队的第二条',requestId:'cancel_second_0001'});await api.stop(db.jobs[0].id);
  if(resumeEarly)api.resume('s');release();await settled();
  assert.equal(db.jobs[0].status,'cancelled');assert.equal(db.jobs[0].answer,undefined);assert.equal(db.jobs[1].status,resumeEarly?'completed':'queued');assert.equal(calls,resumeEarly?2:1);assert.equal(db.jobs.length,2);assert.equal(s.messages.filter(m=>m.role==='assistant').length,resumeEarly?1:0);
  if(!resumeEarly){api.resume('s');await settled();assert.equal(db.jobs[1].status,'completed');assert.equal(calls,2);}
 }
});
function fixture(askAI){
 const s={id:'s',messages:[],files:[]},db={sessions:[s],jobs:[]},interrupts=[];
 const api=createAssistant({db,save(){},askAI:(...args)=>askAI(...args),steerAI:async()=>false,cancelAI:async id=>{interrupts.push(id);},artifact:async()=>{throw Error('本测试不应生成文件');},fileContext:()=>[],imageInputs:()=>[]});
 return {s,db,api,interrupts};
}
test('工具追问立即发布并停止，不依赖模型最终回答；同job回答重入幂等',async()=>{
 let analyses=0,blocked;const f=fixture(async(_id,_prompt,_schema,_images,_progress,_effort,{tools})=>{
  analyses++;
  if(analyses===1){await tools.execute('zhouzhi_calculate',{expression:'1+2'},'calculated');await tools.execute('zhouzhi_clarify',{question:'需要累计值还是本期值？',options:[]},'ask');blocked=await tools.execute('zhouzhi_calculate',{expression:'3+4'},'after-ask');return new Promise(()=>{});}
  return {answer:'按本期值整理完成。'};
 });
 const first=await f.api.submit('s',{message:'整理汇总口径',requestId:'first_0001'});await settled();const j=f.db.jobs[0];
 assert.equal(j.status,'waiting_user');assert.equal(j.completedAt,undefined);assert.equal(j.needsInput,true);assert.equal(blocked.success,false);assert.equal(f.s.messages.at(-1).text,'需要累计值还是本期值？');assert.equal(f.interrupts.length,1);assert.equal(j.checkpoint.toolReceipts.filter(r=>r.tool==='zhouzhi_calculate').length,1);
 const answer={message:'本期值',requestId:'reply_0001'};const results=await Promise.all([f.api.submit('s',answer),f.api.submit('s',answer)]);await settled();
 assert.equal(f.db.jobs.length,1);assert.ok(results.every(r=>r.job.id===first.job.id&&r.receipt==='resumed'));assert.equal(j.status,'completed');assert.equal(analyses,2);assert.equal(j.checkpoint.clarification,undefined);assert.equal(j.checkpoint.clarificationHistory[0].answer,'本期值');assert.equal(f.s.messages.filter(m=>m.role==='user').length,2);assert.equal(j.checkpoint.toolReceipts.filter(r=>r.tool==='zhouzhi_calculate').length,1);
});
test('修复循环中追问立即终止审核，允许保留已完成成果后再问',async()=>{
 let analyses=0,audits=0;const f=fixture(async(_id,_prompt,schema,_images,_progress,_effort,{tools})=>{
  if(schema.properties.ready){audits++;return verdict(analyses<3?'missing':'passed');}
  analyses++;
  if(analyses===1){f.db.jobs[0].files.push({id:'prior-output',name:'已完成部分.md'});return{answer:'完成第一部分，待补充第二部分。'};}
  if(analyses===2){await tools.execute('zhouzhi_clarify',{question:'第二部分按哪个期间？',options:[]},'repair-question');return {answer:'不能交付这个猜测答案'};}
  return {answer:'按本月补齐第二部分。'};
 });
 await f.api.submit('s',{message:'先核对资料，再汇总两部分'});await settled();const j=f.db.jobs[0];
 assert.equal(j.status,'waiting_user');assert.equal(analyses,2);assert.equal(audits,1);assert.equal(j.files[0].id,'prior-output');assert.equal(f.s.messages.at(-1).text,'第二部分按哪个期间？');
 await f.api.submit('s',{message:'本月'});await settled();assert.equal(j.status,'completed');assert.equal(audits,2);assert.equal(analyses,3);assert.equal(j.files.length,1);assert.equal(f.db.jobs.length,1);
});
test('恢复的定向修复若提出问题，不进入下一次审核',async()=>{
 const j={id:'j',message:'先核对，再整理',files:[],fileIds:[],status:'running',checkpoint:{analysisDraft:{answer:'之前草稿'},pendingRepair:{instructions:'继续修复'}}};taskPlan(j);let audits=0;
 await assert.rejects(runTaskLoop({job:j,tools:{definitions:[]},save(){},cancelled:()=>false,analyze:async()=>{requestClarification(j,{question:'需要哪个版本？'});return{answer:'请选择版本'};},askAI:async()=>{audits++;return verdict('passed');}}),e=>e.code==='TASK_NEEDS_INPUT');assert.equal(audits,0);
});
test('等待问题阻止队列越过，原任务优先恢复，取消等待不误跑下一轮',async()=>{
 let release,calls=0;const f=fixture(async(_id,_prompt,_schema,_images,_progress,_effort,{tools})=>{calls++;if(calls===1){await new Promise(r=>release=r);await tools.execute('zhouzhi_clarify',{question:'使用哪种口径？',options:[]},'ask');return{answer:'问题'};}return{answer:'完成'};});
 await f.api.submit('s',{message:'整理口径'});await f.api.submit('s',{message:'介绍公司'});release();await settled();assert.equal(calls,1);assert.throws(()=>f.api.resume('s'),/先回答/);
 const waiting=f.db.jobs[0];await f.api.submit('s',{message:'本期'});await settled();assert.equal(f.db.jobs.length,2);assert.equal(waiting.status,'completed');assert.equal(f.db.jobs[1].status,'completed');assert.equal(calls,3);
 const g=fixture(async(_id,_prompt,_schema,_images,_progress,_effort,{tools})=>{await tools.execute('zhouzhi_clarify',{question:'哪个团队？',options:[]},'ask');return{answer:'问题'};});
 await g.api.submit('s',{message:'整理通知'});await settled();await g.api.stop(g.db.jobs[0].id);assert.equal(g.db.jobs[0].status,'cancelled');assert.equal(g.s.pendingClarification,undefined);assert.equal(g.s.queuePaused,true);
});
test('明确新任务不继承旧问题；长回答不因长度被当成新任务',async()=>{
 let calls=0;const f=fixture(async(_id,prompt,_schema,_images,_progress,_effort,{tools})=>{calls++;if(calls===1){await tools.execute('zhouzhi_clarify',{question:'请补充详细口径？',options:[]},'ask');return{answer:'问题'};}assert.match(prompt,/请补充详细口径/);return{answer:'按详细口径完成'};});
 await f.api.submit('s',{message:'整理口径'});await settled();await f.api.submit('s',{message:'这是明确口径。'.repeat(100)});await settled();assert.equal(f.db.jobs.length,1);assert.equal(f.db.jobs[0].status,'completed');
 let n=0;const g=fixture(async(_id,prompt,_schema,_images,_progress,_effort,{tools})=>{n++;if(n===1){await tools.execute('zhouzhi_clarify',{question:'需要哪个团队？',options:[]},'ask');return{answer:'问题'};}assert.match(prompt,/任务：新任务/);return{answer:'新的普通答复'};});
 await g.api.submit('s',{message:'整理通知'});await settled();await g.api.submit('s',{message:'新任务，介绍一个术语'});await settled();assert.equal(g.db.jobs[0].status,'cancelled');assert.equal(g.db.jobs.length,2);assert.equal(g.db.jobs[1].status,'completed');assert.equal(g.s.pendingClarification,undefined);
});
test('系统空白和修复耗尽是可恢复失败，不是等待用户补充',async()=>{
 for(const code of ['AI_EMPTY_RESPONSE','AI_FINALIZATION_TIMEOUT','AI_RECOVERY_FAILED','TASK_REPAIR_EXHAUSTED','TASK_NO_PROGRESS'])assert.deepEqual(recoveryInfo({code,message:'补充失败或取消字样也不改变类型'}),{kind:'recoverable',canResume:true,code});
 const f=fixture(async()=>{throw Object.assign(Error('响应为空'),{code:'AI_EMPTY_RESPONSE'});});await f.api.submit('s',{message:'你好'});await settled();const j=f.db.jobs[0];assert.equal(j.status,'failed');assert.equal(j.needsInput,false);assert.equal(j.canResume,true);assert.equal(j.errorCode,'AI_EMPTY_RESPONSE');assert.equal(f.s.pendingClarification,undefined);
});
test('原件选择不明确时不调用模型；序号回答保留来源范围并继续原任务',async()=>{
 let calls=0;const f=fixture(async(_id,_prompt,schema)=>{calls++;if(schema.properties.ready)return verdict('passed');f.db.jobs[0].files.push({id:'edited-b',name:'已修改.md',parentId:'b'});return{answer:'已修改第二份文件。',files:[]};});
 f.s.files.push({id:'a',name:'旧通知.md',text:'旧内容'},{id:'b',name:'新通知.md',text:'新内容'});
 await f.api.submit('s',{message:'修改Markdown文件，替换标题，保留其余内容'});await settled();assert.equal(calls,0);const j=f.db.jobs[0];assert.equal(j.status,'waiting_user');assert.match(j.answer,/修改哪一份/);
 await f.api.submit('s',{message:'2'});await settled();assert.equal(j.status,'completed');assert.deepEqual(j.taskContract.sourceFileIds,['b']);assert.equal(j.taskContract.sourceSelectionRequired,false);assert.equal(f.db.jobs.length,1);
});
test('已有执行记录的续跑排队任务不能改写消息和旧交付授权',()=>{
 const f=fixture(async()=>({answer:'不运行'}));const j={id:'resume-j',sessionId:'s',type:'general',status:'queued',message:'原任务',files:[],fileIds:[],resumeRequested:true,checkpoint:{analysisDraft:{answer:'保留草稿'}}};f.db.jobs.push(j);f.s.queuePaused=true;
 assert.throws(()=>f.api.edit('s',j.id,'替换为另一任务'),/续跑任务/);assert.equal(j.message,'原任务');assert.equal(j.checkpoint.analysisDraft.answer,'保留草稿');
});
test('翻译选择混合原件后继续同一个任务并收缩来源，不能只靠一段聊天假装已交付',async()=>{
 let calls=0;const f=fixture(async(_id,_prompt,schema)=>{calls++;if(schema.properties.ready)return verdict('passed');return{answer:'这是译文正文。',files:[]};});
 f.s.files.push({id:'a',name:'说明.docx',text:'开机检查'},{id:'b',name:'说明.pdf',text:'开机检查'});
 await f.api.submit('s',{message:'把这个文件翻译成英文'});await settled();const j=f.db.jobs[0];assert.equal(j.status,'waiting_user');assert.equal(calls,0);
 await f.api.submit('s',{message:'2'});await settled();assert.equal(f.db.jobs.length,1);assert.deepEqual(j.taskContract.sourceFileIds,['b']);assert.deepEqual(j.deliveryFormats,['docx']);assert.equal(j.editOnly,false);assert.deepEqual(j.fileIds,['b']);assert.notEqual(j.status,'completed');assert.equal(j.files.length,0);
});
test('迟到资料读取不能写入新attempt的覆盖或证据记录',async()=>{
 const {createAssistantTools}=await import('../server/assistant-tools.mjs');let active=true,resolve;
 const j={id:'late',status:'running',message:'读取文件',files:[],fileIds:['a'],checkpoint:{}},session={files:[{id:'a',name:'资料.txt',path:'/test/source.txt'}],messages:[]};
 const tools=createAssistantTools({job:j,session,save(){},isActive:()=>active,extractDocument:()=>new Promise(r=>resolve=r)});
 const pending=tools.execute('zhouzhi_read_file',{id:'a',offset:0,limit:100},'old-read');await flush();active=false;resolve({text:'迟到的旧attempt资料'});const result=await pending;
 assert.equal(result.success,false);assert.equal(j.checkpoint.readCoverage,undefined);assert.equal(j.checkpoint.toolReceipts.length,0);
});
test('追问清理旧turn尚未结束时切换新任务，清理后队列会继续',async()=>{
 const s={id:'s',files:[],messages:[]},db={sessions:[s],jobs:[]};let releasePause,calls=0;
 const api=createAssistant({db,save(){},askAI:async(_id,_prompt,_schema,_images,_progress,_effort,{tools})=>{calls++;if(calls===1){await tools.execute('zhouzhi_clarify',{question:'哪个口径？',options:[]},'ask');return new Promise(()=>{});}return{answer:'新任务完成'};},pauseAI:()=>new Promise(r=>releasePause=r),cancelAI:async()=>{},steerAI:async()=>false,artifact(){throw Error('不制作');},fileContext:()=>[],imageInputs:()=>[]});
 await api.submit('s',{message:'整理口径'});await settled();assert.equal(db.jobs[0].status,'waiting_user');await api.submit('s',{message:'新任务，介绍术语'});assert.equal(db.jobs[1].status,'queued');releasePause();await settled();assert.equal(db.jobs[1].status,'completed');assert.equal(calls,2);
});

test('真实回归：未调用工具的收件团队问题必须等待，回答后同任务交付Markdown',async()=>{
 const question='请先确认这份验收通知发给采购团队还是设计团队。确认后我再制作 Markdown 文件。';
 const s={id:'s',messages:[],files:[]},db={sessions:[s],jobs:[]};let analyses=0,audits=0,writes=0;
 const api=createAssistant({db,save(){},cancelAI:async()=>{},pauseAI:async()=>{},steerAI:async()=>false,fileContext:()=>[],imageInputs:()=>[],artifact:async(title,format,body)=>{writes++;assert.match(body,/采购团队/);return{id:'delivered',name:title+'.'+format};},askAI:async(_id,prompt,schema)=>{
  if(schema.properties.ready){audits++;return verdict('passed');}
  analyses++;if(analyses===1)return{answer:question,files:[]};
  assert.match(prompt,/发给采购团队/);return{answer:'已为采购团队制作验收通知。',files:[{title:'验收通知',format:'md',body:'请采购团队在 2026-10-23 前提交价目表。',columns:[],rows:[],presentation:null}]};
 }});
 const first=await api.submit('s',{message:'请生成 Markdown 验收通知，先问我发给采购团队还是设计团队，确认后再制作。不要联网。'});await settled();const job=db.jobs[0];
 assert.equal(job.status,'waiting_user');assert.equal(job.needsInput,true);assert.equal(job.completedAt,undefined);assert.equal(job.answer,question);assert.equal(s.messages.at(-1).text,question);assert.equal(writes,0);assert.equal(audits,0);
 const reply=await api.submit('s',{message:'发给采购团队，请继续原任务。'});await settled();
 assert.equal(reply.job.id,first.job.id);assert.equal(reply.receipt,'resumed');assert.equal(db.jobs.length,1);assert.equal(job.status,'completed');assert.equal(analyses,2);assert.equal(writes,1);assert.equal(job.files[0].name,'验收通知.md');
});

test('真实回归：修复阶段的自然必要追问立即暂停，不再审核或假完成',async()=>{
 const question='请先确认这份验收通知发给采购团队还是设计团队。确认后我再制作 Markdown 文件。';
 const s={id:'s',messages:[],files:[]},db={sessions:[s],jobs:[]};let analyses=0,audits=0,writes=0;
 const api=createAssistant({db,save(){},cancelAI:async()=>{},pauseAI:async()=>{},steerAI:async()=>false,fileContext:()=>[],imageInputs:()=>[],artifact:async(title,format)=>{writes++;return{id:'repaired',name:title+'.'+format};},askAI:async(_id,_prompt,schema)=>{
  if(schema.properties.ready){audits++;return verdict(analyses<3?'missing':'passed');}
  analyses++;if(analyses===1)return{answer:'先读取了资料，尚未确认收件团队。',files:[]};
  if(analyses===2)return{answer:question,files:[]};
  return{answer:'已按采购团队制作。',files:[{title:'验收通知',format:'md',body:'采购团队，请提交价目表。',columns:[],rows:[],presentation:null}]};
 }});
 await api.submit('s',{message:'请先核对资料，再生成 Markdown 通知；先确认收件人，确认后再制作。不要联网。'});await settled();const job=db.jobs[0];
 assert.equal(job.status,'waiting_user');assert.equal(analyses,2);assert.equal(audits,1);assert.equal(writes,0);assert.equal(s.messages.at(-1).text,question);
 await api.submit('s',{message:'发给采购团队，请继续原任务。'});await settled();
 assert.equal(job.status,'completed');assert.equal(db.jobs.length,1);assert.equal(analyses,3);assert.equal(audits,2);assert.equal(writes,1);
});
