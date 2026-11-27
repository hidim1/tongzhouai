import test from 'node:test';import assert from 'node:assert/strict';
import {clarifiedSource} from '../server/assistant-source-choice.mjs';import {createAssistant} from '../server/preview-assistant.mjs';
import {publicAssistantJob} from '../server/preview-search.mjs';
const files=[{id:'a',name:'说明.docx'},{id:'b',name:'新版说明.docx'},{id:'c',name:'维护.docx'},{id:'d',name:'安装.pdf'},{id:'e',name:'其他.docx'}];
test('当前选项接受自然中文、数字、英文明确选择；按显示顺序而非上传顺序定位',()=>{
 const order=[files[2],files[1],files[0],files[3]];
 for(const text of ['第二份','第2份','２','选第二份吧','就用第二个','我选第二份，数字不要动','不要第一份，用第二份','the second file','Please use second one','2nd'])assert.equal(clarifiedSource(text,order,files)?.id,'b',text);
 assert.equal(clarifiedSource('第一份',order,files)?.id,'c');assert.equal(clarifiedSource('第四份',order,files)?.id,'d');
 for(const text of ['新版说明.docx','请用“新版说明.docx”','说明.docx'])assert.equal(clarifiedSource(text,order,files)?.id,text==='说明.docx'?'a':'b',text);
});
test('选择原件后，已存在的未选附件不冒充新增资料；真正新增或换原件仍进入下一轮',async()=>{
 for(const variant of ['normal','legacy','different-source']){
  const s={id:'s',interactionMode:'work',messages:[],files:files.slice(0,2)},db={sessions:[s],jobs:[]};let steers=0;
  const api=createAssistant({db,save(){},cancelAI:async()=>{},pauseAI:async()=>{},steerAI:async()=>{steers++;return true;},askAI:async()=>new Promise(()=>{}),artifact(){throw Error('不制作');},fileContext:()=>[],imageInputs:()=>[]});
  const settle=async()=>{for(let i=0;i<15;i++)await new Promise(r=>setImmediate(r));};await api.submit('s',{message:'把这个文档翻译成英文'});await settle();await api.submit('s',{message:'第二份'});await settle();const current=db.jobs[0];assert.deepEqual(current.fileIds,['b']);
  if(variant==='legacy')delete current.attachmentIdsAtSubmission;
  if(variant==='different-source'){
   const result=await api.submit('s',{message:'把说明.docx翻译成英文',mode:'steer',requestId:'different_source_001'});assert.equal(result.receipt,'queued');assert.match(result.notice,/原件范围变化/);assert.equal(steers,0);assert.deepEqual(current.fileIds,['b']);continue;
  }
  const result=await api.submit('s',{message:'保留表格、数字和单位，原文件不要改动。',mode:'steer',requestId:'guidance_0001'});assert.equal(result.receipt,'steered');assert.equal(db.jobs.length,1);assert.equal(steers,1);assert.equal(current.guidance.at(-1).message,'保留表格、数字和单位，原文件不要改动。');assert.equal(publicAssistantJob(current).attachmentIdsAtSubmission,undefined);
  s.files.push(files[2]);const next=await api.submit('s',{message:'还有一点补充。',mode:'steer',requestId:'new_upload_0001'});assert.equal(next.receipt,'queued');assert.match(next.notice,/新增资料/);assert.equal(steers,1);assert.deepEqual(current.fileIds,['b']);assert.equal(db.jobs.length,2);
 }
});
test('问题、否定、多个选择和未显示序号不能猜选，也不能选择候选范围外的原件',()=>{
 for(const text of ['第二份？','第二份，不要第二份','用新版说明.docx，不用新版说明.docx'])assert.equal(clarifiedSource(text,files,files),null,text);
 for(const text of ['第二份是什么','第二份比较新','不要第二份','不是第二份','第二份吗？','为什么选第二份','用第一份或第二份','选第一份，用第二份','第5份','0','没有这个文件.docx','新版说明.docx是什么意思'])assert.equal(clarifiedSource(text,files,files),null,text);
 assert.equal(clarifiedSource('第二份',files,[files[0]]),null);assert.equal(clarifiedSource('新版说明.docx',files,[files[0]]),null);
 assert.equal(clarifiedSource('说明.docx',files,[files[0],{...files[0],id:'duplicate'}]),null);
});
test('自然序号续跑同一个任务、准确收窄原件、并发重发不重复开始AI工作',async()=>{
 const s={id:'s',interactionMode:'work',messages:[],files:files.slice(0,2)},db={sessions:[s],jobs:[]};let calls=0;
 const api=createAssistant({db,save(){},cancelAI:async()=>{},pauseAI:async()=>{},steerAI:async()=>false,askAI:async()=>{calls++;return new Promise(()=>{});},artifact:async()=>{throw Error('本测试不交付文件');},fileContext:()=>[],imageInputs:()=>[]});
 const settle=async()=>{for(let i=0;i<15;i++)await new Promise(r=>setImmediate(r));};const first=await api.submit('s',{message:'把这个文档翻译成英文',requestId:'choice_first_0001'});await settle();assert.equal(db.jobs[0].status,'waiting_user');assert.equal(calls,0);
 const replies=await Promise.all([api.submit('s',{message:'第二份',requestId:'choice_reply_0001'}),api.submit('s',{message:'第二份',requestId:'choice_reply_0001'})]);await settle();const job=db.jobs[0];assert.equal(db.jobs.length,1);assert.equal(job.id,first.job.id);assert.ok(replies.every(r=>r.job.id===job.id));assert.equal(calls,1);assert.deepEqual(job.taskContract.sourceFileIds,['b']);assert.deepEqual(job.fileIds,['b']);assert.equal(job.taskContract.sourceSelectionRequired,false);assert.equal(job.status,'running');
});
