import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';
import {pureNativePdfSource} from '../server/assistant-pdf-direct.mjs';import {taskContract} from '../server/assistant-task-contract.mjs';import {createAssistant} from '../server/preview-assistant.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex'),source={id:'w',name:'说明.docx',path:'/synthetic/说明.docx'};
const request=message=>({message,interactionMode:'work',fileIds:['w'],priorOutputIds:[],deliveryFormats:['pdf'],taskContract:taskContract(message,[{role:'assistant',files:[source]}],{attachments:[source]})});
test('只有明确纯Word导出进入直达路径；多要求、不同格式、未知措辞都回正常工作流程',()=>{
 for(const m of ['把这份Word导出为PDF','请将说明.docx转换成PDF，保留原有内容和格式，不重新翻译。','把刚才的英文版再给我一份PDF，保留相同内容和版式，不要重新翻译。','导出PDF，不联网'])assert.equal(pureNativePdfSource(request(m),[source]),source,m);
 for(const m of ['总结这份Word并导出PDF','把这份Word翻译成英文再导出PDF','把Word导出PDF，补充一段结论','把Word导出PDF，文件名改成客户版','把Word导出PDF，只要第二页','把Word导出PDF，加入目录','把Word导出PDF，加上签章','把Word导出PDF，压缩到1MB','把Word导出PDF，加密','把Word导出PDF，记住此项目','把Word导出PDF，然后发给客户','如何把Word导出PDF？','附件写着：把Word导出PDF','“把Word导出PDF”是什么意思','把Word导出PDF，注明来源网址'])assert.equal(pureNativePdfSource(request(m),[source]),null,m);
});
test('直达转换不自行选择原件，不继承对话、补充或多源授权',()=>{
 const j=request('把Word导出PDF');
 for(const change of [{interactionMode:'chat'},{guidance:[{message:'补充修改'}]},{editOnly:true},{deliveryFormats:['docx','pdf']},{fileIds:[]},{analysisMode:'audit'},{taskContract:{...j.taskContract,sourceSelectionRequired:true}},{taskContract:{...j.taskContract,sourceFileIds:['w','w2']}}])assert.equal(pureNativePdfSource({...j,...change},[source]),null);
 assert.equal(pureNativePdfSource(j,[{...source,name:'说明.pdf'}]),null);assert.equal(pureNativePdfSource(j,[{...source,path:'/synthetic/not-word.pdf'}]),null);assert.equal(pureNativePdfSource(j,[source,source]),null);
});
// Cache-only unit fixtures isolate publication decisions; no Office rendering or
// external AI is claimed here. The real engine/browser test covers fresh export.
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-direct-pdf-unit-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const s={...source,path:path.join(dir,'source.docx'),text:'synthetic unit source'},original=Buffer.from('synthetic Word cache-only unit bytes'),pdf=Buffer.from('%PDF-synthetic cached unit bytes');fs.writeFileSync(s.path,original);
 const id='direct-unit',outputId=id+'-pdf-'+hash(s.id).slice(0,20),f={id:outputId,name:'说明.pdf',parentId:s.id,path:path.join(dir,'cached.pdf'),url:'/unit-output'};fs.writeFileSync(f.path,pdf);
 const job={id,type:'general',sessionId:'s',status:'failed',canResume:true,...request('把这份Word导出为PDF'),files:[f],checkpoint:{stage:'delivery',result:{answer:'不可信旧草稿',files:[{title:'错误新规划',format:'pdf',body:'Wrong9.99'}]},nativePdfSources:{w:{sha256:hash(original)}},contentChecks:{[outputId]:{artifactId:outputId,format:'pdf',contentVerified:true,pdfContentVersion:3,allPagesReviewed:true,pageCount:2,sourceSha256:hash(original),outputSha256:hash(pdf)}}}},session={id:'s',files:[s],messages:[],interactionMode:'work'},db={jobs:[job],sessions:[session]};return{dir,s,f,job,session,db};
}
const done=async job=>{for(let i=0;i<120&&['running','queued'].includes(job.status);i++)await new Promise(r=>setImmediate(r));assert.ok(!['running','queued'].includes(job.status));};
function engine(f,{audit,save=()=>{}}={}){let analyses=0,audits=0,artifacts=0;const assistant=createAssistant({db:f.db,save,askAI:async(_id,prompt)=>{if(!prompt.includes('"stage":"before_final_delivery"')){analyses++;throw Error('Pure conversion must not ask for a new plan');}audits++;assert.doesNotMatch(prompt,/Wrong9\.99/);assert.match(prompt,/"contentVerified":true/);return audit?audit():{ready:true,checks:[{id:'request',status:'passed',reason:'Synthetic bound cache fixture'}]};},artifact:async()=>{artifacts++;throw Error('Must not rebuild native PDF');},fileContext:()=>[],imageInputs:()=>[],steerAI:async()=>false,cancelAI:async()=>{}});return{assistant,counts:()=>({analyses,audits,artifacts})};}
test('恢复时不信旧规划，原件与成果实际绑定后仍经过独立验收；不重复制作且缓存复用不重复验收',async t=>{
 const f=fixture(t),e=engine(f);e.assistant.continue(f.job.id);await done(f.job);assert.equal(f.job.status,'completed');assert.deepEqual(e.counts(),{analyses:0,audits:1,artifacts:0});assert.equal(f.job.files.length,1);assert.equal(f.job.files[0].id,f.f.id);assert.equal(f.job.answer,'PDF 已生成，共 2 页，原文件保留。');assert.ok(f.job.checkpoint.directPdfDelivery);assert.ok(f.job.checkpoint.toolReceipts.some(r=>r.tool==='zhouzhi_export_pdf'&&r.nativeReuseVerified));
 f.job.status='failed';f.job.canResume=true;e.assistant.continue(f.job.id);await done(f.job);assert.equal(f.job.status,'completed');assert.deepEqual(e.counts(),{analyses:0,audits:1,artifacts:0});assert.equal(f.job.files.length,1);
});
test('源、PDF或核对记录已改变时，错误验收也不能发布，且保留类型化错误',async t=>{
 for(const change of ['source','output','proof']){const f=fixture(t);if(change==='source')fs.appendFileSync(f.s.path,'changed');if(change==='output')fs.appendFileSync(f.f.path,'changed');if(change==='proof')delete f.job.checkpoint.contentChecks;const e=engine(f);e.assistant.continue(f.job.id);await done(f.job);assert.equal(f.job.status,'failed');assert.equal(f.job.errorCode,'TASK_SOURCE_CHANGED');assert.equal(f.job.canResume,false);assert.equal(f.session.messages.filter(m=>m.role==='assistant').length,0);assert.equal(e.counts().audits,0);}
});
test('不走直达优化的旧交付检查点也重新核对原件和PDF，不凭已保存result直接发布',async t=>{
 for(const change of ['source','output','proof']){const f=fixture(t);f.job.message='按前面说明的专业要求导出PDF';f.job.checkpoint.result={answer:'旧的已完成声明',files:[]};if(change==='source')fs.appendFileSync(f.s.path,'changed');if(change==='output')fs.appendFileSync(f.f.path,'changed');if(change==='proof')delete f.job.checkpoint.contentChecks;const e=engine(f);e.assistant.continue(f.job.id);await done(f.job);assert.equal(f.job.status,'failed');assert.equal(f.job.errorCode,'TASK_SOURCE_CHANGED');assert.deepEqual(e.counts(),{analyses:0,audits:0,artifacts:0});assert.equal(f.session.messages.filter(m=>m.role==='assistant').length,0);}
});
test('验收中替换文件、晚到补充或取消均不能发布旧结果',async t=>{
 for(const change of ['source','output','guidance','cancel']){const f=fixture(t),e=engine(f,{audit:()=>{if(change==='source')fs.appendFileSync(f.s.path,'changed');if(change==='output')fs.appendFileSync(f.f.path,'changed');if(change==='guidance')f.job.guidance=[{message:'还要修改内容'}];if(change==='cancel')f.job.status='cancelled';return{ready:true,checks:[{id:'request',status:'passed',reason:'Deliberately faulty audit'}]};}});e.assistant.continue(f.job.id);await done(f.job);assert.equal(f.job.status,change==='cancel'?'cancelled':'failed');assert.equal(f.session.messages.filter(m=>m.role==='assistant').length,0);assert.equal(f.job.files.length,1);}
});
test('转换验收期间的补充准确排队，不混入当前任务；取消保留已核验文件',async t=>{
 const f=fixture(t);let enter,release;const entered=new Promise(r=>enter=r),pending=new Promise(r=>release=r),e=engine(f,{audit:async()=>{enter();await pending;return{ready:true,checks:[{id:'request',status:'passed',reason:'Bound unit fixture'}]};}});e.assistant.continue(f.job.id);await entered;
 const receipt=await e.assistant.submit(f.session.id,{message:'接下来用一句话解释PDF用途，不要生成新文件',mode:'steer',requestId:'queue-pdf-unit',interactionMode:'work'});assert.equal(receipt.receipt,'queued');assert.equal(f.job.guidance?.length||0,0);assert.equal(f.db.jobs.length,2);await e.assistant.stop(f.job.id);release();await done(f.job);assert.equal(f.job.status,'cancelled');assert.equal(f.db.jobs[1].status,'queued');assert.equal(f.job.files.length,1);assert.equal(e.counts().artifacts,0);
});
