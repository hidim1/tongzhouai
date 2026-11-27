import test from 'node:test';import assert from 'node:assert/strict';
import {startActivity,finishActivity,publicTaskActivity,recordPhaseActivity,closeAttemptActivities} from '../server/assistant-activity.mjs';
import {measureStage} from '../server/assistant-timing.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';
import {publicAssistantJob} from '../server/preview-search.mjs';
const job=()=>({id:'j',type:'general',status:'running',message:'翻译文档',fileIds:['w'],files:[],checkpoint:{}});
test('进度由真实工具开始和结束事件驱动，错误参数会给模型边界而不伪造已读取',async()=>{
 const j=job(),snapshots=[],tools=createAssistantTools({session:{files:[{id:'w',name:'说明.txt',text:'test'}],messages:[]},job:j,save(){snapshots.push(structuredClone(publicTaskActivity(j)));}});
 const invalid=await tools.execute('zhouzhi_read_file',{id:'w',offset:-1,limit:99999},'bad');assert.equal(invalid.success,false);assert.equal(publicTaskActivity(j).length,0);assert.match(JSON.stringify(invalid),/maximum|minimum/);
 const result=await tools.execute('zhouzhi_read_file',{id:'w',offset:0,limit:20000},'good');assert.equal(result.success,true);assert.ok(snapshots.some(s=>s.some(a=>a.status==='running')));assert.equal(publicTaskActivity(j)[0].status,'completed');assert.match(publicTaskActivity(j)[0].label,/读取资料：说明.txt/);
});
test('公开进度只包含固定业务动作及受控文件名，不泄漏工具、模型、路径或原始阶段内容',()=>{
 const j=job();j.taskContract={private:'secret'};j.checkpoint.toolReceipts=[{tool:'zhouzhi_read_file',arguments:{secret:'secret'}}];
 for(const fileName of ['说明.docx','/private/api-key.docx','https://internal.test','gpt-5.docx'])startActivity(j,'read',{fileName,page:2});
 j.checkpoint.activities.push({id:'evil',code:'not-in-catalog',label:'secret',status:'running'});
 const dto=publicAssistantJob(j),serialized=JSON.stringify(dto.activity);assert.equal(dto.checkpoint,undefined);assert.equal(dto.taskContract,undefined);assert.doesNotMatch(serialized,/zhouzhi_|gpt-|private|secret|internal\.test/);assert.match(serialized,/说明.docx/);assert.match(serialized,/第2页/);
 for(const item of dto.activity)assert.deepEqual(Object.keys(item).sort(),['id','label','startedAt','status'].sort());
});
test('页面进度同时适用于原件与已生成版本，读取旧历史也不把成果误称原文件',()=>{
 const j=job();for(const fileName of ['合成原件.docx','Synthetic English.docx'])finishActivity(j,startActivity(j,'page',{fileName,page:3}));
 j.status='completed';const before=structuredClone(j.checkpoint.activities),items=publicTaskActivity(j);assert.equal(items.length,2);
 for(const [i,item] of items.entries()){assert.equal(item.status,'completed');assert.match(item.label,/查看文件页面/);assert.doesNotMatch(item.label,/原文件/);assert.ok(item.label.includes(before[i].fileName));assert.ok(item.label.endsWith('第3页'));}
 assert.deepEqual(j.checkpoint.activities,before,'公开展示不能重写原始执行记录');
});
test('终止、恢复和公开查询保留真实历史，不让旧进行中记录冒充新尝试',async()=>{
 const j=job();const item=startActivity(j,'read');closeAttemptActivities(j);assert.equal(item.status,'cancelled');
 await assert.rejects(measureStage(j,'analysis',async()=>{throw Error('private error');}));assert.equal(publicTaskActivity(j).at(-1).status,'failed');
 recordPhaseActivity(j,'正在检索公开资料');recordPhaseActivity(j,'正在核对检索资料并整理答复');assert.equal(publicTaskActivity(j).at(-2).status,'completed');
 j.status='cancelled';assert.equal(publicTaskActivity(j).at(-1).status,'cancelled');assert.equal(startActivity(j,'read'),null);
 j.status='running';const longTask=startActivity(j,'analysis');for(let i=0;i<90;i++)finishActivity(j,startActivity(j,'read'));assert.ok(publicTaskActivity(j).length<=24);assert.ok(j.checkpoint.activities.length<=80);assert.ok(publicTaskActivity(j).some(a=>a.id===longTask.id));
});
