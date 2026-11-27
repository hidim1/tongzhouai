// Exercise the real assistant lifecycle and AI bridge together. Only the native
// transport is stubbed: no model, network, credentials or production data used.
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-ai-integration-'));
process.env.TONGZHOU_DATA_DIR=dir;
const {askAI,previewAI,pauseAI,cancelAI,steerAI}=await import('../server/preview-ai.mjs');
const {createAssistant}=await import('../server/preview-assistant.mjs');
after(()=>fs.rmSync(dir,{recursive:true,force:true}));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function until(predicate){for(let i=0;i<50;i++){if(predicate())return;await flush();}assert.ok(predicate(),'expected lifecycle state did not arrive');}
let sequence=0;
function harness(t,{holdInterrupt=false,steerFails=false,resumeError=null}={}){
 const original={connect:previewAI.connect,request:previewAI.request,interrupt:previewAI.interrupt,respond:previewAI.respond};
 const prefix='integration-'+(++sequence),threadId=prefix+'-thread',turns=[],calls=[],responses=[];let releaseInterrupt;
 const session={id:prefix,files:[],messages:[]},db={sessions:[session],jobs:[]};
 previewAI.connect=async()=>{previewAI.status.authenticated=true;};
 previewAI.respond=(id,value)=>responses.push({id,value});
 previewAI.request=async(method,params)=>{
  calls.push({method,params});
  if(method==='thread/resume'&&resumeError)throw Error(resumeError);
  if(method==='thread/start'||method==='thread/resume')return{thread:{id:threadId}};
  if(method==='turn/start'){const id=prefix+'-turn-'+(turns.length+1);turns.push({id,params});return{turn:{id}};}
  if(method==='turn/steer'){if(steerFails)throw Error('transport rejected steer');return{turnId:params.expectedTurnId};}
  throw Error('unexpected transport method '+method);
 };
 previewAI.interrupt=async(thread,turn)=>{calls.push({method:'interrupt',thread,turn});if(holdInterrupt)await new Promise(resolve=>releaseInterrupt=resolve);};
 t.after(()=>Object.assign(previewAI,original));
 const assistant=createAssistant({db,save(){},askAI,pauseAI,cancelAI,steerAI,fileContext:()=>[],imageInputs:()=>[],artifact(){throw Error('this test must not create files');}});
 const emit=(method,params,turnId=turns.at(-1)?.id)=>previewAI.emit('event',{method,params:{threadId,turnId,...params}});
 const final=(answer,turnId=turns.at(-1)?.id)=>{
  emit('item/completed',{item:{type:'agentMessage',phase:'final_answer',text:JSON.stringify({answer,sources:[]})}},turnId);
  emit('turn/completed',{turn:{id:turnId,status:'completed'}},turnId);
 };
 const clarify=()=>previewAI.emit('approval',{id:prefix+'-question',method:'item/tool/call',params:{threadId,turnId:turns.at(-1).id,tool:'zhouzhi_clarify',callId:prefix+'-call',arguments:{question:'这段介绍是给哪类读者看的？',options:['采购负责人','技术团队']}}});
 return{assistant,session,db,turns,calls,responses,emit,final,clarify,release:()=>releaseInterrupt?.()};
}

test('丢失本机会话记录仅在开始回合前恢复一次，工具权限和任务保持原范围',async t=>{
 const h=harness(t,{resumeError:'no rollout found for thread id missing-synthetic'});
 h.session.interactionMode='chat';await h.assistant.submit(h.session.id,{message:'先回复准备完成'});await until(()=>h.turns.length===1);h.final('准备完成');await until(()=>h.db.jobs[0].status==='completed');h.session.chatConversation.threadId='missing-synthetic';h.calls.length=0;h.turns.length=0;
 await h.assistant.submit(h.session.id,{message:'先回复准备完成'});await until(()=>h.turns.length===1);
 assert.equal(h.calls.filter(c=>c.method==='thread/resume').length,1);
 const fresh=h.calls.filter(c=>c.method==='thread/start');assert.equal(fresh.length,1);assert.ok(fresh[0].params.dynamicTools.length);assert.equal(fresh[0].params.sandbox,'read-only');
 assert.equal(h.session.chatConversation.threadId,h.turns[0].params.threadId);assert.equal(h.db.jobs.length,2);
 h.final('测试成功');await until(()=>h.db.jobs[1].status==='completed');assert.equal(h.turns.length,1);
 assert.equal(h.db.jobs[1].checkpoint.responseRecoveries[0].code,'AI_HISTORY_UNAVAILABLE');
});
test('恢复会话的授权错误不改为新会话也不重试',async t=>{
 const h=harness(t,{resumeError:'403 forbidden'});h.session.interactionMode='chat';await h.assistant.submit(h.session.id,{message:'准备'});await until(()=>h.turns.length===1);h.final('准备完成');await until(()=>h.db.jobs[0].status==='completed');h.calls.length=0;h.turns.length=0;
 await h.assistant.submit(h.session.id,{message:'测试'});await until(()=>h.db.jobs[1]?.status==='failed');
 assert.equal(h.calls.filter(c=>c.method==='thread/resume').length,1);assert.equal(h.calls.filter(c=>c.method==='thread/start').length,0);assert.equal(h.turns.length,0);
});

test('真实AI桥接：工具追问立即暂停，无模型收尾也能回答后同job续作',async t=>{
 const h=harness(t);await h.assistant.submit(h.session.id,{message:'写两句话介绍我们的业务'});await until(()=>h.turns.length===1);
 const job=h.db.jobs[0],oldTurn=h.turns[0].id;h.clarify();await until(()=>job.status==='waiting_user');
 assert.equal(job.needsInput,true);assert.equal(h.session.messages.filter(m=>m.role==='assistant').length,1);
 await until(()=>h.calls.some(c=>c.method==='interrupt'));await flush();
 await h.assistant.submit(h.session.id,{message:'给采购负责人'});await until(()=>h.turns.length===2);
 assert.equal(h.db.jobs.length,1);assert.equal(h.db.jobs[0].id,job.id);
 h.final('旧回合不能交付',oldTurn);assert.notEqual(job.status,'completed');
 h.final('为采购负责人整理的两句话。');await until(()=>job.status==='completed');
 assert.equal(job.answer,'为采购负责人整理的两句话。');assert.equal(job.errorCode,undefined);
 assert.equal(h.calls.filter(c=>c.method==='thread/resume').length,1);assert.equal(h.calls.filter(c=>c.method==='interrupt').length,1);
});

test('真实AI桥接：用户在暂停清理期间立即回答，旧attempt结束后仅启动一次续作',async t=>{
 const h=harness(t,{holdInterrupt:true});await h.assistant.submit(h.session.id,{message:'写两句话介绍我们的业务'});await until(()=>h.turns.length===1);
 const job=h.db.jobs[0];h.clarify();await until(()=>job.status==='waiting_user');await until(()=>h.calls.some(c=>c.method==='interrupt'));
 await h.assistant.submit(h.session.id,{message:'给采购负责人'});assert.equal(job.status,'queued');assert.equal(h.turns.length,1);
 h.release();await until(()=>h.turns.length===2);h.final('继续后的介绍。');await until(()=>job.status==='completed');
 assert.equal(h.db.jobs.length,1);assert.equal(h.turns.length,2);assert.equal(job.answer,'继续后的介绍。');
});

test('真实AI桥接：空白最终回复纠正失败后自动续作同任务，无需用户重试',async t=>{
 const h=harness(t,{steerFails:true});await h.assistant.submit(h.session.id,{message:'介绍我们的业务'});await until(()=>h.turns.length===1);
 h.emit('item/completed',{item:{type:'agentMessage',phase:'final_answer',text:''}});const job=h.db.jobs[0];await until(()=>h.turns.length===2);
 assert.equal(job.status,'running');assert.equal(h.db.jobs.length,1);assert.equal(h.session.pendingClarification,undefined);assert.equal(job.checkpoint.responseRecoveries[0].code,'AI_RECOVERY_FAILED');
 h.final('恢复后的有效介绍。');await until(()=>job.status==='completed');assert.equal(job.answer,'恢复后的有效介绍。');assert.equal(h.calls.filter(c=>c.method==='thread/resume').length,1);
});
test('真实AI桥接：只有进度的已结束回合不能冒充结果，自动承接会话并保留用户补充',async t=>{
 const h=harness(t);await h.assistant.submit(h.session.id,{message:'核实几家泵厂家的官网'});await until(()=>h.turns.length===1);const job=h.db.jobs[0],old=h.turns[0].id;
 await steerAI(job.id,'只保留国内厂家');h.emit('item/completed',{item:{type:'agentMessage',phase:'commentary',text:JSON.stringify({answer:'我先查询官网。',sources:[]})}});h.emit('turn/completed',{turn:{id:old,status:'completed'}});await until(()=>h.turns.length===2);
 assert.equal(h.db.jobs.length,1);assert.equal(job.status,'running');assert.match(h.turns[1].params.input[0].text,/只保留国内厂家/);assert.equal(h.calls.filter(c=>c.method==='interrupt').length,0);
 h.final('迟到旧回合',old);assert.notEqual(job.status,'completed');h.final('已核实的国内厂家官网。');await until(()=>job.status==='completed');assert.equal(job.answer,'已核实的国内厂家官网。');assert.equal(h.session.messages.filter(m=>m.role==='assistant').length,1);
});
test('真实AI桥接：持续闲置会先自动恢复，恢复仍闲置则保留可继续状态',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const h=harness(t);await h.assistant.submit(h.session.id,{message:'解释一个术语'});await until(()=>h.turns.length===1);const job=h.db.jobs[0];
 t.mock.timers.tick(300001);await until(()=>h.turns.length===2);assert.equal(job.status,'running');assert.equal(job.checkpoint.responseRecoveries[0].code,'AI_RESPONSE_IDLE');
 t.mock.timers.tick(300001);await until(()=>job.status==='failed');assert.equal(job.errorCode,'AI_RESPONSE_IDLE');assert.equal(job.canResume,true);assert.equal(job.needsInput,false);assert.equal(h.session.pendingClarification,undefined);assert.equal(h.turns.length,2);
});
test('云端官网查询回归：JSON进度和空白分片不收尾，检索完成后超过90秒仍可正常交付',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const h=harness(t);h.session.interactionMode='chat';await h.assistant.submit(h.session.id,{message:'帮我找一下主流泵厂家的官网'});await until(()=>h.turns.length===1);const job=h.db.jobs[0];
 t.mock.timers.tick(20000);h.emit('item/completed',{item:{type:'agentMessage',phase:'commentary',text:JSON.stringify({answer:'我先核实几家主流泵厂家的官方网站，并按国内、国际分类整理。',sources:[]})}});
 h.emit('item/started',{item:{id:'web-search',type:'webSearch'}});t.mock.timers.tick(24000);h.emit('item/completed',{item:{id:'web-search',type:'webSearch'}});h.emit('item/completed',{item:{type:'agentMessage',text:''}});
 t.mock.timers.tick(120000);await flush();assert.equal(job.status,'running');assert.equal(h.calls.filter(c=>c.method==='turn/steer').length,0);assert.equal(h.calls.filter(c=>c.method==='interrupt').length,0);assert.equal(h.turns.length,1);
 h.final('已核实的厂家官网如下。');await until(()=>job.status==='completed');assert.equal(job.answer,'已核实的厂家官网如下。');assert.equal(job.checkpoint.responseRecoveries,undefined);
});
test('自动恢复后的运行任务仍可停止，迟到答复不能恢复已取消任务',async t=>{
 const h=harness(t,{steerFails:true});h.session.interactionMode='chat';await h.assistant.submit(h.session.id,{message:'解释一下泵的区别'});await until(()=>h.turns.length===1);const job=h.db.jobs[0];
 h.emit('item/completed',{item:{type:'agentMessage',phase:'final_answer',text:''}});await until(()=>h.turns.length===2);await h.assistant.stop(job.id);h.final('迟到的答复');await flush();assert.equal(job.status,'cancelled');assert.equal(h.session.messages.some(m=>m.role==='assistant'),false);assert.equal(h.turns.length,2);
});
