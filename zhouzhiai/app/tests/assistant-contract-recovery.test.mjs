import test from 'node:test';import assert from 'node:assert/strict';
import {refreshMethodEditContract} from '../server/assistant-contract-recovery.mjs';
import {assertEditSource} from '../server/assistant-source-scope.mjs';
import {createAssistant} from '../server/preview-assistant.mjs';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';

const original={id:'a',name:'原稿.pptx'},later={id:'b',name:'后来上传.pptx'};
const message='修改上传的PPT原件，把图表二月6改12，不要用图片或重做PPT替代原生修改，另存新版本。';
const makeJob=()=>({id:'j',type:'general',interactionMode:'work',sessionId:'s',status:'failed',canResume:true,message,files:[],fileIds:['a'],attachmentIdsAtSubmission:['a'],priorOutputIds:['late-history'],deliveryFormats:[],editOnly:false,analysisMode:'audit',taskContract:{version:1,mode:'chat',formats:[],deliveryAuthorized:false,editOnly:false,sourceFileIds:[],reason:'delivery_excluded'},checkpoint:{stage:'analysis',analysisDraft:{answer:'没有文件交付权限'},pendingRepair:{instructions:'继续说明无法制作'},workPlan:{steps:[{id:'old',criterion:'当前不能修改'}]},audit:{verdict:{ready:false}},toolReceipts:[{evidenceId:'e1',tool:'zhouzhi_read_chart',summary:'实际读取原图'}],readCoverage:{a:{complete:true}},repairRounds:6,recovery:{code:'TASK_REPAIR_EXHAUSTED'}}});
const session=()=>({id:'s',interactionMode:'work',files:[original,later],messages:[{role:'user',text:message,jobId:'j'},{role:'assistant',text:'后来完成的文件',jobId:'other',files:[later]}]});

test('仅明确恢复旧误判时刷新交付规则，忽略后来上传和历史文件，保留真实证据与原请求',()=>{
 const j=makeJob(),s=session(),receipts=j.checkpoint.toolReceipts,read=j.checkpoint.readCoverage;
 assert.equal(refreshMethodEditContract(j,s),false);assert.equal(j.taskContract.deliveryAuthorized,false);
 assert.equal(refreshMethodEditContract(j,s,{explicitResume:true}),true);assert.equal(j.message,message);assert.deepEqual(j.deliveryFormats,['pptx']);assert.equal(j.editOnly,true);assert.deepEqual(j.fileIds,['a']);assert.deepEqual(j.taskContract.sourceFileIds,['a']);assert.deepEqual(j.priorOutputIds,[]);
 assert.equal(j.checkpoint.toolReceipts,receipts);assert.equal(j.checkpoint.readCoverage,read);for(const k of ['analysisDraft','pendingRepair','workPlan','audit','recovery'])assert.equal(j.checkpoint[k],undefined);assert.equal(j.analysisMode,undefined);assert.equal(j.checkpoint.stage,'analysis');assert.equal(j.checkpoint.contractRecoveryHistory[0].previousDraft.answer,'没有文件交付权限');
 const after=structuredClone(j);assert.equal(refreshMethodEditContract(j,s,{explicitResume:true}),false);assert.deepEqual(j,after);
});

test('原件缺失不借用新上传或历史文件，原提交范围存在但已收窄时不扩大',()=>{
 const j=makeJob(),before=structuredClone(j);assert.throws(()=>refreshMethodEditContract(j,{...session(),files:[later]},{explicitResume:true}),{code:'TASK_SOURCE_UNAVAILABLE'});assert.deepEqual(j,before);
 const narrowed=makeJob();narrowed.attachmentIdsAtSubmission=['a','b'];assert.equal(refreshMethodEditContract(narrowed,session(),{explicitResume:true}),true);assert.deepEqual(narrowed.fileIds,['a']);
 const legacy=makeJob();delete legacy.attachmentIdsAtSubmission;assert.equal(refreshMethodEditContract(legacy,session(),{explicitResume:true}),true);assert.deepEqual(legacy.fileIds,['a']);
 const expanded=makeJob();expanded.fileIds=['a','b'];assert.equal(refreshMethodEditContract(expanded,session(),{explicitResume:true}),true);assert.deepEqual(expanded.fileIds,['a']);
 const duplicateName=session();duplicateName.files[1]={...later,name:original.name};const selected=makeJob();assert.equal(refreshMethodEditContract(selected,duplicateName,{explicitResume:true}),true);assert.deepEqual(selected.fileIds,['a']);
});

test('明确禁止文件、指定格式或对话模式不能因旧记录伪装被扩大授权',()=>{
 for(const text of [message+'不要文件。',message+'不要输出PPT。','不要用PPT修改原件。','修改PPT原件，不要用图片替代原生修改也不要输出PPT。','生成Word文件。']){const j=makeJob();j.message=text;const before=structuredClone(j);assert.equal(refreshMethodEditContract(j,session(),{explicitResume:true}),false,text);assert.deepEqual(j,before);}
 const j=makeJob();j.interactionMode='chat';assert.equal(refreshMethodEditContract(j,session(),{explicitResume:true}),false);
});

test('有真实成果、写动作或额外指导的旧任务保留全部结果，不自动重开权限与重做',()=>{
 for(const mutate of [j=>j.files=[{id:'done',name:'已完成.pptx'}],j=>j.guidance=[{message:'不要文件'}],j=>j.answerUpdates=[{text:'已经展示的结果'}],j=>j.checkpoint.toolReceipts.push({tool:'zhouzhi_preference',arguments:{value:'已保存'}}),j=>j.checkpoint.result={answer:'已有交付草稿'},j=>j.checkpoint.clarification={question:'未回答'}]){const j=makeJob();mutate(j);const before=structuredClone(j);assert.throws(()=>refreshMethodEditContract(j,session(),{explicitResume:true}),{code:'TASK_INVALID_INPUT'});assert.deepEqual(j,before);}
});

test('PPT原件与同任务后续版本可编辑；其他原件、循环和跨任务版本不能借读取权限编辑',()=>{
 const job={taskContract:{mode:'edit',sourceFileIds:['a'],sourceSelectionRequired:false},files:[{id:'child',parentId:'a'},{id:'grandchild',parentId:'child'}]};
 for(const id of ['a','child','grandchild'])assert.equal(assertEditSource(job,{id,name:'稿件.pptx'}),true);
 for(const id of ['b','other-task-version'])assert.throws(()=>assertEditSource(job,{id,name:'稿件.pptx'}),{code:'TASK_UNAUTHORIZED'});
 assert.throws(()=>assertEditSource({...job,files:[{id:'cycle',parentId:'cycle'}]},{id:'cycle',name:'稿件.pptx'}),{code:'TASK_UNAUTHORIZED'});
 assert.throws(()=>assertEditSource({taskContract:{mode:'edit',sourceFileIds:[],sourceSelectionRequired:true}},{id:'a',name:'稿件.pptx'}),{code:'TASK_NEEDS_INPUT'});
});

test('继续旧失败任务沿用任务ID和用户消息，重建可执行权限，取消后不会重复启动',async()=>{
 const j=makeJob(),s=session();s.queuePaused=true;s.pendingRecovery={jobId:j.id};const db={sessions:[s],jobs:[j]};let calls=0;
 const api=createAssistant({db,save(){},askAI:async(_id,_prompt,schema,_images,_progress,_effort,options)=>{calls++;assert.ok(schema.properties.files);assert.ok(options.tools.definitions.some(t=>t.name==='zhouzhi_edit_template'));return new Promise(()=>{});},steerAI:async()=>false,cancelAI:async()=>{},artifact:async()=>{throw Error('本例不制作文件');},fileContext:()=>[],imageInputs:()=>[]});
 const resumed=api.continue(j.id);for(let n=0;n<20&&calls===0;n++)await new Promise(r=>setImmediate(r));assert.equal(resumed.job.id,'j');assert.equal(calls,1);assert.equal(db.jobs.length,1);assert.deepEqual(j.fileIds,['a']);assert.deepEqual(j.deliveryFormats,['pptx']);assert.equal(s.messages.filter(m=>m.role==='user'&&m.jobId==='j').length,1);assert.equal(j.checkpoint.contractRecoveryHistory.length,1);assert.throws(()=>api.continue(j.id));await api.stop(j.id);assert.equal(j.status,'cancelled');assert.equal(calls,1);
});

test('刷新旧交付规则仍保留原始文件指纹，资料改变在新AI或编辑开始前停止',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-contract-integrity-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'source.pptx');await fs.writeFile(file,'original synthetic bytes');const sha=createHash('sha256').update(await fs.readFile(file)).digest('hex');
 const j=makeJob(),s=session();s.files=[{...original,path:file}];s.queuePaused=true;s.pendingRecovery={jobId:'j'};j.checkpoint.audit.snapshot={files:[{id:'a',sha256:sha}]};await fs.writeFile(file,'changed synthetic bytes');let calls=0;
 const api=createAssistant({db:{sessions:[s],jobs:[j]},save(){},askAI:async()=>{calls++;throw Error('不得调用');},steerAI:async()=>false,cancelAI:async()=>{},artifact:async()=>{throw Error('不得制作');},fileContext:()=>[],imageInputs:()=>[]});
 api.continue('j');for(let n=0;n<100&&j.status!=='failed';n++)await new Promise(r=>setImmediate(r));assert.equal(j.status,'failed');assert.equal(j.errorCode,'TASK_SOURCE_CHANGED');assert.equal(j.canResume,false);assert.equal(calls,0);assert.equal(j.files.length,0);assert.equal(j.checkpoint.contractRecoverySourceSnapshot.files[0].sha256,sha);
});
