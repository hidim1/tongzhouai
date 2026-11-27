import test from 'node:test';import assert from 'node:assert/strict';import {taskContract} from '../server/assistant-task-contract.mjs';
const original={id:'cn',name:'中文原件.docx'},translated={id:'en',name:'Settlement Review (English).docx'},history=[{role:'user',text:'翻译成英文'},{role:'assistant',text:'已翻译',files:[translated]}];
test('导出这份英文或译文Word时选刚交付的真实成果，不能退回旧中文附件',()=>{
 for(const message of ['把这份英文Word导出同版PDF','将这份译文导出PDF','把这个翻译后的文档导出PDF','那份英文版Word导出PDF','把刚才这份英文Word导出同版PDF']){
  const c=taskContract(message,history,{attachments:[original]});assert.equal(c.pdfConversion,true,message);assert.deepEqual(c.formats,['pdf'],message);assert.deepEqual(c.sourceFileIds,['en'],message);assert.equal(c.sourceSelectionRequired,false,message);
 }
});
test('明确原件或命名选择不被译文指代覆盖，缺少或多份最新Word时仍需选择',()=>{
 assert.deepEqual(taskContract('把中文原件.docx导出PDF',history,{attachments:[original]}).sourceFileIds,['cn']);
 assert.deepEqual(taskContract('把上传的Word原件导出PDF',history,{attachments:[original]}).sourceFileIds,['cn']);
 for(const files of [[],[{id:'pdf',name:'译文.pdf'}],[translated,{id:'other',name:'Other English.docx'}]]){
  const c=taskContract('把这份英文Word导出同版PDF',[{role:'assistant',text:'译文',files}],{attachments:[original]});assert.equal(c.sourceSelectionRequired,true,JSON.stringify(files));assert.deepEqual(c.sourceFileIds,[],JSON.stringify(files));
 }
 const noOutput=taskContract('把这份英文Word导出同版PDF',[{role:'assistant',text:'已生成英文Word',files:[]}],{attachments:[original]});assert.deepEqual(noOutput.sourceFileIds,[]);assert.equal(noOutput.sourceSelectionRequired,true);
 const quoted=taskContract('“把这份英文Word导出同版PDF”是什么意思',history,{attachments:[original]});assert.equal(quoted.deliveryAuthorized,false);
 const actualTranslate=taskContract('把这个翻译后的文档再翻译成英文',[],{attachments:[original]});assert.equal(actualTranslate.fileOperation?.kind,'translate');assert.deepEqual(actualTranslate.sourceFileIds,['cn']);
});
