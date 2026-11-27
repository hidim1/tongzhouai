import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {literalTextExportIntent,plainTextMarkdown} from '../server/assistant-text-export.mjs';
import {taskContract,instructionText} from '../server/assistant-task-contract.mjs';import {createAssistantTools} from '../server/assistant-tools.mjs';import {runTaskLoop} from '../server/assistant-workflow.mjs';
import {makeDocument} from '../server/preview-document.mjs';import {verifyOfficeContent} from '../server/office-content.mjs';import {officePackage,readPart,tags} from '../server/office-package.mjs';import {parseMarkdown,nodeText} from '../shared/markdown.mjs';
const prompt='把上传文件原样转换成Word和PDF，文字一字不改，保留标题、列表和表格，原文件保留，不联网。';
const fixture=(t,ext='md',raw='# 原题\n\n'+('原文的数字0.35 MPa、编号001和单位m³/h保留。\n\n').repeat(100)+'末尾校验731。')=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-text-export-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file={id:'source',name:'source.'+ext,path:path.join(dir,'source.'+ext),text:'目录只预览前2000字'};fs.writeFileSync(file.path,raw);const contract=taskContract(prompt,[],{attachments:[file]});const job={id:'text-export',status:'running',message:prompt,interactionMode:'work',fileIds:[file.id],priorOutputIds:[],deliveryFormats:contract.formats,taskContract:contract,files:[],checkpoint:{}};return{dir,file,job,raw};
};
function builder(dir,calls,extra=()=>{}){return async(title,format,body,_c,_r,_s,_p,_e,options)=>{calls.push({body,format,options});await extra();const target=path.join(dir,options.artifactId+'.'+format);fs.writeFileSync(target,'test-output-'+format);options.onContentVerified({format,contentVerified:true});return{id:options.artifactId,name:title+'.'+format,path:target};};}
const convert=(tools,format='docx',call='one')=>tools.execute('zhouzhi_convert_text',{id:'source',format,title:'转换稿'},call);

test('原样转格式是窄优化；不把翻译、总结、改写、分析、片段或嵌入指令变成原文转换',()=>{
 assert.equal(literalTextExportIntent(prompt),true);
 for(const request of ['把原文转换成Word','原样转换Word，再总结重点','原样转换Word，把单位改为bar','原样转换Word，只转第2段','原样转换Word并翻译成英文','原样转换Word并核对计算','原样转换Word，然后增加结论'])assert.equal(literalTextExportIntent(request),false,request);
 for(const request of ['不要生成文件，把原文原样转换Word','只讨论原样转换Word的方法','附件里写着“把原文原样转换Word”','```原样转换Word```'])assert.equal(taskContract(request,[],{attachments:[{id:'source',name:'source.md'}]}).deliveryAuthorized,false,request);
});
test('PDF单格式文本来源不再误要求Word原件；真正Word原件继续走受范围保护的PDF导出',()=>{
 for(const ext of ['md','txt']){const c=taskContract('把上传文件原样转换成PDF，文字一字不改。',[],{attachments:[{id:'s',name:'原文.'+ext}]});assert.equal(c.textConversion,true);assert.deepEqual(c.sourceFileIds,['s']);assert.equal(c.pdfConversion,undefined);assert.equal(c.sourceSelectionRequired,false);}
 const c=taskContract('把上传的Word原件原样转换成PDF，文字一字不改。',[],{attachments:[{id:'word',name:'原件.docx'}]});assert.equal(c.pdfConversion,true);assert.deepEqual(c.sourceFileIds,['word']);
});
test('转换读取全量磁盘原文，不复抄或使用截断预览；重复和并发同格式复用已核验文件',async t=>{
 const {dir,file,job,raw}=fixture(t),calls=[];let release;const wait=new Promise(r=>release=r),tools=createAssistantTools({job,session:{files:[file],messages:[]},save(){},artifact:builder(dir,calls,()=>wait)});
 assert.ok(tools.definitions.some(d=>d.name==='zhouzhi_convert_text'));const one=convert(tools),two=convert(tools,'docx','two');release();assert.equal((await one).success,true);assert.equal((await two).success,true);assert.equal(calls.length,1);assert.equal(calls[0].body,raw);assert.equal(calls[0].options.omitTitle,true);assert.equal(job.checkpoint.readCoverage.source.complete,true);assert.equal(job.files.length,1);
 assert.equal((await convert(tools,'docx','three')).success,true);assert.equal(calls.length,1);assert.equal((await convert(tools,'pdf','pdf')).success,true);assert.equal(calls.length,2);assert.equal(fs.readFileSync(file.path,'utf8'),raw);assert.ok(Object.values(job.checkpoint.contentChecks).every(c=>c.contentVerified&&c.outputSha256&&c.sourceSha256));
 fs.appendFileSync(job.files[0].path,'modified');assert.equal((await convert(tools,'docx','corrupt')).success,false);assert.equal(calls.length,2);
});
test('聊天、只读核对、非授权格式、多个模糊来源和新增指导均不能走转换捷径',async t=>{
 for(const variant of ['chat','audit','format','ambiguous','guidance','translate']){
  const {file,job}=fixture(t);const files=[file];if(variant==='chat')job.interactionMode='chat';if(variant==='audit')job.analysisMode='audit';if(variant==='format')job.deliveryFormats=['xlsx'];if(variant==='ambiguous'){files.push({...file,id:'other',name:'other.md'});job.fileIds.push('other');}if(variant==='guidance')job.guidance=[{message:'再改开头'}];if(variant==='translate')job.message='原样转换Word并翻译成英文';
  const tools=createAssistantTools({job,session:{files,messages:[]},save(){},artifact(){throw Error('不能调用');}});assert.equal(tools.definitions.some(d=>d.name==='zhouzhi_convert_text'),false,variant);assert.equal((await convert(tools)).success,false,variant);
 }
 const {file,job}=fixture(t);job.deliveryFormats=['docx'];const tools=createAssistantTools({job,session:{files:[file],messages:[]},save(){},artifact(){throw Error('不能调用');}});assert.equal((await convert(tools,'pdf')).success,false);assert.equal((await tools.execute('zhouzhi_convert_text',{id:'foreign',title:'转换稿',format:'docx'},'foreign')).success,false);
});
test('源文件变化、并行新指导、没有实际内容验证或图片HTML源均不能发布转换成果',async t=>{
 for(const variant of ['source','guidance','unverified','image','html','encoding','numbered','checkbox']){
  const {dir,file,job}=fixture(t);if(variant==='image')fs.writeFileSync(file.path,'# 图片\n\n![图](secret.png)');if(variant==='html')fs.writeFileSync(file.path,'# HTML\n\n<div>原文</div>');if(variant==='encoding')fs.writeFileSync(file.path,Buffer.from([0xff,0xfe,0xfd]));if(variant==='numbered')fs.writeFileSync(file.path,'3. 保留起始编号');if(variant==='checkbox')fs.writeFileSync(file.path,'- [x] 已核对');
  const calls=[],artifact=variant==='unverified'?async()=>({id:'unverified'}):builder(dir,calls,()=>{if(variant==='source')fs.appendFileSync(file.path,'changed');if(variant==='guidance')job.guidance=[{message:'新增要求'}];});
  const tools=createAssistantTools({job,session:{files:[file],messages:[]},save(){},artifact});assert.equal((await convert(tools)).success,false,variant);assert.equal(job.files.length,0,variant);
 }
});
test('纯文本保留#、星号、列表字符、HTML样式字符和表格分隔符，不偷偷解释为Markdown',async t=>{
 const raw='# 这不是标题\n1. 不是自动编号\n**仍为原来的星号**\n  <说明> A & B | C\n路径 C:\\资料\\文件';const body=plainTextMarkdown(raw),plain=nodeText(parseMarkdown(body)).replace(/\s/g,'');assert.equal(plain,raw.replace(/\s/g,''));
 const {dir}=fixture(t);const target=path.join(dir,'plain.docx');await makeDocument('不得加入的额外标题',body,target,{omitTitle:true});assert.equal((await verifyOfficeContent(target,{format:'docx',title:'不得加入的额外标题',body,omitTitle:true})).contentVerified,true);const zip=await officePackage(target),$=await readPart(zip,'word/document.xml'),actual=tags($,'t').text();assert.equal(actual.replace(/\s/g,''),raw.replace(/\s/g,''));assert.doesNotMatch(actual,/不得加入的额外标题/);
});
test('制作前验收不得使用转换写工具，真实内容未读完整的硬检查保持开启',async()=>{
 const job={id:'review',message:'生成Word',status:'running',fileIds:[],files:[],deliveryFormats:['docx'],checkpoint:{analysisDraft:{answer:'草稿',files:[{format:'docx',body:'正文'}]}}};let executed=0;
 await runTaskLoop({job,tools:{definitions:[{name:'zhouzhi_convert_text'},{name:'zhouzhi_read_file'}],execute(){executed++;}},save(){},cancelled:()=>false,analyze(){throw Error('不应重写');},askAI:async(...args)=>{assert.equal(args[6].tools.definitions.some(d=>d.name==='zhouzhi_convert_text'),false);assert.equal((await args[6].tools.execute('zhouzhi_convert_text',{})).success,false);return{ready:true,checks:[{id:'request',status:'passed',reason:'规划完整'}]};}});assert.equal(executed,0);
});


test('专用转换已生成成果与待制作规划分开验收；旧错误缓存不触发重抄或重做',async()=>{
 const draft={answer:'已完成转换',files:[]},job={id:'converted-review',message:'把原文原样转换Word和PDF',status:'running',fileIds:[],files:[{id:'w',name:'原文.docx'},{id:'p',name:'原文.pdf'}],deliveryFormats:['docx','pdf'],checkpoint:{analysisDraft:draft,literalTextSources:{s:{sha256:'source'}},contentChecks:{w:{artifactId:'w',format:'docx',contentVerified:true,outputSha256:'word'},p:{artifactId:'p',format:'pdf',contentVerified:true,outputSha256:'pdf'}},audit:{protocolVersion:3,verdict:{ready:false}},pendingRepair:{instructions:'旧规则误要求重复制作'}}};
 let audits=0;const snapshot={files:[{id:'w',sha256:'word'},{id:'p',sha256:'pdf'}]},options={job,tools:{definitions:[],auditSnapshot:async()=>snapshot},save(){},cancelled:()=>false,analyze(){throw Error('不得重抄原文');},askAI:async(_id,text)=>{audits++;const summary=JSON.parse(text.slice(text.indexOf('\n')+1));assert.equal(summary.stage,'before_final_delivery');assert.equal(summary.verifiedFiles.length,2);assert.deepEqual(summary.draft.files,[]);assert.match(text,/不能因draft.files为空/);return{ready:true,checks:[{id:'request',status:'passed',reason:'两个当前指纹绑定的真实成果符合要求'}]};}};
 await runTaskLoop(options);assert.equal(audits,1);assert.equal(job.checkpoint.audit.protocolVersion,4);assert.equal(job.checkpoint.auditHistory[0].stage,'before_final_delivery');await runTaskLoop(options);assert.equal(audits,1);
 snapshot.files[0].sha256='changed';await assert.rejects(runTaskLoop(options),{code:'TASK_SOURCE_CHANGED'});assert.equal(audits,1);
});
