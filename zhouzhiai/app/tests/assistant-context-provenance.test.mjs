import test from 'node:test';import assert from 'node:assert/strict';
import {createAssistant} from './helpers/assistant-artifact-storage.mjs';
import {auditRequirements} from '../server/assistant-audit-state.mjs';
import {userConversationFacts} from '../server/assistant-context-provenance.mjs';
import {publicAssistantJob} from '../server/preview-search.mjs';
const history=()=>[{role:'user',text:'甲料12盒，每盒4支；乙料0支；丙料未记录。',jobId:'first'},{role:'assistant',text:'建议确认每盒换算，并补充安全库存。',jobId:'first'},{role:'user',text:'甲要50支，乙要6支，丙要9支。',jobId:'second'}];
test('工作分析和独立验收都区分用户事实与未采纳建议，保留历史而不发布私有快照',async()=>{
 const s={id:'context',interactionMode:'work',files:[],messages:history()},db={sessions:[s],jobs:[]};let done,analyses=0,audits=0;const terminal=new Promise(resolve=>done=resolve);
 const api=createAssistant({db,save(){if(['failed','completed'].includes(db.jobs[0]?.status))done();},fileContext:()=>[],imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,artifact:async()=>({id:'file',name:'交接.docx'}),askAI:async(_id,prompt,schema,_images,_progress,_effort,options)=>{
  assert.match(options.deliveryInstructions,/助理先前建议/);assert.match(options.deliveryInstructions,/具体矛盾/);
  if(schema.properties.ready){audits++;const summary=JSON.parse(prompt.slice(prompt.indexOf('\n')+1));assert.equal(summary.userConversationFacts.items.length,3);assert.ok(summary.userConversationFacts.items.some(x=>x.text.includes('乙料0支')));assert.ok(summary.userConversationFacts.items.every(x=>!x.text.includes('安全库存')));return{ready:true,checks:[{id:'request',status:'passed',reason:'用户事实已逐项核对'}]};}
  analyses++;assert.match(prompt,/建议确认每盒换算/);return{answer:'交接已制作',files:[{title:'交接',format:'docx',body:'甲48/50/2，乙0/6/6，丙未知/9/未知。',rows:[],columns:[],presentation:null}]};
 }});await api.submit(s.id,{message:'把刚才的情况做成Word交接单，丙料未知留空。'});await terminal;const j=db.jobs[0];assert.equal(j.status,'completed',j.error);assert.equal(analyses,1);assert.equal(audits,1);assert.equal(Object.hasOwn(publicAssistantJob(j),'checkpoint'),false);const before=auditRequirements(j,{},{});j.checkpoint.conversationFacts.items[0].text='改动后的用户事实';assert.notEqual(auditRequirements(j,{},{}),before);
});
test('用户快照排除助理建议、当前消息之后的排队请求和补充副本，并明确截断边界',()=>{
 const messages=[{role:'user',text:'长资料'.repeat(1000),jobId:'old'},{role:'assistant',text:'不得成为事实的建议',jobId:'old'},{role:'user',text:'当前任务',jobId:'current'},{role:'user',text:'补充通过guidance处理',jobId:'current',delivery:'steer'},{role:'user',text:'FUTURE_QUEUE_MUST_NOT_ENTER',jobId:'future'}];
 const packet=userConversationFacts(messages,'current',500);assert.equal(packet.totalMessages,2);assert.equal(packet.olderHistoryAvailable,true);assert.ok(packet.items.some(x=>x.truncated&&x.sourceMessageIndex===0));assert.ok(packet.items.some(x=>x.text==='当前任务'&&x.sourceMessageIndex===2));assert.ok(packet.items.every(x=>x.role==='user'));assert.ok(JSON.stringify(packet).length<700);assert.doesNotMatch(JSON.stringify(packet),/FUTURE_QUEUE|不得成为事实|补充通过/);messages[2].text='后来改变';assert.ok(packet.items.some(x=>x.text==='当前任务'));assert.deepEqual(userConversationFacts(messages,'missing').items,[]);
});
test('对话也收到来源边界，但保留澄清真实冲突和禁止附件的规则',async()=>{
 const s={id:'chat-context',interactionMode:'chat',files:[],messages:history()},db={sessions:[s],jobs:[]};let done;const terminal=new Promise(resolve=>done=resolve);const api=createAssistant({db,save(){if(['completed','failed'].includes(db.jobs[0]?.status))done();},fileContext:()=>[],imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,artifact(){throw Error('不生成附件');},askAI:async(_id,prompt,_schema,_images,_progress,_effort,options)=>{assert.match(options.deliveryInstructions,/用户已明确给出的数量/);assert.match(options.deliveryInstructions,/真实来源冲突/);assert.match(options.deliveryInstructions,/不生成文件/);assert.match(prompt,/安全库存/);return{answer:'甲48支、乙0支，丙数量待补。'};}});await api.submit(s.id,{message:'先说缺什么信息，不做文件。'});await terminal;assert.equal(db.jobs[0].status,'completed',db.jobs[0].error);assert.deepEqual(db.jobs[0].files,[]);
});
