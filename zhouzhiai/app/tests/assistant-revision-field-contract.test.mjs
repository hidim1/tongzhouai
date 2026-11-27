import test from 'node:test';
import assert from 'node:assert/strict';
import {taskContract} from '../server/assistant-task-contract.mjs';
const attachments=[{id:'scan',name:'扫描更正单_SYN21.png'},{id:'rule',name:'核算口径_批准B_SYN21.txt'},{id:'csv',name:'活动人次_SYN21.csv'}];
test('复核报告中的修订后字段和修订依据不改变附件范围或交付格式',()=>{
 for(const field of ['正文表格逐项列出四个编号、原始人次、修订后人次、金额与状态','说明修订依据、更正单号与口径版本','列出修订后的数量和修订前数量']){
  const c=taskContract('请完整读取活动人次_SYN21.csv、扫描更正单_SYN21.png和核算口径_批准B_SYN21.txt，给我一份中文Word复核说明及内容完全一致的PDF。'+field+'。保留全部原件。',[],{attachments});
  assert.equal(c.fileOperation,undefined,field);assert.deepEqual(c.formats,['docx','pdf'],field);assert.equal(c.editOnly,false);
 }
});
test('真实修订指令仍保留原件编辑授权，字段名或来源描述不遮蔽独立动作',()=>{
 const word={id:'word',name:'说明.docx'};
 for(const message of ['修订这份文档','请修订说明.docx中的数量','修订依据中的数量','列出修订后数量，再修订说明.docx']){
  const c=taskContract(message,[],{attachments:[word]});assert.equal(c.fileOperation?.kind,'polish',message);assert.equal(c.editOnly,true,message);assert.deepEqual(c.sourceFileIds,['word'],message);
 }
});
