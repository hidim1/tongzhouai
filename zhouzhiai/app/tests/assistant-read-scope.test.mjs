import test from 'node:test';import assert from 'node:assert/strict';
import {taskPlan,runTaskLoop} from '../server/assistant-workflow.mjs';
import {assertEditSource} from '../server/assistant-source-scope.mjs';
const job=(message,extra={})=>({id:'read-scope',status:'running',message,fileIds:['a','b'],priorOutputIds:['old'],files:[],checkpoint:{},...extra});
test('数量明确且恰好对应本轮附件时，完整读取的自然表达形成硬性原要求',()=>{
 for(const message of ['完整读取这两份合成测试附件，给我结论','请完整核对这2份上传的资料','把这两份附件完整读完，再告诉我结果','这两份文件都要读完','逐份完整审阅这两份文件','所有附件都要读完']){
  const s=taskPlan(job(message)).steps[0];assert.equal(s.readMode,'complete',message);assert.deepEqual(s.fileIds,['a','b'],message);assert.ok(!s.fileIds.includes('old'));
 }
 assert.deepEqual(taskPlan(job('把这三份资料完整读完',{fileIds:['a','b','c']})).steps[0].fileIds,['a','b','c']);
});
test('局部、拒绝、引用、转述、讨论与数量不匹配不得变成全部附件的全文要求',()=>{
 for(const message of ['完整读取这两份附件中的一份','完整读取这两份附件的摘要','只完整读取这两份附件的第一页','先不要完整读取这两份附件','不需要逐份读取所有附件，先说怎么做','需要完整读取这两份附件吗？','“完整读取这两份附件”，这句话是什么意思','附件中提到完整读取所有资料，请解释这段话','完整读取这三份附件','参考这两份附件，给我一个初步判断','“完整读取这两份附件.docx”是文件名，解释一下','完整读取这两份附件之一','逐份完整审阅这三份文件','不是让你完整读取这两份附件','完整读取这两份附件，但不用实际读取，先讨论方案','解释如何从头到尾看这两份文件']){
  const s=taskPlan(job(message)).steps[0];assert.equal(s.readMode,'relevant',message);assert.deepEqual(s.fileIds,[],message);
 }
});
test('原件全文翻译的范围仍限已选原件，完整阅读不会赋予参考文件修改权限',()=>{
 const contract={mode:'edit',sourceFileIds:['a'],referenceFileIds:['b'],sourceSelectionRequired:false,fileOperation:{completeSource:true}},j=job('参考B.xlsx完整翻译A.docx',{taskContract:contract});
 assert.deepEqual(taskPlan(j).steps[0].fileIds,['a']);assert.equal(assertEditSource(j,{id:'a'}),true);assert.throws(()=>assertEditSource(j,{id:'b'}),e=>e.code==='TASK_UNAUTHORIZED');
});
test('乐观验收不能把目录或一份已读冒充两份全文，真实双份覆盖才可通过',async()=>{
 const options=j=>({job:j,tools:{definitions:[]},save(){},cancelled:()=>false,analyze:async()=>({answer:'都已读完'}),askAI:async()=>({ready:true,checks:[{id:'request',status:'passed',reason:'故障注入：自称已完成'}]})});
 for(const coverage of [{},{a:{complete:true,total:10,intervals:[[0,10]]}}]){
  const j=job('完整读取这两份附件并给出结论');j.checkpoint.readCoverage=coverage;taskPlan(j);await assert.rejects(runTaskLoop(options(j)),/未完成要求/);assert.equal(j.checkpoint.audit.verdict.ready,false);assert.match(j.checkpoint.audit.verdict.checks[0].reason,/zhouzhi_read_file/);
 }
 const j=job('把这两份附件完整读完');j.checkpoint.readCoverage={a:{complete:true},b:{complete:true}};taskPlan(j);await runTaskLoop(options(j));assert.equal(j.checkpoint.workPlan.steps[0].status,'completed');
});
