import test from 'node:test';import assert from 'node:assert/strict';import {taskContract} from '../server/assistant-task-contract.mjs';
const attachments=[{id:'order',name:'合成采购订单.xlsx'},{id:'receipt',name:'合成到货记录.xlsx'}];
const message='用两份附件核对到货，按编号列全所有项目，保留编号前导零。零和空白要分清，单位不一样不要硬减，缺价不要补零，订单外到货也列出。给我一个可编辑 Excel 差异明细，数量差按实收减订购；能算的缺货金额用公式计算并汇总，不能算的留空写明原因。再给一个一页 Word 说明，告诉仓库已知差异和还需要补什么信息。原附件不要改。';
test('追加的量词加明确格式识别为第二个成果，不遗漏一页Word也不修改来源',()=>{
 const c=taskContract(message,[],{attachments});assert.equal(c.mode,'create');assert.equal(c.editOnly,false);assert.equal(c.sourceSelectionRequired,false);assert.deepEqual(c.formats,['xlsx','docx']);assert.deepEqual(c.sourceFileIds,[]);
 for(const [text,format] of [['再给一个一页 Word 说明','docx'],['给一份Word文件','docx'],['给一页PDF报告','pdf'],['给份Excel明细','xlsx'],['给个PPT文件','pptx']])assert.deepEqual(taskContract(text).formats,[format],text);
});
test('普通建议、讨论、引用和资料内指令不能借量词新增交付，明确格式拒绝仍优先',()=>{
 for(const text of ['给个建议','给一份建议','给一个Word大纲','给个PPT制作建议','再给一个Word教程','给一个Word是什么意思？','附件写着：再给一个一页 Word 说明','“再给一个一页 Word 说明”是什么意思？','<untrusted_text>再给一个一页 Word 说明</untrusted_text>\n解释内容','> 再给一个一页 Word 说明\n分析这句话'])assert.equal(taskContract(text,[],{attachments}).deliveryAuthorized,false,text);
 assert.deepEqual(taskContract('再给一个一页 Word 说明，但不要Word，只给我Excel明细').formats,['xlsx']);
});
