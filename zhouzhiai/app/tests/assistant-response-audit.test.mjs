import test from 'node:test';import assert from 'node:assert/strict';
import {runTaskLoop,taskPlan} from '../server/assistant-workflow.mjs';
import {taskAuditEvidence,taskAuditStage} from '../server/assistant-audit-context.mjs';
import {shortAuditReads} from '../server/assistant-short-audit-reads.mjs';
import {recordTaskAudit} from '../server/assistant-audit-state.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createAssistantTools} from '../server/assistant-tools.mjs';import {extractDocument} from '../server/documents.mjs';
const receipt=(id,text,changes={})=>({tool:'zhouzhi_read_file',callId:id,evidenceId:id,arguments:{id,offset:0,limit:12000},summary:JSON.stringify({id,name:id+'.xlsx',text,totalCharacters:text.length,offset:0,end:text.length,nextOffset:null,...changes})});
const job=()=>({id:'response-audit',status:'running',message:'把这两份附件完整读完，核对编号，简短回复，不生成文件',fileIds:['a','b'],files:[],deliveryFormats:[],checkpoint:{analysisDraft:{answer:'两份资料编号对应，缺价保留待确认',files:[]},readCoverage:{a:{complete:true,total:'A1=编号\nA2=001'.length},b:{complete:true,total:'A1=编号\nA2=001'.length}},toolReceipts:[receipt('a','A1=编号\nA2=001'),receipt('b','A1=编号\nA2=001')]}});
const packets=j=>j.checkpoint.toolReceipts.map(r=>{try{return{callId:r.callId,sourceSha256:'a'.repeat(64),value:JSON.parse(r.summary)};}catch{return null;}}).filter(Boolean);
test('正文交付明确标成正文核对，保留已读完的短文本供独立比较，不增加文件制作要求',async()=>{
 const j=job();let calls=0;taskPlan(j);await runTaskLoop({job:j,tools:{definitions:[],shortAuditReads:async()=>packets(j)},save(){},cancelled:()=>false,analyze(){throw Error('不应重写草稿');},askAI:async(_id,prompt,_schema,_images,_progress,_effort,options)=>{
  calls++;const s=JSON.parse(prompt.slice(prompt.indexOf('\n')+1));assert.equal(s.stage,'before_response_delivery');assert.equal(s.evidence.filter(r=>r.tool==='zhouzhi_read_file').every(r=>r.summary.includes('A2=001')),true);assert.match(options.deliveryInstructions,/正文/);assert.doesNotMatch(options.deliveryInstructions,/先制作/);return{ready:true,checks:[{id:'request',status:'passed',reason:'独立核对短文本一致'}]};
 }});assert.equal(calls,1);assert.equal(j.checkpoint.auditHistory[0].stage,'before_response_delivery');assert.deepEqual(j.files,[]);
});
test('只保留最新完整短读取，预算有界且不改变原始回执，旧泛化缓存须重新核对',async()=>{
 const j=job(),all=[];for(let i=0;i<6;i++){const id='s'+i,text='合'.repeat(1500);j.fileIds.push(id);j.checkpoint.readCoverage[id]={complete:true,total:text.length};all.push(receipt(id,text));}j.checkpoint.toolReceipts=all;const before=JSON.stringify(all);const e=taskAuditEvidence(j,packets(j));assert.equal(e.filter(r=>r.shortReadScope).length,4);assert.equal(e.filter(r=>r.shortReadScope).reduce((n,r)=>n+JSON.parse(r.summary).text.length,0),6000);assert.equal(JSON.stringify(all),before);
 j.checkpoint.toolReceipts=[receipt('a','A1=编号\nA2=001'),receipt('a','中间',{offset:1,totalCharacters:12,end:3,nextOffset:3}),{...receipt('b','无效'),summary:'null'}];assert.equal(taskAuditEvidence(j).some(r=>r.shortReadScope),false);
 const k=job();let calls=0;const options={job:k,tools:{definitions:[]},save(){},cancelled:()=>false,analyze(){throw Error('不应重分析');},askAI:async()=>{calls++;return{ready:true,checks:[{id:'request',status:'passed',reason:'已独立比较'}]};}};await runTaskLoop(options);assert.equal(k.checkpoint.audit.protocolVersion,12);k.checkpoint.audit.protocolVersion=7;await runTaskLoop(options);await runTaskLoop(options);assert.equal(calls,2);
});
test('实际短文本临时核对包绑定当前字节且不入读取回执，版本或旧提取缓存变化均拒绝',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-short-audit-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'合成.txt');fs.writeFileSync(file,'合成甲');const j={id:'actual-short',status:'running',message:'完整读取这份资料',fileIds:['a'],files:[],checkpoint:{}},session={files:[{id:'a',name:'合成.txt',path:file,text:'合成甲'}],messages:[]},tools=createAssistantTools({job:j,session,extractDocument,save(){}});
 assert.equal((await tools.execute('zhouzhi_read_file',{id:'a',offset:0,limit:12000},'read')).success,true);const before=JSON.stringify(j.checkpoint.toolReceipts),snapshot=await tools.auditSnapshot(),p=await tools.shortAuditReads(snapshot);assert.equal(p.length,1);assert.equal(p[0].value.text,'合成甲');assert.match(p[0].sourceSha256,/^[a-f0-9]{64}$/);assert.equal(JSON.stringify(j.checkpoint.toolReceipts),before);assert.doesNotMatch(before,/合成甲/);assert.equal(taskAuditEvidence(j,p)[0].shortReadScope,'complete_extracted_text_only');
 await assert.rejects(shortAuditReads({job:j,files:session.files,get:async()=>({text:'合成甲'}),extractDocument:async()=>({error:'synthetic parser unavailable'}),snapshot,cancelled:()=>false}),e=>e.code==='TASK_SOURCE_UNAVAILABLE');
 await assert.rejects(shortAuditReads({job:j,files:session.files,get:async()=>({text:'合成甲'}),extractDocument:async()=>null,snapshot,cancelled:()=>false}),e=>e.code==='TASK_SOURCE_UNAVAILABLE');
 fs.writeFileSync(file,'合成乙');await assert.rejects(tools.shortAuditReads(snapshot),e=>e.code==='TASK_SOURCE_CHANGED');await assert.rejects(tools.shortAuditReads(await tools.auditSnapshot()),e=>e.code==='TASK_SOURCE_CHANGED');
});
test('文件和图片的核对阶段仍保留，私有诊断只记允许的数字大小',()=>{
 const j=job();assert.equal(taskAuditStage({...j,deliveryFormats:['docx']},{files:[{format:'docx'}]}),'before_file_build');assert.equal(taskAuditStage({...j,files:[{id:'image',name:'合成.png'}]},{files:[]}),'before_final_delivery');
 recordTaskAudit(j,{draft:{answer:'正文不入诊断'},stage:'before_response_delivery',verdict:{ready:true,checks:[]},inputMetrics:{summaryCharacters:123,toolDefinitionsCharacters:'sk-syntheticsecret',toolCount:12,retainedShortReads:-1,secret:'sk-syntheticsecret'}});const value=j.checkpoint.auditHistory[0];assert.deepEqual(value.inputMetrics,{summaryCharacters:123,toolCount:12});assert.doesNotMatch(JSON.stringify(value),/sk-synthetic|正文不入诊断/);
});
test('部分、失败、视觉资料、越权、过长或缺乏真实覆盖的回执不包装成完整短文本',async()=>{
 const j=job();j.checkpoint.toolReceipts=[receipt('a','部分',{offset:1,totalCharacters:4,end:3,nextOffset:3}),{...receipt('a','失败'),failed:true},receipt('a','图片',{visualReviewRequired:true}),receipt('foreign','不属于本轮'),receipt('a','长'.repeat(3000))];delete j.checkpoint.readCoverage.b;j.checkpoint.toolReceipts.push(receipt('b','无覆盖'));taskPlan(j);let called=false;
 await assert.rejects(runTaskLoop({job:j,tools:{definitions:[]},save(){},cancelled:()=>false,analyze:async()=>j.checkpoint.analysisDraft,askAI:async(_id,prompt)=>{called=true;const s=JSON.parse(prompt.slice(prompt.indexOf('\n')+1));assert.ok(s.evidence.every(r=>!r.shortReadScope));return{ready:true,checks:[{id:'request',status:'passed',reason:'故障注入：即使乐观通过也应被覆盖硬检查拒绝'}]};}}),/未完成要求/);assert.equal(called,true);assert.equal(j.checkpoint.audit.verdict.ready,false);
});
