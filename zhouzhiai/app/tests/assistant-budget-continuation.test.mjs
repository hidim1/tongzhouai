import test from 'node:test';import assert from 'node:assert/strict';import {taskContract} from '../server/assistant-task-contract.mjs';
const file={id:'actual-budget',name:'合成收纳套件采购预算.xlsx'},history=[{role:'user',text:'根据报价做Excel采购预算'},{role:'assistant',text:'装数未提供，结果待确认。',files:[file]}];
test('补充数据并继续做预算承接真实已交付Excel，局部编辑并另存而非纯对话',()=>{
 for(const message of ['每箱24件，按原报价的整箱采购规则继续做预算。','每箱24件，继续做预算','每箱24件，接着帮我做采购预算吧。']){const c=taskContract(message,history);assert.equal(c.reason,'explicit_budget_continuation');assert.equal(c.editOnly,true);assert.deepEqual(c.formats,['xlsx']);assert.deepEqual(c.sourceFileIds,[file.id]);assert.equal(c.sourceSelectionRequired,false);}
});
test('建议讨论、否定、只要文字、引用和无真实近期预算成果不授权编辑文件',()=>{
 for(const message of ['不要继续做预算','不用再继续做预算','继续做预算的方法是什么','继续做预算，先讨论思路','“继续做预算”是什么意思','> 继续做预算\n解释上面的意思','继续做预算，只在对话里给文字','继续做预算，不要文件'])assert.equal(taskContract(message,history).deliveryAuthorized,false,message);
 for(const h of [[],[{role:'assistant',text:'已生成预算.xlsx'}],[{role:'user',files:[file]}],[{role:'assistant',files:[{id:'other',name:'报价.xlsx'}]}],[...history,{role:'assistant',files:[{id:'word',name:'说明.docx'}]}],[...history,...Array.from({length:8},()=>({role:'user',text:'其他话题'}))]])assert.equal(taskContract('继续做预算',h).deliveryAuthorized,false);
});
test('多个真实预算版本需选择，不猜第一个；明确其他格式请求仍用既有路径',()=>{
 const c=taskContract('每箱24件，继续做预算',[{role:'assistant',files:[file,{id:'b',name:'另一份预算.xlsx'}]}]);assert.equal(c.sourceSelectionRequired,true);assert.deepEqual(c.sourceFileIds,[]);assert.deepEqual(c.sourceCandidateIds,['actual-budget','b']);
 assert.notEqual(taskContract('每箱24件，继续做预算，生成PDF',history).reason,'explicit_budget_continuation');
});
