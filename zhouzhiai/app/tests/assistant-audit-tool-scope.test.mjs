import test from 'node:test';import assert from 'node:assert/strict';
import {taskAuditToolDefinitions} from '../server/assistant-audit-context.mjs';
import {runTaskLoop} from '../server/assistant-workflow.mjs';
const definitions=['zhouzhi_read_file','zhouzhi_list_files','zhouzhi_read_draft','zhouzhi_calculate','zhouzhi_edit_file','zhouzhi_document_design'].map(name=>({name}));
const job=()=>({id:'draft-only',message:'沿用10分钟，做可填空Word，日期和姓名留空',fileIds:[],files:[],deliveryFormats:['docx'],checkpoint:{toolReceipts:[{tool:'zhouzhi_document_design'}]}});
test('无来源写作保留独立审核、全文草稿及计算工具，不能调用未暴露的资料工具',async()=>{
 const j=job();j.checkpoint.conversationFacts={accepted:['15分钟已改为10分钟','日期未定']};let calls=0;await runTaskLoop({job:j,save(){},cancelled:()=>false,tools:{definitions,execute:async()=>({success:true})},analyze:async()=>({answer:'完成后交付',files:[{title:'议程',format:'docx',body:'日期：________\n姓名：________\n时长10分钟'}]}),askAI:async(_id,prompt,_schema,_images,_progress,_effort,options)=>{
  calls++;assert.match(prompt,/userConversationFacts/);assert.match(prompt,/日期：________/);assert.deepEqual(options.tools.definitions.map(t=>t.name),['zhouzhi_read_draft','zhouzhi_calculate']);assert.equal((await options.tools.execute('zhouzhi_read_file',{})).success,false);return{ready:true,checks:[{id:'request',status:'passed',reason:'10分钟和所有空栏逐项符合要求'}]};
 }});assert.equal(calls,1);assert.equal(j.checkpoint.audit.verdict.ready,true);
});
test('来源、已有文件、原件任务或真实动作证据出现后，恢复全部只读核查工具',()=>{
 assert.ok(taskAuditToolDefinitions(job(),definitions,{files:[{id:'snapshot-source'}]}).some(t=>t.name==='zhouzhi_read_file'));
 for(const change of [j=>j.fileIds=['a'],j=>j.priorOutputIds=['a'],j=>j.files=[{id:'out'}],j=>j.editOnly=true,j=>j.deliveryFormats=[],j=>j.message='根据最新公开资料写Word报告',j=>j.checkpoint.skills={loaded:[{kind:'research'}]},j=>j.taskContract={sourceFileIds:['a']},j=>j.checkpoint.workPlan={steps:[{fileIds:['a']}]},j=>j.checkpoint.readCoverage={a:{}},j=>j.checkpoint.toolReceipts.push({tool:'zhouzhi_calculate'}),j=>j.checkpoint.toolReceipts.push({tool:'zhouzhi_read_file',failed:true})]){
  const j=job();change(j);const names=taskAuditToolDefinitions(j,definitions).map(t=>t.name);assert.ok(names.includes('zhouzhi_read_file'));assert.ok(!names.includes('zhouzhi_edit_file'));
 }
});
