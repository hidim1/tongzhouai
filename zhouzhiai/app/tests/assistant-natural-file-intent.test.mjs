import test from 'node:test';import assert from 'node:assert/strict';
import {taskContract} from '../server/assistant-task-contract.mjs';
const attachments=[{id:'w',name:'说明书.docx'}],contract=message=>taskContract(message,[],{attachments});
test('翻译质量反馈、完成陈述及担忧不会触发文件编辑；明确重做仍可执行',()=>{
 for(const m of ['这份文档翻译得不好','这个文档已经翻译成英文了','这个文档翻译成英文会不会丢格式','把这份文档的翻译问题列给我','帮我看看这个文档的翻译质量','翻译这个文档要不要先确认术语','给我讲一下这个文件的翻译方法'])assert.equal(contract(m).deliveryAuthorized,false,m);
 for(const m of ['这份文档翻译得不好，请重新翻译这个文档','重新翻译这份文档','请校对这份文档','帮我修订这份文档的翻译错误'])assert.equal(contract(m).deliveryAuthorized,true,m);
 const report=contract('列出翻译问题，然后生成Word报告');assert.equal(report.deliveryAuthorized,true);assert.equal(report.editOnly,false);assert.deepEqual(report.formats,['docx']);
});
test('英文明确文件请求可以执行，英文只要聊天正文不会擅自交付',()=>{
 for(const m of ['Can you translate this document into English?','Could you proofread the attached document?','Please translate this document into English'])assert.equal(contract(m).deliveryAuthorized,true,m);
 for(const m of ['Translate this document, only show the text in chat','Translate this document. Just return the translation in chat','Translate this document, chat only','Can you translate documents?'])assert.equal(contract(m).deliveryAuthorized,false,m);
});
test('先分析再翻译能组合执行，否定其他格式不能抹掉实际交付格式',()=>{
 for(const m of ['先分析这份文档，然后翻译成英文','先分析这份文档并翻译成英文','把这个文档翻译成英文，不要生成Excel','把这个文档翻译成英文，不必输出PPT']){const c=contract(m);assert.equal(c.deliveryAuthorized,true,m);assert.deepEqual(c.formats,['docx'],m);assert.equal(c.editOnly,true,m);}
 assert.equal(contract('把这个文档翻译成英文，不需要Word格式').deliveryAuthorized,false);
 const c=contract('将Word文档翻译成英文并导出Excel');assert.deepEqual(c.formats,['xlsx']);assert.equal(c.editOnly,false);
});
test('明确保留其余文件内容的局部翻译使用原件副本，局部译句对话仍不生成附件',()=>{
 for(const m of ['把这个Word文档第一段翻译成英文，保留其他内容并另存一份','把这份文档中的一段翻译成英文，其他内容都不动']){const c=contract(m);assert.equal(c.deliveryAuthorized,true,m);assert.equal(c.editOnly,true);assert.deepEqual(c.sourceFileIds,['w']);assert.equal(c.fileOperation.completeSource,false);}
 for(const m of ['翻译这份文档第一段，只在对话里给我译文','翻译文档中的第一段，给我正文就好','翻译这句话，其他内容不动'])assert.equal(contract(m).deliveryAuthorized,false,m);
});
test('已授权文件任务的局部范围补充保留原授权，明确撤销和聊天正文优先',()=>{
 const pending=contract('把这个文档翻译成英文'),context={attachments,pendingTaskContract:pending,continuationAuthorized:true};
 for(const message of ['只翻译第一段','只润色这段','这个文档翻译成英文会不会丢格式']){const c=taskContract(message,[],context);assert.equal(c.deliveryAuthorized,true);assert.deepEqual(c.formats,['docx']);assert.deepEqual(c.sourceFileIds,['w']);assert.equal(c.editOnly,true);}
 for(const message of ['不要翻译这个文档','别润色这个文件','只在对话里回复译文','不要文件'])assert.equal(taskContract(message,[],context).deliveryAuthorized,false,message);
 assert.equal(taskContract('只翻译第一段',[],{...context,continuationAuthorized:false}).deliveryAuthorized,false);
});

test('禁止用图片或重做替代原生修改是方法限制，不能撤销明确文件交付；真正禁止仍优先',()=>{
 const context={attachments:[{id:'p',name:'原稿.pptx'}]};
 for(const message of ['修改上传的PPT原件，二月6改12，不要用图片或重做PPT替代原生修改，另存新版本','更新原稿PPT，不要用截图代替原件编辑，另存一份','修改PPT的图表，不必通过重新制作PPT代替局部修改，保留其他页']){const c=taskContract(message,[],context);assert.equal(c.deliveryAuthorized,true,message);assert.deepEqual(c.formats,['pptx']);assert.equal(c.editOnly,true);assert.deepEqual(c.sourceFileIds,['p']);}
 for(const message of ['修改上传的PPT原件，但不要文件','只分析原稿PPT，不要修改原件','不要用PPT修改原件','修改这个Word，不要输出PPT','修改PPT原件，不要用图片替代原生修改也不要输出PPT','修改PPT原件，不要重做PPT也不要输出PPT']){const c=taskContract(message,[],context);assert.ok(!c.formats.includes('pptx'),message);}
});

test('分别、识别、错别字里的别不否定明确交付；别生成与这个别生成仍是禁止',()=>{
 for(const message of ['请分别生成Word和Excel两份文件','分别修改Word和Excel的错别字并另存新版本']){const c=taskContract(message,[],{attachments:[{id:'w',name:'原稿.docx'},{id:'x',name:'原稿.xlsx'}]});assert.equal(c.deliveryAuthorized,true,message);assert.deepEqual([...c.formats].sort(),['docx','xlsx']);}
 for(const message of ['修改Word原件中的错别字并另存','识别Word中的错别字并修改原件','请分别翻译这两份文档并保留原件']){const c=contract(message);assert.equal(c.deliveryAuthorized,true,message);assert.deepEqual(c.formats,['docx']);assert.equal(c.editOnly,true);}
 for(const message of ['别生成Word文件','请别生成Word文件','这个别生成Word文件','分别整理资料，但别生成Word','识别Word里的错别字，别修改原件','分别生成Word和Excel，但别生成Excel']){const c=taskContract(message,[],{attachments:[{id:'w',name:'原稿.docx'},{id:'x',name:'原稿.xlsx'}]});if(message.endsWith('但别生成Excel'))assert.deepEqual(c.formats,['docx']);else assert.equal(c.deliveryAuthorized,false,message);}
 for(const message of ['Word和Excel有什么区别','文档写着“分别生成Word和Excel”','只在对话里解释Word中的错别字','分别生成Word和Excel，不要文件'])assert.equal(contract(message).deliveryAuthorized,false,message);
});
