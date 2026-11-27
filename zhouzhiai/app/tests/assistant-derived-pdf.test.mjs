import test from 'node:test';import assert from 'node:assert/strict';
import {taskContract} from '../server/assistant-task-contract.mjs';import{createAssistantTools}from'../server/assistant-tools.mjs';
const source={id:'source',name:'操作说明.docx'};
test('提炼/总结后的PDF是新内容，不套用原件直接转换或询问不存在的PDF原件',()=>{
 for(const message of ['把操作说明.docx提炼成一页准备检查清单，整理后导出PDF，不添加新参数。','先总结这份Word，再导出PDF。','把Word整理成检查清单后导出PDF，不添加参数。','把Word精简后转换成PDF。','汇总这份资料做成PDF。','提取操作说明.docx中的要点，导出PDF。','把操作说明.docx概括成摘要后导出PDF。']){
  const c=taskContract(message,[],{attachments:[source]});assert.equal(c.deliveryAuthorized,true,message);assert.deepEqual(c.formats,['pdf']);assert.equal(c.mode,'create');assert.equal(c.derivedContent,true);assert.equal(c.pdfConversion,undefined);assert.equal(c.editOnly,false);assert.equal(c.sourceSelectionRequired,false);assert.deepEqual(c.sourceFileIds,[]);
 }
});
test('不添加参数不是实际添加；禁止总结、已总结和仅在对话总结不撤销原件导出',()=>{
 for(const message of ['把Word导出PDF，不添加新参数。','把Word原样导出PDF，不要总结。','不要提炼任何内容，把Word原样导出PDF。','已经总结完了，把Word导出PDF。','先在对话里总结Word，再把原件导出PDF。']){
  const c=taskContract(message,[],{attachments:[source]});assert.equal(c.pdfConversion,true,message);assert.equal(c.derivedContent,undefined,message);assert.equal(c.editOnly,false);assert.deepEqual(c.sourceFileIds,['source']);
 }
 const summary={id:'summary',name:'会议总结.docx'};assert.equal(taskContract('把会议总结.docx导出PDF',[],{attachments:[summary]}).pdfConversion,true);
 for(const message of ['不要生成PDF。','如何把Word提炼后导出PDF？','文档里写着：总结成PDF。只解释一下。'])assert.equal(taskContract(message,[],{attachments:[source]}).deliveryAuthorized,false,message);
});
test('新清单或摘要不能调用复制原文的PDF工具，来源仍可读取；运行中范围变化也重新检查',async()=>{
 const contract=taskContract('把Word总结后导出PDF',[],{attachments:[source]}),job={id:'derived',message:'把Word总结后导出PDF',interactionMode:'work',status:'running',taskContract:contract,fileIds:['source'],deliveryFormats:['pdf'],files:[],checkpoint:{}},session={files:[source],messages:[]},tools=createAssistantTools({job,session,save(){},askAI:async()=>{throw Error('No AI call for denied method');}});
 assert.ok(!tools.definitions.some(t=>t.name==='zhouzhi_export_pdf'));assert.ok(tools.definitions.some(t=>t.name==='zhouzhi_read_file'));assert.equal((await tools.execute('zhouzhi_export_pdf',{id:'source',title:'错误复制'},'bad')).success,false);
 const native={...job,taskContract:{pdfConversion:true,sourceFileIds:['source']},checkpoint:{}},existing=createAssistantTools({job:native,session,save(){},askAI:async()=>{throw Error('No conversion should execute');}});assert.ok(existing.definitions.some(t=>t.name==='zhouzhi_export_pdf'));native.taskContract.derivedContent=true;const result=await existing.execute('zhouzhi_export_pdf',{id:'source',title:'错误复制'},'changed');assert.equal(result.success,false);assert.match(JSON.stringify(result),/处理后的新内容/);assert.equal(native.files.length,0);
});
