import test from 'node:test';import assert from 'node:assert/strict';
import {sourcePageCitationCheck} from '../server/assistant-source-pages.mjs';
import {runTaskLoop,taskPlan} from '../server/assistant-workflow.mjs';
import {auditFingerprint} from '../server/assistant-audit-state.mjs';
import {createAssistant} from '../server/preview-assistant.mjs';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
const snapshot={files:[{id:'p',name:'合成交接说明.pdf',sha256:'abc'}]},coverage={p:{total:1,pages:[1],complete:true}};
const draft=notes=>({answer:'PPT已完成',files:[{format:'pptx',title:'合成',body:'',columns:[],rows:[],presentation:{assets:[],design:{},slides:[{layout:'canvas',title:'合成',notes,elements:[]}]}}]});
test('当前一页PDF引用第1页和第8页被准确定位，原资料转述不冒充当前页',()=>{
 for(const text of ['合成交接说明.pdf第1页和第8页','“合成交接说明.pdf”第8页','合成交接说明.pdf（第1至8页）','合成交接说明.pdf: 第0页']){
  const v=sourcePageCitationCheck(draft(text),snapshot,coverage);assert.equal(v.problems.length,1,text);assert.equal(v.problems[0].field,'notes');assert.equal(v.problems[0].actualPageCount,1);assert.ok([0,8].includes(v.problems[0].citedPage));
 }
 for(const text of ['合成交接说明.pdf第1页转述的《合成到货核对与交接说明》批次R63第8页','合成交接说明.pdf第1页；原始说明第8页','《原始说明》第8页。来源：合成交接说明.pdf','合成交接说明.pdf，核对8个编号'])assert.deepEqual(sourcePageCitationCheck(draft(text),snapshot,coverage).problems,[],text);
});
test('旧PPT交付检查点恢复不能跳过来源页码检查或调用制作后自称完成',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-citation-checkpoint-'));try{
  const file=path.join(dir,'source.pdf');await fs.writeFile(file,'%PDF-1.4\nsynthetic checkpoint test only');const session={id:'legacy',interactionMode:'work',files:[{id:'p',name:'合成交接说明.pdf',path:file,text:'合成资料'}],messages:[{role:'user',text:'生成PPT',jobId:'old'}]};
  const job={id:'old',sessionId:'legacy',type:'general',interactionMode:'work',message:'生成PPT',status:'failed',canResume:true,files:[],fileIds:['p'],priorOutputIds:[],deliveryFormats:['pptx'],editOnly:false,taskContract:{version:1,mode:'create',formats:['pptx'],deliveryAuthorized:true,editOnly:false,sourceFileIds:[],sourceSelectionRequired:false,reason:'explicit_file_request',authorizationSource:'current_message'},checkpoint:{version:1,stage:'delivery',result:draft('合成交接说明.pdf第8页'),pageCoverage:coverage}};
  const api=createAssistant({db:{sessions:[session],jobs:[job]},save(){},askAI:async()=>{throw Error('旧交付恢复不应重新调用分析');},cancelAI:async()=>{},steerAI:async()=>false,fileContext:()=>[],imageInputs:()=>[],artifact:async()=>{throw Error('不应制作越界引用成果');}});api.continue('old');
  for(let i=0;i<200&&!['failed','completed'].includes(job.status);i++)await new Promise(r=>setImmediate(r));
  assert.equal(job.status,'failed');assert.equal(job.errorCode,'TASK_SOURCE_CITATION_INVALID');assert.equal(job.files.length,0);assert.equal(session.messages.filter(m=>m.role==='assistant').length,0);assert.equal(job.checkpoint.result.files[0].presentation.slides[0].notes,'合成交接说明.pdf第8页');
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('仅信有实际分页记录的文件，不从正文推断页数或混淆重名来源',()=>{
 assert.deepEqual(sourcePageCitationCheck(draft('合成交接说明.pdf第8页'),snapshot,{}).problems,[]);
 assert.equal(sourcePageCitationCheck(draft('合成交接说明.pdf第8页'),snapshot,{p:{total:8,pages:[8]}}).problems.length,0);
 const duplicate={files:[...snapshot.files,{id:'other',name:'合成交接说明.pdf'}]};assert.deepEqual(sourcePageCitationCheck(draft('合成交接说明.pdf第8页'),duplicate,{...coverage,other:{total:8,pages:[8]}}).verifiedSourcePageCounts,[]);
 const d=draft('来源有效');d.files[0].presentation.slides[0].elements=[{id:'label',text:'合成交接说明.pdf第8页'}];assert.equal(sourcePageCitationCheck(d,snapshot,coverage).problems[0].field,'element:label');assert.deepEqual(sourcePageCitationCheck({files:[{format:'docx',body:'合成交接说明.pdf第8页'}]},snapshot,coverage).problems,[]);
});
test('独立验收漏检仍被硬检查拦下，修复定位后重验才能继续制作且分页变化失效缓存',async()=>{
 const bad=draft('合成交接说明.pdf第1页和第8页'),good=draft('合成交接说明.pdf第1页转述原始说明第8页');const job={id:'citation',message:'把附件整理为PPT',status:'running',deliveryFormats:['pptx'],fileIds:['p'],files:[],checkpoint:{version:1,stage:'analysis',analysisDraft:bad,pageCoverage:coverage}};taskPlan(job);let audits=0,repairs=0;
 const saved=[];const result=await runTaskLoop({job,tools:{definitions:[],auditSnapshot:async()=>snapshot},save(){saved.push(structuredClone(job.checkpoint.auditHistory||[]));},cancelled:()=>false,askAI:async(_id,prompt)=>{audits++;assert.match(prompt,/sourcePageCitations/);return{ready:true,checks:[{id:'request',status:'passed',reason:'模型自称符合要求'}]};},analyze:async instruction=>{repairs++;assert.match(instruction,/页码超出当前文件真实页数/);return good;}});
 assert.deepEqual(result,good);assert.equal(audits,2);assert.equal(repairs,1);assert.equal(job.checkpoint.auditHistory[0].reviewerReady,true);assert.equal(job.checkpoint.auditHistory[0].ready,false);assert.equal(job.checkpoint.auditHistory[0].checks[0].status,'missing');assert.equal(job.checkpoint.audit.verdict.ready,true);assert.equal(bad.files[0].presentation.slides[0].notes,'合成交接说明.pdf第1页和第8页');
 const hash=auditFingerprint(job,good,[],snapshot);job.checkpoint.pageCoverage={p:{total:8,pages:[1]}};assert.notEqual(auditFingerprint(job,good,[],snapshot),hash);
});
