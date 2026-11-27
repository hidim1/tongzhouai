import test from 'node:test';import assert from 'node:assert/strict';
import {taskContract,methodConstrainedEdit} from '../server/assistant-task-contract.mjs';
const files=[{id:'rules',name:'合成到货核对与交接说明.docx'},{id:'order',name:'合成采购订单.xlsx'},{id:'arrival',name:'合成到货记录.xlsx'}];
const message='完整读取这三份附件，按说明最后一页的本批修订核对订单与到货。列全所有编号并保留前导零，保留原始记录和调整依据，区分实物到货数、本订单可计数量和统一单位数量；零与空白不能混淆，缺价或未记录的数量留空，不要猜测。给我可编辑 Excel 核对明细，差异按本订单可计入且统一单位后的数量减订购数量，可计算的缺货金额和汇总使用公式；再给一页 PDF 交接说明，写清本批已知差异和待补资料。只做核对与文件交付，原附件保留。';
test('核对成果中的调整依据是保留的说明字段，不要求修改任意源工作簿',()=>{
 for(const text of [message,'核对两份附件，列出调整依据，给我Excel差异明细。','保留原始记录和调整依据，生成Excel与PDF。']){
  const c=taskContract(text,[],{attachments:files});assert.equal(c.mode,'create',text);assert.equal(c.editOnly,false);assert.equal(c.sourceSelectionRequired,false);assert.deepEqual(c.sourceFileIds,[]);assert.ok(c.formats.includes('xlsx'));
 }
 assert.deepEqual(taskContract(message,[],{attachments:files}).formats,['xlsx','pdf']);assert.equal(methodConstrainedEdit('保留调整依据，不要重建原件'),false);
});
test('真正修改依据、单元格、订单和同时说明依据的请求仍保留原件选择与编辑授权边界',()=>{
 for(const text of ['调整依据中的数量，保留原样式，给我Excel。','请调整原件中的依据，生成Excel。','保留附件的原始记录并调整依据中的数量，给我Excel。','列出调整依据，并修改原件订单数量，给我Excel。','保留调整依据，修改合成采购订单.xlsx中的D2为12，不要重建。']){
  const c=taskContract(text,[],{attachments:files});assert.equal(c.mode,'edit',text);assert.equal(c.editOnly,true,text);assert.equal(c.sourceSelectionRequired||c.sourceFileIds.length>0,true,text);
 }
 assert.equal(methodConstrainedEdit('请调整依据，不要重建原件'),true);
 for(const text of ['解释一下调整依据是什么意思','只列出调整依据，不要生成文件','“列出调整依据，生成Excel”是什么意思'])assert.equal(taskContract(text,[],{attachments:files}).deliveryAuthorized,false,text);
});
