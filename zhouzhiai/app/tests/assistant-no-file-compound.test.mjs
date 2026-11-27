import test from 'node:test';import assert from 'node:assert/strict';
import {taskContract} from '../server/assistant-task-contract.mjs';import {createAssistant} from '../server/preview-assistant.mjs';
test('compound no-file refusals dominate transformation verbs without gaining Office delivery authorization',()=>{
 const attachments=[{id:'p',name:'月度记录.pdf'},{id:'c',name:'修订记录.csv'},{id:'t',name:'核对口径.txt'}];for(const refusal of ['不生成或修改任何文件','不要生成或修改任何文件','不创建、编辑文件','不导出和修改附件','禁止制作并保存文件','不生成文件']){const c=taskContract('完整读取这三份附件，按口径应用修订，换算kg，只在对话正文列出结果。'+refusal+'，不联网。',[],{attachments});assert.equal(c.deliveryAuthorized,false,refusal);assert.deepEqual(c.formats,[],refusal);assert.equal(c.editOnly,false,refusal);}
 for(const message of ['附件中写着：“不生成或修改任何文件”，请生成Word总结。','附件中写着不生成或修改任何文件，请生成Word总结。','不修改文件的字体，按要求更新原Word正文。'])assert(taskContract(message,[],{attachments:[{id:'d',name:'原Word.docx'}]}).deliveryAuthorized,message);
});
test('actual work-mode readonly task keeps data tools and hard full-read contract, but cannot create attachments from negated edit words',async()=>{
 const files=[{id:'p',name:'月度记录.pdf',text:'源数量1000g'},{id:'c',name:'修订记录.csv',text:'月份,数量\n06,60000'},{id:'t',name:'核对口径.txt',text:'1000g=1kg'}],s={id:'s',interactionMode:'work',files,messages:[]},db={sessions:[s],jobs:[]};let artifacts=0;
 const api=createAssistant({db,save(){},fileContext:()=>[],imageInputs:()=>[],cancelAI:async()=>{},artifact:async()=>{artifacts++;throw Error('No files allowed');},askAI:async(_id,_prompt,schema,_images,_progress,_effort,options)=>{if(schema.properties.ready)return{ready:true,checks:[{id:'request',status:'passed',reason:'故障注入乐观审核，读取门禁仍须拒绝'}]};assert(!schema.properties.files);for(const f of files)assert((await options.tools.execute('zhouzhi_read_file',{id:f.id,offset:0,limit:20000},'read-'+f.id)).success);return{answer:'已读取原文；只在正文说明。'};}});
 await api.submit('s',{message:'完整读取这三份附件，应用修订并换算。只在对话正文列出结果，不生成或修改任何文件，不联网。'});for(let i=0;i<1000&&!['completed','failed'].includes(db.jobs[0]?.status);i++)await new Promise(r=>setTimeout(r,2));const j=db.jobs[0];assert.deepEqual(j.deliveryFormats,[]);assert.equal(artifacts,0);assert.deepEqual(j.files,[]);assert.equal(j.status,'failed');assert.equal(j.checkpoint.workPlan.steps[0].readMode,'complete');assert.deepEqual(j.checkpoint.workPlan.steps[0].fileIds,['p','c','t']);assert.equal(j.checkpoint.audit.verdict.ready,false); // PDF real pages were deliberately not provided.
});
test('next-task no-file instructions queue without cancelling current work; current-task restrictions still stop and rescope',async()=>{
 for(const next of [true,false]){let enter,release;const entered=new Promise(r=>enter=r),pending=new Promise(r=>release=r),s={id:'s',interactionMode:'work',files:[],messages:[]},db={sessions:[s],jobs:[]};const api=createAssistant({db,save(){},fileContext:()=>[],imageInputs:()=>[],cancelAI:async()=>{},artifact:async()=>{throw Error('Cancelled work cannot make artifacts');},askAI:async()=>{enter();await pending;return{answer:'cancelled',files:[]};}});
  await api.submit('s',{message:'生成Word工作说明。',requestId:'original-work'});await entered;const old=db.jobs[0];
  try{const receipt=await api.submit('s',{message:next?'下一轮解释一下，不生成或修改任何文件。':'本轮只回答，不生成或修改任何文件。',mode:'steer',requestId:'scope-change'});assert.equal(receipt.receipt,'queued');assert.equal(db.jobs.length,2);assert.equal(old.status,next?'running':'cancelled');assert.equal(db.jobs[1].status,'queued');assert.equal(old.checkpoint?.restartWithNewScope===true,!next);if(next)await api.stop(old.id);}
  finally{release();}
 }
});
