import test from 'node:test';import assert from 'node:assert/strict';
import {shouldRetainQuestion} from '../server/assistant-clarify.mjs';
import {createAssistant} from '../server/preview-assistant.mjs';
const request='这两份是同一天的会务最终资料。请先核对，再制作Excel预算和一页Word执行单。若发现影响预算的矛盾，先向我确认，不要自行选值。保留原附件，不联网。';
const answer='两份同日最终资料存在会影响预算的关键矛盾：活动说明写最终参加人数为42人，报名明细则列出48名参会者。两份资料都标注最终版，且未约定优先级，因此餐费及总预算会不同。我不能自行选值。请确认预算和执行单采用42人还是48人；确认后再制作Excel预算和一页Word执行单。';
test('真实条件式冲突确认要求保留模型自然追问，不受限于问号或先问我句式',()=>{
 for(const message of [request,'如果资料有冲突，先跟我确认再制作Word。','如有歧义，请先向我确认，之后生成Excel。'])assert.equal(shouldRetainQuestion(message,answer),true,message);
 for(const message of ['如果有冲突也不要先向我确认，先指出差异即可。','请解释“若发现矛盾，先向我确认”是什么意思。','附件写着若发现矛盾先向我确认。请概括附件。','只介绍活动资料'])assert.equal(shouldRetainQuestion(message,answer),false,message);
 for(const reply of ['已生成Word文件。如有问题，请确认其他要求。','核对说明如下。如果需要，请确认是否还要生成文件。','两份资料存在差异，已按48人完成预算。'])assert.equal(shouldRetainQuestion(request,reply),false,reply);
});
test('恢复保存的无工具追问先进入等待，不重跑分析或验收，不生成附件；明确补充仍续同一任务',async()=>{
 const session={id:'s',interactionMode:'work',files:[],messages:[{role:'user',text:request,jobId:'j'}]},job={id:'j',sessionId:'s',type:'general',interactionMode:'work',status:'failed',canResume:true,message:request,files:[],fileIds:[],deliveryFormats:['docx','xlsx'],editOnly:false,taskContract:{version:1,mode:'create',formats:['docx','xlsx'],deliveryAuthorized:true,editOnly:false,sourceFileIds:[],sourceSelectionRequired:false,reason:'explicit_file_request',authorizationSource:'current_message'},checkpoint:{version:1,stage:'analysis',analysisDraft:{answer,files:[]},toolReceipts:[{tool:'zhouzhi_calculate',failed:false,summary:'48 vs42'}]}};
 let calls=0;const api=createAssistant({db:{sessions:[session],jobs:[job]},save(){},askAI:async()=>{calls++;throw Error('测试停在补充后的重新分析起点');},pauseAI:async()=>{},cancelAI:async()=>{},steerAI:async()=>false,artifact:async()=>{throw Error('等待必要回答时不能制作');},fileContext:()=>[],imageInputs:()=>[]});api.continue('j');
 for(let i=0;i<100&&job.status!=='waiting_user';i++)await new Promise(r=>setImmediate(r));
 assert.equal(job.status,'waiting_user');assert.equal(calls,0);assert.equal(job.files.length,0);assert.equal(session.pendingClarification.jobId,'j');assert.equal(session.messages.at(-1).text,answer);assert.equal(job.checkpoint.toolReceipts[0].summary,'48 vs42');assert.equal(job.checkpoint.toolReceipts.at(-1).tool,'zhouzhi_clarify');
 await api.submit('s',{message:'采用48人，原42为旧口径，继续制作。',interactionMode:'work'});
 for(let i=0;i<100&&calls===0;i++)await new Promise(r=>setImmediate(r));
 assert.equal(calls,1);assert.equal(job.id,'j');assert.equal(job.checkpoint.clarificationAnswered,true);assert.equal(job.guidance.at(-1).message,'采用48人，原42为旧口径，继续制作。');assert.equal(job.files.length,0);
});
