import test,{after} from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import os from'node:os';import path from'node:path';
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-mode-test-'));process.env.TONGZHOU_DATA_DIR=directory;
const{createAssistant}=await import('./helpers/assistant-artifact-storage.mjs');
const{chatAnswerPreview,interactionMode}=await import('../server/assistant-modes.mjs');
const{publicAssistantSession}=await import('../server/assistant-context.mjs');
after(()=>fs.rmSync(directory,{recursive:true,force:true}));
const tick=()=>new Promise(r=>setImmediate(r));
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await tick();}assert.ok(fn(),'Expected mode lifecycle state');}
function harness({mode='chat',files=[],ask,steer=async()=>false}={}){
 const s={id:'s',name:'新对话',interactionMode:mode,files,messages:[]},db={sessions:[s],jobs:[]},calls=[];let artifacts=0,images=0;
 const assistant=createAssistant({db,save(){},askAI:async(...args)=>{calls.push(args);return ask?ask(...args):args[2].properties.ready?{ready:true,checks:[{id:'request',status:'passed',reason:'已核对'}]}:{answer:'自然的回答。'};},steerAI:steer,cancelAI:async()=>{},artifact:async(title,format)=>{artifacts++;return{id:'output',name:title+'.'+format};},fileContext:rows=>rows,imageInputs:()=>{images++;return[];}});
 return{assistant,s,db,calls,get artifacts(){return artifacts;},get images(){return images;}};
}
test('有旧附件的对话只走一次轻量回答，不带资料正文、不验收或生成文件',async()=>{
 const h=harness({files:[{id:'old',name:'旧采购表.xlsx',text:'不应读取的附件正文'}]});h.s.agentConversation={threadId:'old-work-thread',cwd:'/old-work'};
 await h.assistant.submit('s',{message:'简单解释一下这个概念'});await until(()=>h.db.jobs[0].status==='completed');
 const j=h.db.jobs[0];assert.equal(h.calls.length,1);assert.deepEqual(j.fileIds,[]);assert.equal(h.artifacts,0);assert.equal(h.images,0);assert.equal(j.checkpoint.workPlan,undefined);
 assert.doesNotMatch(h.calls[0][1],/不应读取的附件正文/);assert.equal(h.calls[0][6].conversation.threadId,undefined);assert.equal(h.calls[0][5],'low');assert.equal(h.calls[0][6].timeoutMs,0);
 const names=h.calls[0][6].tools.definitions.map(t=>t.name);assert.ok(names.includes('zhouzhi_history'));assert.ok(!names.some(n=>/plan|edit|file|ocr|semantic|design/.test(n)));
 const denied=await h.calls[0][6].tools.execute('zhouzhi_read_file',{id:'old',offset:0,limit:20},'forbidden');assert.equal(denied.success,false);
});
test('工作模式保留附件读取、任务验收和实际文件交付',async()=>{
 const h=harness({mode:'work',files:[{id:'input',name:'资料.txt',text:'需求正文'}],ask:async(_id,_text,schema)=>schema.properties.ready?{ready:true,checks:[{id:'request',status:'passed',reason:'草稿具备制作内容'}]}:{answer:'文档已做好。',files:[{title:'说明',format:'docx',body:'正文'}]}});
 await h.assistant.submit('s',{message:'根据附件制作Word文件'});await until(()=>h.db.jobs[0].status==='completed');assert.equal(h.artifacts,1);assert.ok(h.db.jobs[0].checkpoint.workPlan);assert.equal(h.calls.length,2);assert.ok(h.calls[0][6].tools.definitions.some(t=>t.name==='zhouzhi_read_file'));
});
test('对话模式明确文件请求仅提示切换，不调用生成或自动改变模式',async()=>{
 const h=harness();await h.assistant.submit('s',{message:'生成一个PPT文件'});await until(()=>h.db.jobs[0].status==='completed');assert.equal(h.calls.length,0);assert.equal(h.artifacts,0);assert.equal(h.s.interactionMode,'chat');assert.match(h.db.jobs[0].answer,/切换到“工作”/);
});
test('两种模式都遵守不联网要求，且没有固定的整轮超时',async()=>{
 for(const mode of['chat','work']){const h=harness({mode});await h.assistant.submit('s',{message:'不要联网，用两句话解释一个概念'});await until(()=>h.db.jobs[0].status==='completed');assert.equal(h.calls[0][6].allowWebSearch,false);assert.equal(h.calls[0][6].timeoutMs,0);assert.ok(!h.calls[0][6].tools.definitions.some(t=>t.name==='zhouzhi_read_web_source'));}
});
test('切换仅影响后续消息；已排队模式固定，补充仍归正在执行的工作',async()=>{
 let release;const h=harness({mode:'work',steer:async()=>true,ask:async()=>new Promise(r=>release=r)});
 await h.assistant.submit('s',{message:'写两句话'});await until(()=>h.calls.length===1);h.assistant.setMode('s','chat');
 await h.assistant.submit('s',{message:'你好',requestId:'queued-chat'});assert.equal(h.db.jobs[0].interactionMode,'work');assert.equal(h.db.jobs[1].interactionMode,'chat');
 await h.assistant.submit('s',{message:'第一句再简洁一点',mode:'steer'});assert.equal(h.db.jobs.length,2);assert.equal(h.db.jobs[0].guidance.length,1);
 h.assistant.setMode('s','work');release({answer:'第一轮完成。'});await until(()=>h.calls.length===2);assert.equal(h.db.jobs[1].interactionMode,'chat');assert.ok(h.calls[1][6].deliveryInstructions.includes('对话模式'));
 release({answer:'你好。'});await until(()=>h.db.jobs.every(j=>j.status==='completed'));
});
test('工作待补充时，对话不被当成原任务答案，之后仍可恢复工作',async()=>{
 const h=harness({mode:'work',ask:async()=>({answer:'请问这份介绍是给采购还是技术团队？'})});await h.assistant.submit('s',{message:'帮我写一份介绍，先问我发给谁'});await until(()=>h.db.jobs[0].status==='waiting_user');
 const pending=h.s.pendingClarification.jobId;h.assistant.setMode('s','chat');await h.assistant.submit('s',{message:'你好'});await until(()=>h.db.jobs[1]?.status==='completed');assert.equal(h.db.jobs[0].status,'waiting_user');assert.equal(h.s.pendingClarification.jobId,pending);
 h.assistant.setMode('s','work');await h.assistant.submit('s',{message:'给采购团队'});await until(()=>h.db.jobs[0].status==='completed');assert.equal(h.db.jobs.length,2);
});
test('轻量预览只发布已闭合正文段落，技术内容被抑制，取消后不接收旧片段',async()=>{
 let emit,release;const h=harness({ask:async(...args)=>{emit=args[4];return new Promise(r=>release=r);}});await h.assistant.submit('s',{message:'聊一聊'});await until(()=>!!emit);
 emit('{"answer":"第一段。\\n\\n第二',{itemId:'a'});assert.equal(h.db.jobs[0].answerPreview,'第一段。');
 await h.assistant.stop(h.db.jobs[0].id);emit('段。\\n\\n',{itemId:'a'});assert.equal(h.db.jobs[0].answerPreview,'第一段。');release({answer:'最终答复'});await until(()=>!h.db.jobs[0].answerPreview);assert.equal(h.s.messages.some(m=>m.role==='assistant'),false);
 const hidden=harness({ask:async(...args)=>{args[4]('{"answer":"gpt-6-secret\\n\\n');return{answer:'我是舟知。'};}});await hidden.assistant.submit('s',{message:'你是谁'});await until(()=>hidden.db.jobs[0].status==='completed');assert.equal(hidden.db.jobs[0].answerPreview,undefined);
 assert.equal(chatAnswerPreview('{"sources":[{"answer":"假正文\\n\\n"}]'), '');assert.equal(chatAnswerPreview('{"answer":"\\u4f60\\u597d\\n\\nunfinished\\u4'), '你好');assert.equal(chatAnswerPreview('{"answer":"不完整的一行'), '');
});
test('有待补充工作时，手动停止仍会暂停后续对话队列',async()=>{
 let finish,h;h=harness({mode:'work',ask:async id=>h.db.jobs.find(j=>j.id===id)?.message==='继续聊'?new Promise(r=>finish=r):{answer:'请问发给谁？'}});await h.assistant.submit('s',{message:'写一份介绍，先问我发给谁'});await until(()=>h.db.jobs[0].status==='waiting_user');
 h.assistant.setMode('s','chat');await h.assistant.submit('s',{message:'继续聊'});await until(()=>!!finish);const active=h.db.jobs[1];
 await h.assistant.submit('s',{message:'下一条对话'});const queued=h.db.jobs.at(-1);await h.assistant.stop(active.id);finish({answer:'迟到的回答'});await tick();assert.equal(queued.status,'queued');assert.equal(h.s.queuePausedByUser,true);assert.equal(h.db.jobs[0].status,'waiting_user');
 h.assistant.resume('s');await until(()=>queued.status==='completed');assert.equal(h.db.jobs[0].status,'waiting_user');
});
test('新模式参数严格验证；旧会话保留工作流程，原生线程信息不公开',()=>{
 assert.equal(interactionMode(undefined),'work');assert.equal(interactionMode(undefined,'chat'),'chat');for(const m of['auto',null,0,{}])assert.throws(()=>interactionMode(m));
 const h=harness();assert.throws(()=>h.assistant.setMode('s',undefined));assert.throws(()=>h.assistant.setMode('s','auto'));
 const safe=publicAssistantSession({...h.s,agentConversation:{threadId:'private'},chatConversation:{threadId:'also-private'}});assert.equal(safe.chatConversation,undefined);assert.equal(safe.agentConversation,undefined);assert.equal(safe.interactionMode,'chat');
});
