import test from 'node:test';import assert from 'node:assert/strict';import {taskContract} from '../server/assistant-task-contract.mjs';
const original='制作一个一页Word和一个同内容、同版式的一页PDF，严格先制作Word、再制作PDF。标题“合成值班交接卡”。正文写：这是合成测试，不是真实业务；交接事项为资料确认、数量核对、交付复核；5箱物料，每箱12件，总数60件，必须用实际计算核对；接班人和日期未确认，保留填写空栏。不要图片，不联网。只交付这两份文件。';
test('新建文稿保留填写空栏是输出要求，不应索要不存在的修改原件',()=>{
 for(const message of [original,'制作Word文件，日期未定，保留填写空栏。','生成一个PDF文件，保留可填写的空白栏。','制作Excel文件，保留供填写的空栏。']){const c=taskContract(message,[]);assert.equal(c.mode,'create',message);assert.equal(c.editOnly,false);assert.equal(c.sourceSelectionRequired,false);assert.ok(c.deliveryAuthorized);}
 assert.deepEqual(taskContract(original,[]).formats,['docx','pdf']);
});
test('真正填写既有原件的动作仍需原件权限，保留空栏不能覆盖另一条修改指令',()=>{
 for(const message of ['填写这份Word文件的空栏。','请修改Word文件，保留填写空栏。','制作Word文件，保留填写空栏，把原文件中的日期填入2026年。']){const c=taskContract(message,[]);assert.equal(c.mode,'edit',message);assert.equal(c.editOnly,true);assert.equal(c.sourceSelectionRequired,true);}
 for(const message of ['讨论保留填写空栏的好处，不要生成文件。','只说明怎样保留填写空栏，不要修改或生成Word。'])assert.equal(taskContract(message,[]).deliveryAuthorized,false,message);
});
