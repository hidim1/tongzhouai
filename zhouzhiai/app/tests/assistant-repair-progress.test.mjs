import test from 'node:test';import assert from 'node:assert/strict';
import {runTaskLoop,taskPlan} from '../server/assistant-workflow.mjs';
const job=()=>({id:'repair-progress',status:'running',message:'只修改这份Word的指定间距，其他内容保留',interactionMode:'work',editOnly:true,fileIds:[],deliveryFormats:['docx'],files:[{id:'draft',name:'修订.docx'}],checkpoint:{}});
const options=j=>({job:j,tools:{definitions:[],auditSnapshot:async()=>({files:j.files.map(f=>({id:f.id,sha256:'same-actual-bytes'}))})},save(){},cancelled:()=>false});
const audit=(j,ready)=>({ready,checks:taskPlan(j).steps.map(s=>({id:s.id,status:ready?'passed':'missing',reason:ready?'合成核对完成':'本轮要求仍未满足：'+s.id}))});
test('已有文件未变时，改写答复、缺项ID和计划/技能/目录记录不算文件修复进展',async()=>{
 const j=job();let analyses=0,audits=0;
 await assert.rejects(runTaskLoop({...options(j),analyze:async()=>{
  analyses++;const p=taskPlan(j);p.steps=[p.steps[0],{id:'verify_'+analyses,title:'核对',criterion:'保留原件',status:'in_progress',fileIds:[],readMode:'relevant'}];
  (j.checkpoint.toolReceipts??=[]).push(...['zhouzhi_task_plan','zhouzhi_skills','zhouzhi_document_design','zhouzhi_list_files'].map(tool=>({tool,arguments:{variation:analyses},summary:'仅目录/计划变化'+analyses})));
  return{answer:'重新说明未完成原因'+analyses,files:[{format:'docx',body:'原件编辑不能用新规划冒充'+analyses}]};
 },askAI:async()=>{audits++;return audit(j,false);}}),{code:'TASK_NO_PROGRESS'});
 assert.equal(analyses,3);assert.equal(audits,3);assert.equal(j.checkpoint.repairRounds,2);assert.equal(j.checkpoint.audit.verdict.ready,false);assert.equal(j.files.length,1);
});
test('相同文件字节换名字/ID并反复重读同页，不能把停滞伪装为新成果',async()=>{
 const j=job();let n=0;
 await assert.rejects(runTaskLoop({...options(j),analyze:async()=>{
  n++;j.files=[{id:'renamed-'+n,name:'另存名称'+n+'.docx'}];j.checkpoint.pageCoverage={source:{total:2,pages:n%2?[1,2]:[2,1],complete:true}};
  (j.checkpoint.toolReceipts??=[]).push({tool:'zhouzhi_view_page',arguments:{id:'source',page:n%2+1},summary:'重复同页'+n});return{answer:'不同说法'+n,files:[]};
 },askAI:async()=>audit(j,false)}),{code:'TASK_NO_PROGRESS'});assert.equal(n,3);
});
test('真正新增读取覆盖与成果字节允许继续修复，不对复杂任务增加总时长上限',async()=>{
 const j=job();let n=0;j.checkpoint.readCoverage={source:{total:100,intervals:[],complete:false}};
 const o=options(j);o.tools.auditSnapshot=async()=>({files:j.files.map(f=>({id:f.id,sha256:n>=3?'repaired-bytes':'same-actual-bytes'}))});
 const result=await runTaskLoop({...o,analyze:async()=>{n++;j.checkpoint.readCoverage.source.intervals=[[0,n*25]];j.checkpoint.readCoverage.source.complete=n===4;return{answer:'本次实际读取更多原文'+n,files:[]};},askAI:async()=>audit(j,n===4)});
 assert.equal(n,4);assert.equal(result.answer,'本次实际读取更多原文4');assert.equal(j.checkpoint.audit.verdict.ready,true);
});
test('新建文件的完整可执行规划变化仍是进展，普通对话的实质正文修复保持原逻辑',async()=>{
 for(const fileTask of [true,false]){const j=job();j.files=[];j.editOnly=false;if(!fileTask)j.deliveryFormats=[];let n=0;
  await runTaskLoop({...options(j),analyze:async()=>({answer:'正文补充'+(++n),files:fileTask?[{format:'docx',body:'新增完整规划'+n}]:[]}),askAI:async()=>audit(j,n===4)});assert.equal(n,4);
 }
});
