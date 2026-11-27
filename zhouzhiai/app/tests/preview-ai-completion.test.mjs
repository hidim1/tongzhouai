import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-completion-test-'));
process.env.TONGZHOU_DATA_DIR=dir;
const {askAI,previewAI,generalSchema,cancelAI,pauseAI,steerAI}=await import('../server/preview-ai.mjs');
const {matchesOutputSchema}=await import('../server/preview-result.mjs');
after(()=>fs.rmSync(dir,{recursive:true,force:true}));
const valid={answer:'已完成资料整理。',files:[]};
const reviewSchema={type:'object',properties:{acceptable:{type:'boolean'},problems:{type:'array',items:{type:'string'}},repairs:{type:'array',items:{type:'string'}}},required:['acceptable','problems','repairs'],additionalProperties:false};
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('快速估算协议错误保留内部草稿回调，失败先清理旧轮次再交给恢复流程',async t=>{
 const f=fixture(t);let draft='';
 const result=askAI('test-'+seq,'快速估算',reviewSchema,[],undefined,'low',{cleanupOnFailure:true,onResultText:text=>draft=text});
 const rejected=assert.rejects(result,{code:'AI_RESULT_FORMAT'});await flush();f.item({acceptable:'wrong',problems:[],repairs:[]});f.complete('completed');await rejected;
 assert.match(draft,/wrong/);assert.equal(f.calls.filter(c=>c.method==='interrupt').length,1);assert.equal(f.calls.filter(c=>c.method==='turn/start').length,1);
});
let seq=0;
function fixture(t,options={}){
 const originals={connect:previewAI.connect,request:previewAI.request,interrupt:previewAI.interrupt};
 const threadId='completion-'+(++seq),turnId='turn-'+seq,calls=[],phases=[];
 previewAI.connect=async()=>{previewAI.status.authenticated=true;};
 previewAI.request=async(method,params)=>{calls.push({method,params});if(method==='thread/start')return{thread:{id:threadId}};if(method==='turn/start'){if(options.startReply)await options.startReply;if(options.results){const index=calls.filter(c=>c.method==='turn/start').length-1;setImmediate(()=>{previewAI.emit('event',{method:'item/completed',params:{threadId,turnId,item:{type:'agentMessage',phase:'final_answer',text:JSON.stringify(options.results[index])}}});});}return{turn:{id:turnId}};}if(method==='turn/steer')return{turnId};throw Error(method);};
 previewAI.interrupt=async(...params)=>{calls.push({method:'interrupt',params});};
 t.after(()=>Object.assign(previewAI,originals));
 const start=(overrides={})=>askAI('test-'+seq,'整理资料',generalSchema,[],undefined,'medium',{timeoutMs:0,completeOnFinal:true,onPhase:phase=>phases.push(phase),...overrides});
 const emit=(method,params={})=>previewAI.emit('event',{method,params:{threadId,turnId,...params}});
 const item=(value=valid,phase='final_answer')=>emit('item/completed',{item:{type:'agentMessage',phase,text:typeof value==='string'?value:JSON.stringify(value)}});
 const complete=status=>emit('turn/completed',{turn:{status}});
 return{start,emit,item,complete,calls,phases,threadId,turnId};
}
test('有有效进展的通用任务超过八分钟仍继续，正式结果无需等缺失的结束事件',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);let settled=false;
 const result=f.start().then(v=>{settled=true;return v;});await flush();
 for(let i=0;i<3;i++){t.mock.timers.tick(240000);previewAI.emit('activity',{threadId:f.threadId,turnId:f.turnId});await flush();}assert.equal(settled,false);assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);
 f.item();assert.deepEqual(await result,valid);f.complete('completed');t.mock.timers.tick(5001);
 assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);
});
test('内部视觉检查没有answer字段也可正式交付，不触发聊天格式纠正',async t=>{
 const f=fixture(t),result=askAI('test-'+seq,'核对排版',reviewSchema,[],undefined,'low',{timeoutMs:0,completeOnFinal:true});await flush();
 const value={acceptable:true,problems:[],repairs:[]};f.item({...value,sources:[]});assert.deepEqual(await result,value);f.complete('completed');
 assert.equal(f.calls.filter(c=>c.method==='turn/start').length,1);assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,0);
});
test('动态资料工具响应仅交给对应活跃会话，继续会话使用resume不重建历史',async t=>{
 const f=fixture(t),responses=[],original=previewAI.respond;previewAI.respond=(id,value)=>responses.push({id,value});t.after(()=>previewAI.respond=original);
 let called;const tools={definitions:[{type:'function',name:'read_current',description:'读取当前资料',inputSchema:{type:'object',properties:{},required:[],additionalProperties:false}}],execute:async(...args)=>{called=args;return{success:true,contentItems:[{type:'inputText',text:'当前资料内容'}]};}};
 let conversation;const result=f.start({tools,conversation:{cwd:path.join(dir,'preview','conversations','test')},onConversation:value=>conversation=value});await flush();
 assert.equal(f.calls.find(c=>c.method==='thread/start').params.dynamicTools.length,1);
 previewAI.emit('approval',{id:44,method:'item/tool/call',params:{threadId:f.threadId,turnId:f.turnId,tool:'read_current',arguments:{},callId:'receipt'}});await flush();assert.deepEqual(called,['read_current',{},'receipt']);assert.equal(responses[0].value.success,true);
 previewAI.emit('approval',{id:45,method:'item/tool/call',params:{threadId:'another-account',turnId:f.turnId,tool:'read_current',arguments:{},callId:'wrong'}});assert.equal(responses[1].value.success,false);
 f.item();await result;f.complete('completed');assert.equal(conversation.threadId,f.threadId);
 const request=previewAI.request;previewAI.request=async(method,params)=>method==='thread/resume'?(f.calls.push({method,params}),{thread:{id:f.threadId}}):request(method,params);
 const next=f.start({tools,conversation});await flush();assert.equal(f.calls.filter(c=>c.method==='thread/start').length,1);assert.equal(f.calls.filter(c=>c.method==='thread/resume').length,1);f.item();await next;f.complete('completed');
});
test('进度正文即使是完整JSON也不要求收尾，不把进度当作结果',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);let settled=false;const result=f.start().then(v=>{settled=true;return v;});await flush();
 f.item('正在搜索公开资料','commentary');f.item('{"answer":"未结束"','commentary');f.item({...valid,answer:'我先核实几家主流泵厂家的官方网站，并按国内、国际分类整理。'},'commentary');
 t.mock.timers.tick(90001);await flush();assert.equal(settled,false);assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,0);assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);
 f.item();assert.deepEqual(await result,valid);f.complete('completed');
});
test('工具定义升级才迁移原生会话，保留应用历史可访问，不复用过期定义',async t=>{
 const f=fixture(t);let conversation;const tools={definitions:[{name:'read_v1'}],execute(){}};const result=f.start({tools,conversation:{cwd:path.join(dir,'preview','conversations','migration')},onConversation:value=>conversation=value});await flush();f.item();await result;f.complete('completed');assert.ok(conversation.toolsSignature);
 const next=f.start({tools:{...tools,definitions:[{name:'read_v2'}]},conversation});await flush();assert.equal(f.calls.filter(c=>c.method==='thread/start').length,2);assert.equal(f.calls.filter(c=>c.method==='thread/resume').length,0);f.item();await next;f.complete('completed');
});
test('正式结果结束事件丢失时只清理已交付的线程，不继续空等',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);const result=f.start();await flush();f.item();await result;t.mock.timers.tick(5001);await flush();
 assert.deepEqual(f.calls.filter(c=>c.method==='interrupt').map(c=>c.params),[[f.threadId,f.turnId]]);
});
test('进度早于turn/start返回也不能触发提前收尾',async t=>{
 let unblock;const f=fixture(t,{startReply:new Promise(resolve=>unblock=resolve)});const result=f.start();await flush();f.item(valid,'commentary');assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,0);
 unblock();await flush();assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,0);f.item();await result;f.complete('completed');
});
test('旧版无phase结果支持完成事件，空消息不会覆盖有效结果',async t=>{
 const f=fixture(t);const result=f.start();await flush();f.item(valid,null);f.item(' ',null);f.complete('completed');assert.deepEqual(await result,valid);
});
test('未声明最终阶段的空白消息忽略，不提前纠正正在检索的任务',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);let settled=false;const result=f.start().then(v=>{settled=true;return v;});await flush();f.item(' ',null);f.item('',null);
 t.mock.timers.tick(90001);await flush();assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,0);assert.equal(settled,false);
 f.item(valid,'commentary');assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,0);f.item();await result;f.complete('completed');
});
test('正式结果结构无效不得交付',async t=>{
 const f=fixture(t,{results:[{answer:42,files:[]},{answer:42,files:[]}]});
 await assert.rejects(f.start(),/答复格式/);assert.equal(f.calls.filter(c=>c.method==='turn/start').length,2);assert.equal(f.calls.filter(c=>c.method==='interrupt').length,2);
});
test('有效正文附带来源不失败，来源通过内部回调接收而非对话输出',async t=>{
 const f=fixture(t);let sources;
 const result=f.start({onReferences:value=>sources=value});await flush();
 f.item({...valid,sources:[{title:'公开参考',url:'https://example.com/reference',date:'2026-10-11'}]});
 assert.deepEqual(await result,valid);assert.equal(sources[0].publishedAt,'2026-10-11');assert.equal(f.calls.filter(c=>c.method==='turn/start').length,1);f.complete('completed');
});
test('无效格式只纠正一次，保留原任务，不重复联网和生成附件',async t=>{
 const f=fixture(t,{results:[{answer:42},valid]});
 assert.deepEqual(await f.start({allowWebSearch:true}),valid);
 const threads=f.calls.filter(c=>c.method==='thread/start'),turns=f.calls.filter(c=>c.method==='turn/start');
 assert.equal(threads.length,2);assert.equal(threads[0].params.config.web_search,'live');assert.equal(threads[1].params.config.web_search,'disabled');
 assert.match(turns[1].params.input[0].text,/不要重复联网/);assert.match(turns[1].params.input[0].text,/上一轮结果/);f.complete('completed');
});
test('最终阶段名误写成JSON字段时只做严格结构纠正，不重跑工具且保留未通过结论',async t=>{
 const {taskAuditSchema:schema}=await import('../server/assistant-workflow.mjs');const verdict={ready:false,checks:[{id:'request',status:'missing',reason:'尚有遗漏，须补齐'}]};
 const f=fixture(t,{results:[{...verdict,final_answer:'错误增加的字段'},{...verdict,sources:[]}]}),tools={definitions:[{name:'check_source'}],execute(){throw Error('格式纠正不应执行工具');}};
 const result=await askAI('test-'+seq,'核对原始要求',schema,[],undefined,'low',{timeoutMs:0,completeOnFinal:true,privateResult:true,allowWebSearch:true,tools});assert.deepEqual(result,verdict);
 const threads=f.calls.filter(c=>c.method==='thread/start'),turns=f.calls.filter(c=>c.method==='turn/start');assert.equal(turns.length,2);assert.equal(threads[0].params.dynamicTools.length,1);assert.equal(threads[1].params.dynamicTools,undefined);assert.equal(threads[1].params.config.web_search,'disabled');assert.match(turns[1].params.input[0].text,/\["ready","checks","sources"\]/);assert.match(turns[1].params.input[0].text,/不是本轮JSON字段/);assert.match(turns[1].params.input[0].text,/不能为了通过格式/);f.complete('completed');
});
test('未完成任务仍可手动停止，并忽略迟到结果',async t=>{
 const f=fixture(t);const result=f.start();const rejected=assert.rejects(result,/已停止任务/);await flush();await cancelAI('test-'+seq);await rejected;f.item();f.complete('completed');
 assert.equal(f.calls.filter(c=>c.method==='interrupt').length,1);
});
test('turn/start回执延迟时手动停止不使用空turn id，收到回执后清理对应任务',async t=>{
 let unblock;const f=fixture(t,{startReply:new Promise(resolve=>unblock=resolve)});const result=f.start();const rejected=assert.rejects(result,/已停止任务/);await flush();await cancelAI('test-'+seq);
 assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);unblock();await rejected;assert.deepEqual(f.calls.find(c=>c.method==='interrupt').params,[f.threadId,f.turnId]);
});
test('连接断开正常失败，不无限等待',async t=>{
 const f=fixture(t);const result=f.start();const rejected=assert.rejects(result,/连接断开/);await flush();previewAI.emit('disconnected',new Error('连接断开'));await rejected;
});
test('可重试错误不会结束任务，最终错误仍及时结束',async t=>{
 const f=fixture(t);const result=f.start();const rejected=assert.rejects(result,/连接异常/);await flush();f.emit('error',{willRetry:true,error:{message:'短暂异常'}});f.emit('error',{willRetry:false,error:{message:'连接异常'}});await rejected;
});
test('工程任务保留原八分钟限制，不启用通用任务收尾逻辑',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);const result=f.start({timeoutMs:480000,completeOnFinal:false});const rejected=assert.rejects(result,/超过8分钟/);await flush();f.item();t.mock.timers.tick(480001);await rejected;
});
test('普通用户内部信息检查仍在正式交付之前生效',async t=>{
 const f=fixture(t);const previous=process.env.ZHOUZHI_MEMBER_MODE;process.env.ZHOUZHI_MEMBER_MODE='1';t.after(()=>previous===undefined?delete process.env.ZHOUZHI_MEMBER_MODE:process.env.ZHOUZHI_MEMBER_MODE=previous);
 const result=f.start();const rejected=assert.rejects(result,/内部信息/);await flush();f.item({answer:'codex',files:[]});await rejected;
});
test('进度仅使用固定业务提示，不把检索参数或回复原文传给前端',async t=>{
 const f=fixture(t);const result=f.start();await flush();f.emit('item/started',{item:{type:'webSearch',query:'不应显示'}});f.emit('item/completed',{item:{type:'webSearch',query:'不应显示'}});f.item('包含技术细节的处理中原文','commentary');f.item();await result;f.complete('completed');
 assert.deepEqual(f.phases,['正在检索公开资料','正在核对检索资料并整理答复']);
});
test('结构校验拒绝多余字段、类型错误和继承属性',()=>{
 assert.equal(matchesOutputSchema(valid,generalSchema),true);
 assert.equal(matchesOutputSchema({...valid,answer:1},generalSchema),false);
 assert.equal(matchesOutputSchema({...valid,extra:true},generalSchema),false);
 assert.equal(matchesOutputSchema(JSON.parse('{"answer":"a","files":[],"toString":"x"}'),generalSchema),false);
});
test('只有智能工作助理取消固定时限，页面进度与手动停止保留',()=>{
 const routes=fs.readFileSync(new URL('../server/preview-assistant.mjs',import.meta.url),'utf8');
 assert.match(routes,/timeoutMs:0/);
 assert.match(routes,/allowWebSearch:allowTaskSearch\(j.message\),timeoutMs:0,completeOnFinal:true,onPhase:/);
 const view=fs.readFileSync(new URL('../src/Preview.tsx',import.meta.url),'utf8');
 assert.match(view,/generalProgress/);assert.match(view,/思考中…/);assert.match(view,/onStop=\{\(\)=>void stopGeneral\(\)\}/);
 const controls=fs.readFileSync(new URL('../src/AssistantControls.tsx',import.meta.url),'utf8');
 assert.match(controls,/停止回答/);assert.match(controls,/stop\?onStop\(\)/);
});
test('用户引导使用实际活跃回合，未交付草稿修订后才完成，结束后不假接收',async t=>{
 const f=fixture(t);const result=f.start();await flush();
 assert.equal(await steerAI('test-'+seq,'更简短一点'),true);
 const call=f.calls.find(c=>c.method==='turn/steer');assert.equal(call.params.expectedTurnId,f.turnId);assert.match(call.params.input[0].text,/更简短一点/);
 assert.equal(f.calls.filter(c=>c.method==='turn/start').length,1);f.item();await flush();await flush();
 assert.equal(f.calls.filter(c=>c.method==='turn/start').length,2);assert.match(f.calls.filter(c=>c.method==='turn/start')[1].params.input[0].text,/更简短一点/);
 f.item();await result;f.complete('completed');
 assert.equal(await steerAI('test-'+seq,'来晚的补充'),false);
});
test('回合开始回执尚未到达时，不向未知回合发送引导',async t=>{
 let unblock;const f=fixture(t,{startReply:new Promise(r=>unblock=r)});const result=f.start();await flush();
 assert.equal(await steerAI('test-'+seq,'更简短'),false);assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,0);
 unblock();await flush();f.item();await result;f.complete('completed');
});
test('引导确认晚于正式答复时返回未接收，不能假显示本轮已补充',async t=>{
 const f=fixture(t),old=previewAI.request;let acknowledge;
 previewAI.request=async(method,p)=>method==='turn/steer'?new Promise(r=>acknowledge=r):old(method,p);
 const result=f.start();await flush();const guidance=steerAI('test-'+seq,'来晚的指导');await flush();
 f.item();await result;acknowledge({turnId:f.turnId});assert.equal(await guidance,false);f.complete('completed');
});
test('一次格式纠正会保留已接受的用户引导，不重复联网',async t=>{
 const f=fixture(t),result=f.start();await flush();await steerAI('test-'+seq,'正文只写两句话');
 f.item({answer:42});await flush();await flush();
 const requests=f.calls.filter(c=>c.method==='turn/start');assert.equal(requests.length,2);assert.match(requests[1].params.input[0].text,/正文只写两句话/);
 f.item();await result;f.complete('completed');
});

test('空白恢复请求失败保留系统错误码，不吞错或等待用户补充',async t=>{
 const f=fixture(t),request=previewAI.request;
 previewAI.request=async(method,p)=>{if(method==='turn/steer')throw Error('no active turn');return request(method,p);};
 const result=f.start({responseRetry:1}),rejected=assert.rejects(result,error=>error.code==='AI_RECOVERY_FAILED');await flush();
 f.item('','final_answer');await rejected;f.item();f.complete('completed');
 assert.equal(f.calls.filter(c=>c.method==='turn/start').length,1);assert.equal(f.calls.filter(c=>c.method==='interrupt').length,1);
 assert.equal(await steerAI('test-'+seq,'迟到的补充'),false);
});
test('恢复引导回执属于其他回合时及时失败',async t=>{
 const f=fixture(t),request=previewAI.request;
 previewAI.request=async(method,p)=>method==='turn/steer'?{turnId:'another-turn'}:request(method,p);
 const result=f.start({responseRetry:1}),rejected=assert.rejects(result,{code:'AI_RECOVERY_FAILED'});await flush();f.item('','final_answer');await rejected;
});
test('正式结果已到达后迟到的恢复拒绝不会推翻交付',async t=>{
 const f=fixture(t),request=previewAI.request;let failSteer;
 previewAI.request=async(method,p)=>method==='turn/steer'?new Promise((_,reject)=>failSteer=reject):request(method,p);
 const result=f.start();await flush();f.item('','final_answer');await flush();f.item();assert.deepEqual(await result,valid);
 failSteer(Error('late failure'));await flush();f.complete('completed');assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);
});
test('明确最终空白回复只纠正一次，恢复耗尽后有界结束',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);
 const result=f.start({responseRetry:1}),rejected=assert.rejects(result,{code:'AI_EMPTY_RESPONSE'});await flush();f.item('','final_answer');await flush();
 t.mock.timers.tick(60000);f.item('','final_answer');t.mock.timers.tick(30001);await rejected;
 assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,1);assert.equal(f.calls.filter(c=>c.method==='interrupt').length,1);
 f.item();f.complete('completed');t.mock.timers.tick(90001);await flush();assert.equal(f.calls.filter(c=>c.method==='interrupt').length,1);
});
test('进度和真实检索结束后继续等待正文，不从工具结束启动90秒收尾倒计时',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);let settled=false;
 const result=f.start().then(value=>{settled=true;return value;});await flush();
 f.item({...valid,answer:'我先核实几家主流泵厂家的官网。'},'commentary');
 f.emit('item/started',{item:{id:'search-1',type:'webSearch'}});f.item('',null);
 t.mock.timers.tick(900000);await flush();assert.equal(settled,false);
 f.emit('item/completed',{item:{id:'search-1',type:'webSearch'}});t.mock.timers.tick(120000);await flush();assert.equal(settled,false);assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,0);
 f.item();assert.deepEqual(await result,valid);f.complete('completed');
});
test('实际资料工具暂停空白恢复，完成后给予正常响应等待而非90秒限制',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t),respond=previewAI.respond;previewAI.respond=()=>{};t.after(()=>previewAI.respond=respond);
 let finishTool;const tools={definitions:[{name:'read_slow'}],execute:()=>new Promise(resolve=>finishTool=resolve)};
 const result=f.start({tools});await flush();f.item('','final_answer');
 previewAI.emit('approval',{id:99,method:'item/tool/call',params:{threadId:f.threadId,turnId:f.turnId,tool:'read_slow',arguments:{},callId:'slow'}});await flush();
 t.mock.timers.tick(900000);await flush();assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);
 finishTool({success:true,contentItems:[]});await flush();t.mock.timers.tick(120000);await flush();assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);f.item();await result;f.complete('completed');
});
test('断线清理恢复看门狗并保留断线错误分类',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t),result=f.start(),rejected=assert.rejects(result,{code:'AI_DISCONNECTED'});
 await flush();f.item('',null);previewAI.emit('disconnected',Error('连接断开'));await rejected;
 const count=f.calls.filter(c=>c.method==='interrupt').length;t.mock.timers.tick(900001);await flush();assert.equal(f.calls.filter(c=>c.method==='interrupt').length,count);
});
test('取消恢复中的任务清理计时器与迟到回执',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t),request=previewAI.request;let acknowledge;
 previewAI.request=async(method,p)=>method==='turn/steer'?new Promise(resolve=>acknowledge=resolve):request(method,p);
 const result=f.start(),rejected=assert.rejects(result,{code:'AI_CANCELLED'});await flush();f.item('','final_answer');await cancelAI('test-'+seq);await rejected;
 acknowledge({turnId:f.turnId});t.mock.timers.tick(900001);await flush();assert.equal(f.calls.filter(c=>c.method==='interrupt').length,1);
});
test('服务端turn内嵌旧回合ID的迟到结束事件不结束当前任务',async t=>{
 const f=fixture(t);let settled=false;const result=f.start().then(value=>{settled=true;return value;});await flush();
 previewAI.emit('event',{method:'turn/completed',params:{threadId:f.threadId,turn:{id:'previous-turn',status:'completed'}}});
 await flush();assert.equal(settled,false);f.item();await result;f.complete('completed');
});
test('中断回执丢失不能把已判定的失败重新挂起',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);previewAI.interrupt=()=>new Promise(()=>{});
 const result=f.start({responseRetry:1}),rejected=assert.rejects(result,{code:'AI_EMPTY_RESPONSE'});await flush();f.item('','final_answer');await flush();
 t.mock.timers.tick(90001);await flush();t.mock.timers.tick(5001);await rejected;
});
test('底层请求的机器可读错误码不会被脱敏包装丢弃',async t=>{
 const f=fixture(t),request=previewAI.request;
 previewAI.request=async(method,p)=>{if(method==='turn/start')throw Object.assign(Error('服务限流'),{code:'AI_PROVIDER_RATE_LIMIT'});return request(method,p);};
 await assert.rejects(f.start(),{code:'AI_PROVIDER_RATE_LIMIT'});
});
test('正式结果早于启动回执时等待准确回合ID再清理，绝不发送空ID',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let unblock;const f=fixture(t,{startReply:new Promise(resolve=>unblock=resolve)});
 const result=f.start();await flush();f.item();t.mock.timers.tick(10000);await flush();assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);
 unblock();assert.deepEqual(await result,valid);t.mock.timers.tick(5001);await flush();
 assert.deepEqual(f.calls.filter(c=>c.method==='interrupt').map(c=>c.params),[[f.threadId,f.turnId]]);
});
test('设置有限时限的通用任务也只中断一次',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t),result=f.start({timeoutMs:1000}),rejected=assert.rejects(result,{code:'AI_TASK_TIMEOUT'});
 await flush();t.mock.timers.tick(1001);await rejected;assert.equal(f.calls.filter(c=>c.method==='interrupt').length,1);
});
test('启动回执未到时缓存并校验事件，迟到旧回合不能冒充当前结果',async t=>{
 let unblock;const f=fixture(t,{startReply:new Promise(resolve=>unblock=resolve)});let settled=false;
 const result=f.start().then(value=>{settled=true;return value;});await flush();
 f.emit('item/completed',{turnId:'previous-turn',item:{type:'agentMessage',phase:'final_answer',text:JSON.stringify({answer:'旧结果',files:[]})}});
 previewAI.emit('event',{method:'turn/completed',params:{threadId:f.threadId,turn:{id:'previous-turn',status:'completed'}}});
 unblock();await flush();assert.equal(settled,false);f.item();assert.deepEqual(await result,valid);f.complete('completed');
});
test('必要问题暂停只停止当前attempt，回答后同job ID可继续',async t=>{
 const f=fixture(t),result=f.start(),rejected=assert.rejects(result,{code:'AI_PAUSED'});await flush();await pauseAI('test-'+seq);await rejected;
 const next=f.start();await flush();f.item();assert.deepEqual(await next,valid);f.complete('completed');
 assert.equal(f.calls.filter(c=>c.method==='turn/start').length,2);assert.equal(f.calls.filter(c=>c.method==='interrupt').length,1);
});
test('暂停等待启动回执和旧attempt收束，再允许同job继续',async t=>{
 let unblock;const f=fixture(t,{startReply:new Promise(resolve=>unblock=resolve)});
 const result=f.start(),rejected=assert.rejects(result,{code:'AI_PAUSED'});await flush();let paused=false;
 const pause=pauseAI('test-'+seq).then(()=>paused=true);await flush();assert.equal(paused,false);
 unblock();await pause;await rejected;assert.deepEqual(f.calls.filter(c=>c.method==='interrupt').map(c=>c.params),[[f.threadId,f.turnId]]);
 const next=f.start();await flush();f.item();assert.deepEqual(await next,valid);f.complete('completed');
});
test('旧工具请求早于新回合回执时不能调用新attempt工具',async t=>{
 let unblock;const f=fixture(t,{startReply:new Promise(resolve=>unblock=resolve)}),respond=previewAI.respond,responses=[];previewAI.respond=(id,result)=>responses.push({id,result});t.after(()=>previewAI.respond=respond);
 let executions=0;const result=f.start({tools:{definitions:[{name:'read_current'}],execute:async()=>{executions++;return{success:true};}}});await flush();
 previewAI.emit('approval',{id:101,method:'item/tool/call',params:{threadId:f.threadId,turnId:'old-turn',tool:'read_current',arguments:{},callId:'old'}});await flush();assert.equal(executions,0);
 unblock();await flush();assert.equal(executions,0);assert.equal(responses[0].result.success,false);
 f.item();await result;f.complete('completed');
});
test('暂停后的迟到工具结果不能向新attempt返回成功回执',async t=>{
 const f=fixture(t),respond=previewAI.respond,responses=[];previewAI.respond=(id,result)=>responses.push({id,result});t.after(()=>previewAI.respond=respond);
 let finish;const tools={definitions:[{name:'read_current'}],execute:()=>new Promise(resolve=>finish=resolve)};
 const result=f.start({tools}),rejected=assert.rejects(result,{code:'AI_PAUSED'});await flush();
 previewAI.emit('approval',{id:102,method:'item/tool/call',params:{threadId:f.threadId,turnId:f.turnId,tool:'read_current',arguments:{},callId:'old'}});await flush();
 await pauseAI('test-'+seq);await rejected;const next=f.start();await flush();finish({success:true,contentItems:[]});await flush();
 assert.equal(responses[0].result.success,false);f.item();assert.deepEqual(await next,valid);f.complete('completed');
});

test('持续正文输出或推理活动超过八分钟不会被闲置检测中断，推理内容不转发',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);let settled=false;const previews=[];
 const result=askAI('test-'+seq,'解释问题',generalSchema,[],delta=>previews.push(delta),'low',{timeoutMs:0,completeOnFinal:true}).then(v=>{settled=true;return v;});await flush();
 for(let i=0;i<6;i++){t.mock.timers.tick(240000);previewAI.receive({method:'item/reasoning/summaryTextDelta',params:{threadId:f.threadId,turnId:f.turnId,delta:'不应对外显示'}});await flush();assert.equal(settled,false);}
 assert.deepEqual(previews,[]);assert.equal(f.calls.filter(c=>c.method==='turn/start').length,1);assert.equal(f.calls.filter(c=>c.method==='interrupt').length,0);
 f.item();await result;f.complete('completed');
});
test('收到正文片段会重置闲置计时，其他回合的活动不能延长等待',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t);let settled=false;
 const result=f.start({responseRetry:1}).then(v=>{settled=true;return v;});const rejected=assert.rejects(result,{code:'AI_RESPONSE_IDLE'});await flush();
 t.mock.timers.tick(240000);f.emit('item/agentMessage/delta',{delta:'正文片段'});t.mock.timers.tick(240000);await flush();assert.equal(settled,false);
 previewAI.emit('activity',{threadId:f.threadId,turnId:'stale-turn'});t.mock.timers.tick(60001);await rejected;
});
test('明确空白最终回复自动恢复一次，不能无限生成新的回合',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture(t),recoveries=[];const result=f.start({onRecovery:value=>recoveries.push(value)}),rejected=assert.rejects(result,{code:'AI_EMPTY_RESPONSE'});await flush();
 f.item('','final_answer');t.mock.timers.tick(90001);await flush();await flush();assert.equal(f.calls.filter(c=>c.method==='turn/start').length,2);assert.deepEqual(recoveries,[{code:'AI_EMPTY_RESPONSE',attempt:1}]);
 f.item('','final_answer');t.mock.timers.tick(90001);await rejected;assert.equal(f.calls.filter(c=>c.method==='turn/start').length,2);
});
