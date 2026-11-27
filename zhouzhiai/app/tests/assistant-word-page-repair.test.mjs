import test from 'node:test';import assert from 'node:assert/strict';
import {createAssistant} from './helpers/assistant-artifact-storage.mjs';
const wait=async predicate=>{for(let i=0;i<1000&&!predicate();i++)await new Promise(r=>setTimeout(r,2));assert.ok(predicate());};
test('真实超页反馈触发一次重新规划并独立重审，同一任务只交付一个文件',async()=>{
 for(const alwaysFail of [false,true]){
  const session={id:'one-page',interactionMode:'work',files:[],messages:[]},db={sessions:[session],jobs:[]};let analysis=0,audits=0,writes=0;
  const api=createAssistant({db,save(){},fileContext:()=>[],imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,askAI:async(_id,prompt,schema)=>{
   if(schema.properties.ready){audits++;return{ready:true,checks:[{id:'request',status:'passed',reason:'原要求、10分钟及未定姓名空栏均保留'}]};}
   analysis++;if(analysis===2){assert.match(prompt,/实际为2页/);assert.match(prompt,/不得删减用户指定项目/);assert.match(prompt,/不缩小字号/);}return{answer:'已准备好一页议程',files:[{title:'议程',format:'docx',body:analysis===1?'冗长的可选说明。10分钟，日期：________，姓名：________':'10分钟，日期：________，姓名：________',columns:[],rows:[],presentation:null}]};
  },artifact:async(_title,_format,body,_columns,_rows,_scope,_presentation,_extra,options)=>{
   writes++;assert.equal(options.wordPageLimit,1);if(writes===1||alwaysFail)throw Object.assign(Error('要求一页，实际2页'),{code:'WORD_PAGE_LIMIT_FAILED',actualPages:2});assert.equal(body,'10分钟，日期：________，姓名：________');options.onContentVerified({pageCount:1,pageLimit:1,pageLimitVerified:true});return{id:options.artifactId,name:'议程.docx'};
  }});
  await api.submit(session.id,{message:'生成一页Word交接议程，10分钟，日期和姓名空着'});await wait(()=>db.jobs[0]?.status!=='running'&&db.jobs[0]?.status!=='queued');const j=db.jobs[0];
  assert.equal(analysis,2);assert.equal(audits,2);assert.equal(writes,2);assert.equal(j.checkpoint.generatedWordPageRepairs.length,1);
  assert.equal(j.status,alwaysFail?'failed':'completed');assert.equal(j.files.length,alwaysFail?0:1);assert.equal(session.messages.filter(m=>m.role==='assistant').length,alwaysFail?0:1);
 }
});
test('超页在独立审核前被发现；只审核可制作草稿，不发布候选且修复仍有上限',async()=>{
 for(const alwaysFail of [false,true]){
  const session={id:'preflight',interactionMode:'work',files:[],messages:[]},db={sessions:[session],jobs:[]};let analyses=0,audits=0,writes=0,preflights=0;
  const api=createAssistant({db,save(){},fileContext:()=>[],imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,
   prepareWordDraft:async(f,options)=>{preflights++;assert.equal(options.pageLimit,1);assert.equal(db.jobs[0].files.length,0);if(f.body.startsWith('LONG')||alwaysFail)throw Object.assign(Error('two pages'),{code:'WORD_PAGE_LIMIT_FAILED',actualPages:2});return {pageCount:1,pageLimitVerified:true,key:'private-candidate'};},
   askAI:async(_id,prompt,schema)=>{if(schema.properties.ready){audits++;assert.match(prompt,/SHORT/);assert.doesNotMatch(prompt,/LONG/);return {ready:true,checks:[{id:'request',status:'passed',reason:'10分钟、三人和空栏保留'}]};}analyses++;return {answer:'已制作',files:[{title:'议程',format:'docx',body:(analyses===1?'LONG':'SHORT')+' 10分钟，三人，日期：________',columns:[],rows:[],presentation:null}]};},
   artifact:async(_t,_f,_b,_c,_r,_s,_p,_e,options)=>{writes++;options.onContentVerified({pageCount:1,pageLimit:1,pageLimitVerified:true,allPagesReviewed:true});return {id:options.artifactId,name:'议程.docx'};}
  });
  await api.submit(session.id,{message:'生成一页Word交接议程，10分钟，三人，日期空着'});await wait(()=>['completed','failed'].includes(db.jobs[0]?.status));const j=db.jobs[0];
  assert.equal(analyses,2);assert.equal(preflights,2);assert.equal(audits,alwaysFail?0:1);assert.equal(writes,alwaysFail?0:1);assert.equal(j.files.length,alwaysFail?0:1);assert.equal(j.checkpoint.generatedWordPageRepairs.length,1);assert.equal(j.checkpoint.generatedWordPageRepairs[0].beforeAudit,true);
 }
});
