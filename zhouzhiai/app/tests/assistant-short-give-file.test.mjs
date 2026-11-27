import test from 'node:test';import assert from 'node:assert/strict';import {taskContract} from '../server/assistant-task-contract.mjs';
test('自然计算请求末尾并给Excel等简短交付表达授权当前指定格式',()=>{
 for(const [request,format]of [['按每箱20件作预算假设，帮我算240件的整箱采购总价并给Excel，原报价保留。','xlsx'],['整理以上结论，给Word文件。','docx'],['请给PDF吧。','pdf'],['做个汇报，给PPT。','pptx']]){const c=taskContract(request);assert.equal(c.deliveryAuthorized,true,request);assert.deepEqual(c.formats,[format]);assert.equal(c.editOnly,false);}
});
test('建议、能力问题、引文和禁止附件不因给格式字样生成文件',()=>{
 for(const request of ['给Excel的建议','请解释给Excel是什么意思','能不能给Excel文件？','请解释“给Excel”这句话。','附件写着给Excel。解释这条要求。','按每箱20件计算，不要给Excel文件。','按每箱20件计算并给Excel，但只在对话里给文字','给Excel场景举例'])assert.equal(taskContract(request).deliveryAuthorized,false,request);
});
