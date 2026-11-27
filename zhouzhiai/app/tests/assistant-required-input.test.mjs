import test from 'node:test';import assert from 'node:assert/strict';import {createAssistant} from '../server/preview-assistant.mjs';
test('未要求先问我时也可等待必要装数；只补24件仍续同一Excel任务而不丢失交付授权',async()=>{
 const request='这240件按附件报价一共要多少钱？请做一份可编辑的Excel采购预算，原报价留着。',reply='每箱24件，就按整箱采购算。',session={id:'s',interactionMode:'work',files:[],messages:[]},db={sessions:[session],jobs:[]};let calls=0,artifacts=0,waiting,continued;const paused=new Promise(r=>waiting=r),resumed=new Promise(r=>continued=r);
 const api=createAssistant({db,save(){if(db.jobs[0]?.status==='waiting_user')waiting();},pauseAI:async()=>{},cancelAI:async()=>{},steerAI:async()=>false,fileContext:()=>[],imageInputs:()=>[],artifact:async()=>{artifacts++;throw Error('本测试只核对澄清与续做边界');},askAI:async(_id,_prompt,_schema,_images,_progress,_effort,options)=>{
  calls++;if(calls===1){await options.tools.execute('zhouzhi_clarify',{question:'报价按箱，需求按件；每箱装多少件？',options:[]},'ask-pack');return{answer:'每箱装多少件？',files:[]};}
  continued();throw Error('测试已到达补充后的原任务分析起点');
 }});
 await api.submit('s',{message:request,interactionMode:'work'});await paused;const job=db.jobs[0];assert.equal(job.status,'waiting_user');assert.equal(calls,1);assert.equal(artifacts,0);assert.deepEqual(job.deliveryFormats,['xlsx']);assert.equal(job.taskContract.deliveryAuthorized,true);assert.equal(session.pendingClarification.jobId,job.id);
 await api.submit('s',{message:reply,interactionMode:'work'});await resumed;assert.equal(db.jobs.length,1);assert.equal(db.jobs[0],job);assert.equal(job.checkpoint.clarificationAnswered,true);assert.equal(job.guidance.at(-1).message,reply);assert.deepEqual(job.taskContract.formats,['xlsx']);assert.equal(job.taskContract.authorizationSource,'pending_clarification');assert.equal(job.taskContract.deliveryAuthorized,true);assert.equal(artifacts,0);assert.equal(session.pendingClarification,undefined);
});
