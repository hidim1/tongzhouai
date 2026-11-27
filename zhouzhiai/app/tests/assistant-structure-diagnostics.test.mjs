import test from 'node:test';import assert from 'node:assert/strict';
import {createAssistantTools} from '../server/assistant-tools.mjs';
import {publicAssistantJob} from '../server/preview-search.mjs';
import {createAssistant} from '../server/preview-assistant.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
const fixture=()=>{
 const file={id:'source',name:'合成资料.docx',text:'合成资料',visualMetadataVersion:2,tables:[[{A1:'合成字段',B1:'5'}]]},job={id:'structure-diagnostics',type:'general',message:'核对合成资料',status:'running',fileIds:['source'],files:[],checkpoint:{}};
 return{job,tools:createAssistantTools({session:{files:[file],messages:[]},job,save(){}})};
};
const args=part=>({id:'source',part,offset:0,limit:20});
test('失败结构选择只记录有界非正文诊断；按恢复指引读索引后可成功读取',async()=>{
 const {job,tools}=fixture(),failed=await tools.execute('zhouzhi_structure',args('table:99'),'wrong');assert.equal(failed.success,false);const result=JSON.parse(failed.contentItems[0].text),receipt=job.checkpoint.toolReceipts[0];
 assert.equal(result.code,'TASK_STRUCTURE_PART_NOT_FOUND');assert.deepEqual(receipt.diagnostics,{version:1,reason:'part_not_found',selectorKind:'table',selectorIndex:99,available:{sheet:0,table:1,slide:0},offset:0,limit:20});assert.deepEqual(result.diagnostics,receipt.diagnostics);assert.equal(result.recovery.action,'list_structure');assert.equal(result.recovery.part,'');assert.equal(receipt.arguments,undefined);assert.equal(receipt.evidenceId,undefined);
 const listing=await tools.execute('zhouzhi_structure',args(result.recovery.part),'list'),parts=JSON.parse(listing.contentItems[0].text).items;assert.equal(parts[0].id,'table:0');const recovered=await tools.execute('zhouzhi_structure',args(parts[0].id),'correct');assert.equal(recovered.success,true);assert.equal(JSON.parse(recovered.contentItems[0].text).items[0].B1,'5');
 assert.equal(job.checkpoint.toolReceipts.filter(r=>r.failed).length,1);assert.equal(job.checkpoint.toolReceipts.filter(r=>r.evidenceId).length,2);const publicJob=publicAssistantJob(job);assert.equal(Object.hasOwn(publicJob,'checkpoint'),false);assert.equal(JSON.stringify(publicJob).includes('part_not_found'),false);assert.equal(JSON.stringify(publicJob).includes('selectorKind'),false);
});
test('任意选择文字、名称、秘密标记及超长索引不写入失败回执；跨范围和取消仍拒绝',async()=>{
 for(const part of ['sheet:SYNTHETIC_SECRET_DO_NOT_LOG','https://synthetic.invalid/private-secret','table:999999999999999999999']){
  const {job,tools}=fixture();const result=await tools.execute('zhouzhi_structure',args(part),'private-shape');assert.equal(result.success,false);const receipt=job.checkpoint.toolReceipts[0],encoded=JSON.stringify(receipt);assert.equal(encoded.includes(part),false);assert.equal(encoded.includes('SYNTHETIC_SECRET'),false);assert.equal(receipt.diagnostics.selectorIndex,null);assert.ok(encoded.length<800);
 }
 const {job,tools}=fixture();await tools.execute('zhouzhi_structure',{...args('table:0'),id:'foreign-secret'},'foreign');assert.equal(job.checkpoint.toolReceipts[0].diagnostics,undefined);assert.equal(JSON.stringify(job.checkpoint.toolReceipts).includes('foreign-secret'),false);
 job.status='cancelled';const count=job.checkpoint.toolReceipts.length;assert.equal((await tools.execute('zhouzhi_structure',args('table:0'),'cancelled')).success,false);assert.equal(job.checkpoint.toolReceipts.length,count);
});

test('隔离任务引擎经一次失败选择和索引恢复完成核对；不生成附件或发布私有诊断',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-structure-recovery-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const source=path.join(dir,'synthetic.txt');fs.writeFileSync(source,'合成编号0007，数量5。');
 const session={id:'recovery',interactionMode:'work',messages:[],files:[{id:'source',name:'合成.txt',path:source,text:'合成编号0007，数量5。',tables:[[{A1:'0007',B1:5}]]}]},db={sessions:[session],jobs:[]};let finish,analyses=0,audits=0;const terminal=new Promise(resolve=>finish=resolve);
 const assistant=createAssistant({db,save(){if(['failed','completed'].includes(db.jobs[0]?.status))finish();},fileContext:()=>[],imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,artifact(){throw Error('无文件授权');},askAI:async(_id,_prompt,schema,_images,_progress,_effort,options)=>{
  if(schema.properties.ready){audits++;return{ready:true,checks:[{id:'request',status:'passed',reason:'已核对实际结构和完整合成文字'}]};}
  analyses++;const failed=await options.tools.execute('zhouzhi_structure',args('table:99'),'wrong'),recovery=JSON.parse(failed.contentItems[0].text).recovery;assert.equal(failed.success,false);
  const list=await options.tools.execute('zhouzhi_structure',args(recovery.part),'list'),part=JSON.parse(list.contentItems[0].text).items[0].id,read=await options.tools.execute('zhouzhi_structure',args(part),'correct'),value=JSON.parse(read.contentItems[0].text).items[0];
  await options.tools.execute('zhouzhi_read_file',{id:'source',offset:0,limit:20000},'full');return{answer:`合成编号${value.A1}的数量为${value.B1}。`};
 }});
 await assistant.submit(session.id,{message:'完整读取合成资料，再核对编号和数量，只回复文字，不生成文件，不联网。'});await terminal;
 const job=db.jobs[0];assert.equal(job.status,'completed',job.error);assert.equal(job.answer,'合成编号0007的数量为5。');assert.deepEqual(job.files,[]);assert.equal(analyses,1);assert.equal(audits,1);assert.equal(job.checkpoint.toolReceipts.filter(r=>r.failed).length,1);assert.equal(job.checkpoint.toolReceipts[0].arguments,undefined);assert.equal(job.checkpoint.toolReceipts[0].diagnostics.selectorIndex,99);assert.equal(JSON.stringify(publicAssistantJob(job)).includes('selectorKind'),false);assert.equal(fs.readFileSync(source,'utf8'),'合成编号0007，数量5。');
});
