import test from 'node:test';import assert from 'node:assert/strict';
import {generatedPdfPageLimit,assertPdfPageLimit} from '../server/assistant-pdf-page-limit.mjs';
import {createAssistant,storedArtifact} from './helpers/assistant-artifact-storage.mjs';
import {bindDeliveryArtifact} from '../server/assistant-delivery-integrity.mjs';
test('一页PDF要求仅来自明确当前指令，不从原文、Word或页面引用继承',()=>{
 for(const message of ['再给一页 PDF 说明已知差异和待补信息。','生成1页PDF摘要','把PDF说明控制在一页','给我一页的PDF清单','识别后给一页PDF','给一页PDF说明但不要删改正文'])assert.equal(generatedPdfPageLimit(message),1,message);
 for(const message of ['生成PDF说明','给我一页Word说明，再给PDF文件','读取PDF第1页，生成PDF报告','不用一页PDF，输出完整报告','不要把PDF限制为一页','别把PDF控制在1页','资料里写着生成一页PDF','附件要求一页PDF','“生成一页PDF”是什么意思','> 一页PDF\n生成PDF报告','```一页PDF```\n生成PDF','生成PDF报告，参考一页.pdf'])assert.equal(generatedPdfPageLimit(message),null,message);
 assert.equal(generatedPdfPageLimit(['生成一页PDF','PDF允许分页']),null);assert.equal(generatedPdfPageLimit(['生成一页PDF','补充：不要改动原件']),1);
 assert.doesNotThrow(()=>assertPdfPageLimit(1,1));assert.doesNotThrow(()=>assertPdfPageLimit(2,null));for(const count of [0,2,NaN])assert.throws(()=>assertPdfPageLimit(count,1),{code:'PDF_PAGE_LIMIT_FAILED'});
});
test('生成PDF的实际页数约束传到交付；超页失败不发布完成声明，续跑保留同一任务',async()=>{
 const s={id:'page-limit',interactionMode:'work',files:[],messages:[]},db={sessions:[s],jobs:[]};let builds=0,analyses=0,audits=0,actual=2;
 const assistant=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,askAI:async(_id,_prompt,schema)=>schema.properties.ready?(audits++,{ready:true,checks:[{id:'request',status:'passed',reason:'合成内容已核对'}]}):(analyses++,{answer:'已生成一页PDF。',files:[{title:'说明',format:'pdf',body:'合成测试，未知数量仍未知。'}]}),artifact:async(_t,_f,_b,_c,_r,_s,_p,_e,options)=>{builds++;assert.equal(options.pdfPageLimit,1);assertPdfPageLimit(actual,options.pdfPageLimit);options.onContentVerified({pageCount:actual,contentVerified:true,allPagesReviewed:true});return{id:'result',name:'说明.pdf'};}});
 const settled=async()=>{for(let i=0;i<150;i++){if(['failed','completed'].includes(db.jobs[0]?.status))return;await new Promise(r=>setTimeout(r,2));}throw Error('未结束');};
 await assistant.submit(s.id,{message:'生成一页PDF说明，并逐项核对。'});await settled();const j=db.jobs[0];assert.equal(j.status,'failed');assert.equal(j.errorCode,'PDF_PAGE_LIMIT_FAILED');assert.equal(j.files.length,0);assert.equal(s.messages.some(m=>m.role==='assistant'),false);assert.equal(j.canResume,true);
 const before={analyses,audits};actual=1;await new Promise(r=>setTimeout(r,2));assistant.continue(j.id);await settled();assert.equal(j.status,'completed');assert.equal(db.jobs.length,1);assert.equal(j.files.length,1);assert.equal(builds,2);assert.deepEqual({analyses,audits},before);assert.equal(s.messages.filter(m=>m.role==='assistant').length,1);
});
test('旧续跑检查点不能把已生成的两页PDF当成一页成果，不覆盖或删除原候选',async()=>{
 const candidate=storedArtifact({id:'prior-pdf',name:'旧说明.pdf'}),j={id:'legacy-page-limit',sessionId:'legacy',type:'general',interactionMode:'work',message:'生成一页PDF说明',status:'failed',canResume:true,fileIds:[],files:[candidate],deliveryFormats:['pdf'],checkpoint:{stage:'delivery',nextFileIndex:1,result:{answer:'已完成一页PDF。',files:[{title:'说明',format:'pdf',body:'旧候选正文'}]},contentChecks:{0:{pageCount:2,contentVerified:true}}}},s={id:'legacy',interactionMode:'work',files:[],messages:[]},db={jobs:[j],sessions:[s]};let calls=0;
 const assistant=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,askAI:async()=>{calls++;throw Error('不应重新调用');},artifact:async()=>{calls++;throw Error('不应覆盖');}});
 await bindDeliveryArtifact(j,candidate,0,j.checkpoint.result.files[0]);
 assistant.continue(j.id);for(let i=0;i<100&&!['failed','completed'].includes(j.status);i++)await new Promise(r=>setTimeout(r,2));assert.equal(j.status,'failed');assert.equal(j.errorCode,'PDF_PAGE_LIMIT_UNVERIFIED');assert.equal(calls,0);assert.deepEqual(j.files,[candidate]);assert.equal(s.messages.some(m=>m.role==='assistant'),false);
});
