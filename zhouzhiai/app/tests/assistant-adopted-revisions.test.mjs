import test from 'node:test';import assert from 'node:assert/strict';
import {taskContract} from '../server/assistant-task-contract.mjs';
import {fileOperationContract} from '../server/assistant-file-operation.mjs';
const attachments=[{id:'x',name:'合成核对明细.xlsx'},{id:'p',name:'合成交接说明.pdf'}];
test('整理为PPT并说明已采用的修订不会要求选择修改原件',()=>{
 for(const text of [
  '请把这两份合成核对成果整理为3页PPT：第1页说明结论和本批采用的修订；第2页展示金额；第3页列出待补信息。保留原附件。',
  '把两份资料整理为3页PPT，说明已经采用的修订。',
  '生成PPT，列出采用的修订和核对结果。',
 ]){const c=taskContract(text,[],{attachments});assert.equal(c.mode,'create',text);assert.deepEqual(c.formats,['pptx']);assert.equal(c.sourceSelectionRequired,false);assert.equal(c.fileOperation,undefined);}
});
test('修订原件仍需明确源文件，普通讨论与否定整理为不会授权成果',()=>{
 for(const text of ['请修订这份文件，说明本批采用的修订。','请修订PPT并说明本批采用的修订。','请修订本批采用的修订依据中的错误。'])assert.ok(fileOperationContract(text,[],attachments)?.sourceSelectionRequired,text);
 for(const text of ['如何把附件整理为PPT','不要整理为PPT','只说明本批采用的修订，不要生成文件'])assert.equal(taskContract(text,[],{attachments}).deliveryAuthorized,false,text);
});
