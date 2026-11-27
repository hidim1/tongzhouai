import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {auditFingerprint,recordTaskAudit} from '../server/assistant-audit-state.mjs';
import {runTaskLoop,taskPlan} from '../server/assistant-workflow.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';
import {recoveryInfo} from '../server/assistant-recovery.mjs';
import {publicAssistantJob} from '../server/preview-search.mjs';

const makeJob=()=>({id:'audit-state',message:'先核对，再回答',status:'running',fileIds:[],files:[],checkpoint:{analysisDraft:{answer:'合成结论'}}});
const verdict=(missing=false)=>({ready:!missing,checks:[{id:'request',status:missing?'missing':'passed',reason:missing?'要求尚未完成':'已核对合成资料'}]});
const options=j=>({job:j,tools:{definitions:[]},save(){},cancelled:()=>false,analyze:async()=>{throw Error('不应重写');},askAI:async()=>verdict()});

test('私有核对诊断保留真正缺项和后续通过，缓存复用不新增核对或改变验收指纹',async()=>{
 const j=makeJob();let calls=0,analyses=0;
 const o={...options(j),askAI:async()=>verdict(++calls===1),analyze:async()=>({answer:'已补充实际缺项'+(++analyses)})};
 await runTaskLoop(o);assert.equal(calls,2);assert.equal(analyses,1);
 assert.deepEqual(j.checkpoint.auditHistory.map(a=>[a.ready,a.checks[0].status]),[[false,'missing'],[true,'passed']]);
 assert.match(j.checkpoint.auditHistory[0].checks[0].reason,/尚未完成/);
 const fingerprint=auditFingerprint(j,j.checkpoint.analysisDraft,[],undefined);
 await runTaskLoop(o);assert.equal(calls,2);assert.equal(j.checkpoint.auditHistory.length,2);assert.equal(auditFingerprint(j,j.checkpoint.analysisDraft,[],undefined),fingerprint);
 assert.equal(publicAssistantJob(j).checkpoint,undefined);assert.doesNotMatch(JSON.stringify(publicAssistantJob(j)),/auditHistory|draftFingerprint/);
});
test('核对连接失败不发布通过；诊断不存原始错误、凭据或无限文本',async()=>{
 const j=makeJob();let fail=true;
 const o={...options(j),askAI:async()=>{if(fail)throw Error('private transport sk-syntheticsecret123456');return verdict();}};
 await assert.rejects(runTaskLoop(o));assert.equal(j.checkpoint.audit,undefined);assert.equal(j.checkpoint.auditHistory[0].errorCode,'TASK_AUDIT_UNAVAILABLE');
 assert.doesNotMatch(JSON.stringify(j.checkpoint.auditHistory),/private transport|sk-synthetic/);
 fail=false;await runTaskLoop(o);assert.equal(j.checkpoint.auditHistory[1].ready,true);
 const model=verdict(true),effective=verdict(true);model.checks[0].reason='sk-syntheticsecret123456'+'字'.repeat(3000);
 for(let i=0;i<20;i++)recordTaskAudit(j,{draft:{answer:'正文无需复制'},verdict:effective,reviewerVerdict:model,durationMs:2});
 assert.equal(j.checkpoint.auditHistory.length,8);assert.ok(j.checkpoint.auditSequence>8);assert.doesNotMatch(JSON.stringify(j.checkpoint.auditHistory),/sk-synthetic|正文无需复制/);assert.ok(j.checkpoint.auditHistory.every(a=>a.checks[0].reviewerReason.length<=900));
});
test('程序的全文读取硬检查覆盖核对误判，并区分记录两者，诊断不影响拒绝交付',async()=>{
 const j=makeJob();j.fileIds=['a'];j.message='完整读取附件并给出结论';
 await assert.rejects(runTaskLoop({...options(j),analyze:async()=>({answer:'仍未读完'})}),{code:'TASK_NO_PROGRESS'});
 const last=j.checkpoint.auditHistory.at(-1);assert.equal(last.reviewerReady,true);assert.equal(last.ready,false);assert.equal(last.checks[0].reviewerStatus,'passed');assert.equal(last.checks[0].status,'missing');assert.match(last.checks[0].reason,/尚未完整读取/);
});

test('验收自身的状态和只读证据不触发重复验收；新指导和新验收条件必须重验',async()=>{
 const j=makeJob();let calls=0;const o={...options(j),askAI:async()=>{calls++;(j.checkpoint.toolReceipts??=[]).push({tool:'zhouzhi_read_file',arguments:{id:'a'},summary:'原文'});return verdict();}};
 await runTaskLoop(o);await runTaskLoop(o);assert.equal(calls,1);
 j.guidance=[{message:'请再核对乙项'}];await runTaskLoop(o);assert.equal(calls,2);
 j.checkpoint.workPlan.steps[0].criterion+='和乙项';await runTaskLoop(o);assert.equal(calls,3);
 j.checkpoint.analysisDraft.answer+='（补充）';await runTaskLoop(o);assert.equal(calls,4);
});

test('验收指纹覆盖资料、成果、工具定义、范围与证据，不受时间戳和重复回执影响',()=>{
 const j=makeJob();taskPlan(j);j.checkpoint.toolReceipts=[{tool:'zhouzhi_read_file',arguments:{id:'a'},summary:'原文',completedAt:'before'}];
 const snapshot={files:[{id:'a',sha256:'abc',metadata:'meta'}],definitions:'tools'},base=auditFingerprint(j,j.checkpoint.analysisDraft,[],snapshot);
 const stamp=structuredClone(j);stamp.checkpoint.toolReceipts[0].completedAt='after';stamp.checkpoint.toolReceipts.push({...stamp.checkpoint.toolReceipts[0],callId:'another'});assert.equal(auditFingerprint(stamp,stamp.checkpoint.analysisDraft,[],snapshot),base);
 for(const mutate of [v=>v.fileIds.push('b'),v=>v.priorOutputIds=['prior'],v=>v.files.push({id:'new',name:'成果.docx'}),v=>v.checkpoint.toolReceipts[0].summary='不同原文',v=>v.taskContract={sourceFileIds:['other']}]){const v=structuredClone(j);mutate(v);assert.notEqual(auditFingerprint(v,v.checkpoint.analysisDraft,[],snapshot),base);}
 for(const changed of [{...snapshot,definitions:'new tools'},{...snapshot,files:[{id:'a',sha256:'abc',metadata:'new meta'}]}])assert.notEqual(auditFingerprint(j,j.checkpoint.analysisDraft,[],changed),base);
});

test('缓存复用前及核对期间实读文件指纹，原件改变就停止交付；缺失原件可恢复',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-audit-integrity-'));const file=path.join(dir,'synthetic.txt');fs.writeFileSync(file,'原文');
 try{
  const j=makeJob();j.fileIds=['a'];const tools=createAssistantTools({session:{files:[{id:'a',name:'synthetic.txt',path:file,text:'原文'}],messages:[]},job:j,save(){}});let calls=0;
  const o={...options(j),tools,askAI:async()=>{calls++;return verdict();}};
  await runTaskLoop(o);await runTaskLoop(o);assert.equal(calls,1);
  fs.writeFileSync(file,'原文被换掉');await assert.rejects(runTaskLoop(o),{code:'TASK_SOURCE_CHANGED'});assert.equal(calls,1);assert.equal(j.checkpoint.audit,undefined);
  assert.equal(recoveryInfo({code:'TASK_SOURCE_CHANGED'}).canResume,false);
  fs.unlinkSync(file);await assert.rejects(runTaskLoop(o),{code:'TASK_SOURCE_UNAVAILABLE'});assert.equal(recoveryInfo({code:'TASK_SOURCE_UNAVAILABLE'}).canResume,true);
  fs.writeFileSync(file,'恢复原文');const during=makeJob();during.fileIds=['a'];const duringTools=createAssistantTools({session:{files:[{id:'a',name:'synthetic.txt',path:file,text:'恢复原文'}],messages:[]},job:during,save(){}});
  await assert.rejects(runTaskLoop({...options(during),tools:duringTools,askAI:async()=>{fs.writeFileSync(file,'核对中改变');return verdict();}}),{code:'TASK_SOURCE_CHANGED'});assert.equal(during.checkpoint.audit,undefined);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('核对只读工具不能导出PDF；只读提取的元数据进入缓存而不引起重复验收',async()=>{
 const j=makeJob();let calls=0,meta='before';const tools={definitions:[{name:'zhouzhi_export_pdf'},{name:'zhouzhi_read_file'}],execute(){throw Error('禁止调用写工具');},auditSnapshot:async()=>({files:[{id:'a',sha256:'same',metadata:meta}],definitions:'same'})};
 const o={...options(j),tools,askAI:async(...args)=>{calls++;assert.deepEqual(args[6].tools.definitions.map(t=>t.name),['zhouzhi_read_file']);assert.equal((await args[6].tools.execute('zhouzhi_export_pdf',{})).success,false);meta='after reading';return verdict();}};
 await runTaskLoop(o);await runTaskLoop(o);assert.equal(calls,1);meta='new extraction';await runTaskLoop(o);assert.equal(calls,2);
});

test('核对期间追加指导不能被记录为已验收；继续时按最新要求重新核对',async()=>{
 const j=makeJob();let calls=0;const o={...options(j),askAI:async()=>{calls++;if(calls===1)j.guidance=[{message:'还有新的验收要求'}];return verdict();}};
 await assert.rejects(runTaskLoop(o),{code:'TASK_AUDIT_CHANGED'});assert.equal(j.checkpoint.audit,undefined);assert.equal(j.checkpoint.workPlan.steps[0].status,'in_progress');
 await runTaskLoop(o);assert.equal(calls,2);await runTaskLoop(o);assert.equal(calls,2);
});

test('缺少真实文件时改写无法完成说明不算进展，图片不能充当PPT；普通答复与新规划仍允许修复',async()=>{
 for(const editOnly of [false,true]){
  const j=makeJob();delete j.checkpoint.analysisDraft;j.deliveryFormats=['pptx'];j.editOnly=editOnly;j.files=[{id:'image',name:'image.png'}];let analyses=0;
  await assert.rejects(runTaskLoop({...options(j),analyze:async()=>({answer:'无法制作文件，第'+(++analyses)+'次说明',files:[]}),askAI:async()=>verdict(true)}),{code:'TASK_NO_PROGRESS'});
  assert.equal(analyses,3);assert.equal(j.checkpoint.repairRounds,2);
 }
 for(const fileTask of [false,true]){
  const j=makeJob();delete j.checkpoint.analysisDraft;if(fileTask)j.deliveryFormats=['docx'];let analyses=0;
  await runTaskLoop({...options(j),analyze:async()=>({answer:'逐步补充'+(++analyses),files:fileTask?[{format:'docx',body:'新增完整内容'+analyses}]:[]}),askAI:async()=>verdict(analyses<4)});assert.equal(analyses,4);assert.equal(j.checkpoint.repairRounds,3);
 }
});

test('错误的验收通过不能用图片代替PPT或漏交第二种格式；原件编辑不能用新建规划代替',async()=>{
 for(const variant of ['image','partial','native']){
  const j=makeJob();j.deliveryFormats=variant==='partial'?['docx','pdf']:['pptx'];j.editOnly=variant==='native';
  j.files=variant==='partial'?[{id:'word',name:'文档.docx'}]:[{id:'image',name:'图.png'}];
  if(variant==='native')j.checkpoint.analysisDraft.files=[{format:'pptx',body:'新建规划不代表修改原件'}];
  await assert.rejects(runTaskLoop({...options(j),analyze:async()=>j.checkpoint.analysisDraft}),{code:'TASK_NO_PROGRESS'});
  assert.equal(j.checkpoint.audit.verdict.ready,false);assert.match(j.checkpoint.audit.verdict.checks[0].reason,/指定格式/);
 }
});

test('验收缓存覆盖真实成果的内容与页面核对依据，但核对时间不触发重验',()=>{
 const j=makeJob();taskPlan(j);j.files=[{id:'pdf',name:'原件.pdf'}];j.checkpoint.contentChecks={pdf:{artifactId:'pdf',format:'pdf',contentVerified:true,sourceSha256:'source',outputSha256:'output',recalculated:true,allPagesReviewed:true,pageCount:4,verifiedAt:'before'}};
 const fp=()=>auditFingerprint(j,j.checkpoint.analysisDraft,[],undefined),base=fp();j.checkpoint.contentChecks.pdf.verifiedAt='after';assert.equal(fp(),base);
 for(const field of ['contentVerified','sourceSha256','outputSha256','recalculated','allPagesReviewed','pageCount','pdfContentVersion','verificationScope','embeddedObjectFidelity','checkedNoteParagraphs','checkedEquations']){const original=j.checkpoint.contentChecks.pdf[field];j.checkpoint.contentChecks.pdf[field]=typeof original==='boolean'?!original:'changed';assert.notEqual(fp(),base,field);j.checkpoint.contentChecks.pdf[field]=original;}
});

test('PDF的文字核对范围与对象保真限制进入独立审阅，不能把文字通过泛化为全部对象已核对',async()=>{
 const j=makeJob();j.files=[{id:'p',name:'合成.pdf'}];j.deliveryFormats=['pdf'];j.checkpoint.contentChecks={p:{artifactId:'p',format:'pdf',contentVerified:true,outputSha256:'same',allPagesReviewed:true,pdfContentVersion:2,verificationScope:'editable_text_referenced_notes_and_page_fields',embeddedObjectFidelity:'requires_separate_visual_comparison',checkedNoteParagraphs:3,checkedEquations:1}};
 let calls=0;const o={...options(j),tools:{definitions:[],auditSnapshot:async()=>({files:[{id:'p',sha256:'same'}]})},askAI:async(_id,prompt)=>{calls++;const summary=JSON.parse(prompt.split('\n').at(-1)),v=summary.verifiedFiles[0];assert.equal(v.checkedNoteParagraphs,3);assert.equal(v.checkedEquations,1);assert.equal(v.embeddedObjectFidelity,'requires_separate_visual_comparison');assert.match(v.verificationNote,/不是任意图形/);return verdict();}};
 await runTaskLoop(o);await runTaskLoop(o);assert.equal(calls,1);j.checkpoint.contentChecks.p.verificationScope='changed_scope';await runTaskLoop(o);assert.equal(calls,2);
});
