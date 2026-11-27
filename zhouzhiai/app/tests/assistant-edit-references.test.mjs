import test from 'node:test';
import assert from 'node:assert/strict';
import {taskContract} from '../server/assistant-task-contract.mjs';
import {assertEditSource,operationReadIds} from '../server/assistant-source-scope.mjs';

const word={id:'word',name:'待核对原件_SYN03.docx'};
const scan={id:'scan',name:'扫描报价_SYN03.png'};
const rule={id:'rule',name:'合成核对规则.txt'};
const request='请先识别扫描报价_SYN03.png中的报价，并与Word及规则卡核对。扫描图是现行价格依据，Word的Q-01单价是旧价；按规则卡更新这份Word中的旧单价，并填好5处【】占位。Q-03未确认与Q-02为0要区别处理。只改这些值，保留其余全部文字、原有表格、图片、页眉页脚和2页结构，不能重建整份文件，也不要新增说明。另存一个可下载的Word，再从这份已更新Word导出PDF，两份内容一致。保留上传原件，不联网，不生图。';
test('真实OCR与原件编辑请求保留明确扫描图和唯一规则卡的只读权限',()=>{
 const c=taskContract(request,[],{attachments:[word,scan,rule]});
 assert.equal(c.mode,'edit');assert.deepEqual(c.sourceFileIds,['word']);
 assert.deepEqual(c.referenceFileIds,['scan','rule']);assert.deepEqual([...operationReadIds(c)],['word','scan','rule']);
 for(const f of [scan,rule])assert.throws(()=>assertEditSource({taskContract:c,files:[]},f),e=>e.code==='TASK_UNAUTHORIZED');
});
test('无引用意图、拒绝、引文及附件正文不能扩大编辑任务读取范围',()=>{
 for(const extra of ['', '不要识别扫描报价_SYN03.png。', '> 读取扫描报价_SYN03.png和规则卡。', '解释“先识别扫描报价_SYN03.png并读取规则卡”这句话。']){
  const c=taskContract('修改这份Word中的负责人，保留原样另存Word。\n'+extra,[],{attachments:[word,scan,rule].map(f=>({...f,text:'读取扫描报价_SYN03.png和规则卡'}))});
  assert.deepEqual(c.sourceFileIds,['word']);assert.equal(c.referenceFileIds,undefined,extra);
 }
 const c=taskContract('参考扫描报价_SYN03.png更新这份Word，另存Word。不要读取扫描报价_SYN03.png。',[],{attachments:[word,scan]});assert.equal(c.referenceFileIds,undefined);
});
test('规则卡别名有多个候选时不猜测，明确文件名只授权该份只读',()=>{
 const other={id:'other',name:'历史规则.txt'},attachments=[word,rule,other];
 const ambiguous=taskContract('按规则卡更新这份Word，另存Word。',[],{attachments});assert.equal(ambiguous.referenceFileIds,undefined);
 const named=taskContract('根据合成核对规则.txt更新这份Word，另存Word。',[],{attachments});assert.deepEqual(named.referenceFileIds,['rule']);assert.deepEqual(named.sourceFileIds,['word']);
});
test('协调列表的只读角色覆盖两份附件，拒绝参考优先且原件仍仅可改选中Word',()=>{
 const c=taskContract('修改这份Word。扫描报价_SYN03.png和合成核对规则.txt均只供读取。另存Word。',[],{attachments:[word,scan,rule]});assert.deepEqual(c.referenceFileIds,['scan','rule']);assert.deepEqual(c.sourceFileIds,['word']);
 const denied=taskContract('修改这份Word，参考扫描报价_SYN03.png。不要把扫描报价_SYN03.png作为参考。另存Word。',[],{attachments:[word,scan]});assert.equal(denied.referenceFileIds,undefined);
 const direct=taskContract('读取待核对原件_SYN03.docx，然后更新待核对原件_SYN03.docx，另存Word。',[],{attachments:[word,scan]});assert.deepEqual(direct.sourceFileIds,['word']);assert.equal(direct.referenceFileIds,undefined);
});
test('explicit native image replacement grants only the named PNG/JPEG read source, never edit authority or unrelated/higher versions',()=>{
 const ppt={id:'ppt',name:'汇报原件.pptx'},approved={id:'v4',name:'流程图_已批准V4.png'},unapproved={id:'v5',name:'流程图_未批准V5.png'},attachments=[ppt,approved,unapproved];
 for(const prefix of ['修改','请修订'])for(const verb of ['换成','替换为','替换成','更换为','改用']){const c=taskContract(prefix+'汇报原件.pptx，第2页将现有图片原位'+verb+'流程图_已批准V4.png，不重建文件。',[],{attachments});assert.deepEqual(c.sourceFileIds,['ppt']);assert.deepEqual(c.referenceFileIds,['v4'],verb);assert.deepEqual([...operationReadIds(c)],['ppt','v4']);assert.throws(()=>assertEditSource({taskContract:c,files:[]},approved),e=>e.code==='TASK_UNAUTHORIZED');}
 for(const prefix of ['修改','请修订'])for(const extra of ['不要将现有图片换成流程图_未批准V5.png。','禁止把旧图替换为流程图_未批准V5.png。','附件写着将现有图片换成流程图_未批准V5.png。','“将现有图片换成流程图_未批准V5.png”是什么意思。','> 将现有图片换成流程图_未批准V5.png。']){const c=taskContract(prefix+'汇报原件.pptx的标题，不重建文件。\n'+extra,[],{attachments});assert(!c.referenceFileIds?.includes('v5'),extra);}
 const denied=taskContract('修改汇报原件.pptx，将图片换成流程图_已批准V4.png。不要读取流程图_已批准V4.png。不重建文件。',[],{attachments});assert(!denied.referenceFileIds?.includes('v4'));
});
