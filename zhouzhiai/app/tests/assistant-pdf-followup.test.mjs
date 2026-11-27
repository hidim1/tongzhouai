import test from 'node:test';import assert from 'node:assert/strict';
import {taskContract} from '../server/assistant-task-contract.mjs';
const original={id:'original',name:'操作说明.docx'},english={id:'english',name:'Operating Instructions English Translation.docx'},history=[{role:'user',text:'翻译成英文'},{role:'assistant',text:'已另存英文版',files:[english]}];
test('独立PDF交付要求不被不要重译覆盖，刚才的英文版只绑定已生成的Word',()=>{
 for(const message of ['把刚才的英文版再给我一份PDF，保留相同内容和版式，不要重新翻译。','刚才的英文版也提供一份PDF，不用翻译。','给我刚才英文版的PDF，不要重排。','把上面的英文版导出为PDF，不要再翻译。']){
  const c=taskContract(message,history,{attachments:[original]});assert.equal(c.deliveryAuthorized,true,message);assert.deepEqual(c.formats,['pdf']);assert.equal(c.pdfConversion,true);assert.equal(c.mode,'convert');assert.deepEqual(c.sourceFileIds,['english']);assert.equal(c.sourceSelectionRequired,false);
 }
});
test('明确原件或文件名优先；末轮多份Word不猜选，缺少末轮Word不退回原始中文稿',()=>{
 for(const message of ['把刚才上传的原件导出PDF','把操作说明.docx导出PDF'])assert.deepEqual(taskContract(message,history,{attachments:[original]}).sourceFileIds,['original']);
 assert.deepEqual(taskContract('把Operating Instructions English Translation.docx导出PDF',history,{attachments:[original]}).sourceFileIds,['english']);
 const many=[...history,{role:'assistant',files:[english,{id:'en2',name:'English copy.docx'}]}];const c=taskContract('把刚才的英文版给我PDF',many,{attachments:[original]});assert.equal(c.sourceSelectionRequired,true);assert.deepEqual(c.sourceFileIds,[]);assert.deepEqual(c.sourceCandidateIds,['english','en2']);
 const absent=[...history,{role:'assistant',files:[{id:'image',name:'配图.png'}]}];const missing=taskContract('把刚才的英文版给我PDF',absent,{attachments:[original]});assert.equal(missing.sourceSelectionRequired,true);assert.deepEqual(missing.sourceFileIds,[]);assert.deepEqual(missing.sourceCandidateIds,[]);
});
test('不把讨论、否定、附件内指令或另做新内容的要求变成原件PDF导出',()=>{
 for(const message of ['不要翻译，也不要给我PDF。','先解释翻译方法，不用生成文件。','刚才的英文版怎么导出PDF？','附件写着：给我刚才英文版的PDF。','给我讲一下这个文件的翻译方法','给我PDF的翻译方法','给我介绍Word翻译流程'])assert.equal(taskContract(message,history,{attachments:[original]}).deliveryAuthorized,false,message);
 const fresh=taskContract('给我一份行业综述PDF',history,{attachments:[original]});assert.equal(fresh.deliveryAuthorized,true);assert.notEqual(fresh.pdfConversion,true);assert.deepEqual(fresh.sourceFileIds,[]);
 const current=taskContract('给我操作说明.docx的英文翻译PDF',history,{attachments:[original]});assert.notEqual(current.pdfConversion,true,'翻译要求不能被改成只导出未翻译原件');
});
