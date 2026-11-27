import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';
import {runNativeEdit,assertNativeEditSnapshot,recalculateNativeWorkbook} from '../server/assistant-native-edit.mjs';import {createAssistantTools} from '../server/assistant-tools.mjs';import {runTaskLoop,taskPlan,retainFinalEdits} from '../server/assistant-workflow.mjs';
import {assertEditSource} from '../server/assistant-source-scope.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
function fixture(t,format='md'){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-native-proof-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const source={id:'source',name:'合成原件.'+format,path:path.join(dir,'source.'+format)},job={id:'native-'+format,status:'running',message:'只修改合成原件',fileIds:['source'],files:[],guidance:[],deliveryFormats:[format],checkpoint:{}};fs.writeFileSync(source.path,'synthetic original bytes');let builds=0,reviews=0;
 const options={job,source,args:{id:source.id,title:'合成修订',replacements:[]},kind:'edit',dataDir:dir,cancelled:()=>job.status!=='running',save(){},build:async target=>{builds++;fs.writeFileSync(target,'synthetic changed bytes');return{changed:['synthetic operation']};},review:async()=>{reviews++;return format==='md'?null:{allPagesReviewed:true,pageCount:2};},readOutput:async target=>assert.ok(fs.statSync(target).size)};
 const snapshot=()=>({files:[source,...job.files].map(f=>({id:f.id,sha256:hash(fs.readFileSync(f.path))}))});return{dir,source,job,options,snapshot,counts:()=>({builds,reviews})};
}
test('原生编辑复用绑定实际源与成果字节，Word/PPT/Excel和文本采用相同边界',async t=>{
 for(const format of ['md','docx','pptx','xlsx']){
  const f=fixture(t,format);await runNativeEdit(f.options);const file=f.job.files[0],bytes=fs.readFileSync(file.path),proof=f.job.checkpoint.contentChecks[file.id];assert.equal(proof.nativeEditVerified,true);assert.equal(proof.contentVerified,undefined,'原生操作核验不能冒充任意语义内容均已正确');assertNativeEditSnapshot(f.job,f.snapshot());assert.equal((await runNativeEdit(f.options)).alreadyCreated,true);assert.deepEqual(f.counts(),{builds:1,reviews:1});
  fs.writeFileSync(file.path,'tampered');await assert.rejects(runNativeEdit(f.options),{code:'TASK_SOURCE_CHANGED'});assert.throws(()=>assertNativeEditSnapshot(f.job,f.snapshot()),{code:'TASK_SOURCE_CHANGED'});fs.writeFileSync(file.path,bytes);
  fs.writeFileSync(f.source.path,'changed original');await assert.rejects(runNativeEdit(f.options),{code:'TASK_SOURCE_CHANGED'});fs.writeFileSync(f.source.path,'synthetic original bytes');fs.rmSync(file.path);await assert.rejects(runNativeEdit(f.options),{code:'TASK_SOURCE_CHANGED'});assert.deepEqual(f.counts(),{builds:1,reviews:1});assert.equal(f.job.files.length,1);
 }
});
test('只有软件实际重算成功才清除待重算标记；证据绑定成果并在原件复用与最终验收中保留',async t=>{
 const pending={changed:['任务表!D5'],recalculationNeeded:true};
 await assert.rejects(recalculateNativeWorkbook(pending,async()=>{throw Error('软件失败');}),/软件失败/);assert.equal(pending.recalculationNeeded,true);
 await assert.rejects(recalculateNativeWorkbook(pending,async()=>({})),/重算尚未完成/);
 let calls=0;const f=fixture(t,'xlsx'),build=f.options.build;f.options.build=async(...args)=>{await build(...args);return recalculateNativeWorkbook(pending,async()=>{calls++;return{recalculated:true};});};
 const initial=await runNativeEdit(f.options);assert.equal(initial.recalculated,true);assert.equal(initial.recalculationNeeded,false);const proof=f.job.checkpoint.contentChecks[f.job.files[0].id];assert.equal(proof.recalculated,true);assert.equal((await runNativeEdit(f.options)).recalculated,true);assert.equal(calls,1);
 f.job.checkpoint.analysisDraft={answer:'已另存修改版，实际软件重算完成',files:[]};
 await runTaskLoop({job:f.job,tools:{definitions:[],auditSnapshot:async()=>f.snapshot()},save(){},cancelled:()=>false,analyze:async()=>{throw Error('不能重做');},askAI:async(_id,prompt)=>{assert.match(prompt,/"recalculated":true/);assert.match(prompt,/实际软件重算/);return{ready:true,checks:[{id:'request',status:'passed',reason:'已核对'}]};}});
 delete proof.recalculated;const before=JSON.stringify(proof),legacy=await runNativeEdit(f.options);assert.equal(legacy.recalculated,undefined,'旧记录不凭已有缓存或本轮标记倒推重算证据');assert.equal(legacy.recalculationNeeded,true);assert.equal(legacy.recalculationEvidence,'missing');assert.equal(legacy.recoverySourceId,f.source.id);assert.match(legacy.recoveryNote,/不同title/);assert.equal(JSON.stringify(proof),before);assert.equal(calls,1);assert.deepEqual(f.counts(),{builds:1,reviews:1});
});
test('编辑及审阅中源、成果、指引变化或取消不能发布旧版本',async t=>{
 for(const kind of ['source','output','guidance','cancel']){
  const f=fixture(t,'docx');f.options.review=async target=>{if(kind==='source')fs.writeFileSync(f.source.path,'changed');if(kind==='output')fs.writeFileSync(target,'changed');if(kind==='guidance')f.job.guidance.push({message:'补充要求'});if(kind==='cancel')f.job.status='cancelled';return{allPagesReviewed:true,pageCount:1};};
  await assert.rejects(runNativeEdit(f.options),kind==='cancel'?/已停止/:{code:kind==='guidance'?'TASK_AUDIT_CHANGED':'TASK_SOURCE_CHANGED'});assert.equal(f.job.files.length,0);assert.equal(Object.keys(f.job.checkpoint.contentChecks||{}).length,0);
 }
});
test('已有ID不等于核验，旧成果缺少证据时不能被错误验收放行',async t=>{
 const f=fixture(t);await runNativeEdit(f.options);delete f.job.checkpoint.contentChecks;delete f.job.checkpoint.nativeEditSources;f.job.checkpoint.analysisDraft={answer:'旧稿自称完成',files:[]};taskPlan(f.job);let calls=0;
 await assert.rejects(runNativeEdit(f.options),{code:'TASK_SOURCE_CHANGED'});await assert.rejects(runTaskLoop({job:f.job,tools:{definitions:[],auditSnapshot:async()=>f.snapshot()},save(){},cancelled:()=>false,analyze:async()=>{throw Error('不能重做');},askAI:async()=>{calls++;return{ready:true,checks:[{id:'request',status:'passed',reason:'故意错误'}]};}}),{code:'TASK_SOURCE_CHANGED'});assert.equal(calls,0);
});
test('最终验收识别真实原生编辑证据但仍核对语义；未变的缓存不重复验收',async t=>{
 const f=fixture(t);await runNativeEdit(f.options);f.job.checkpoint.analysisDraft={answer:'已另存修改版本',files:[]};let calls=0;
 const options={job:f.job,tools:{definitions:[],auditSnapshot:async()=>f.snapshot()},save(){},cancelled:()=>false,analyze:async()=>{throw Error('不能重写');},askAI:async(_id,prompt)=>{calls++;assert.match(prompt,/"stage":"before_final_delivery"/);assert.match(prompt,/"nativeEditVerified":true/);assert.match(prompt,/"contentVerified":false/);return{ready:true,checks:[{id:'request',status:'passed',reason:'已核对实际操作和本轮要求'}]};}};
 await runTaskLoop(options);await runTaskLoop(options);assert.equal(calls,1);assert.equal(f.job.checkpoint.audit.protocolVersion,8);f.job.checkpoint.audit.protocolVersion=6;await runTaskLoop(options);assert.equal(calls,2,'旧版缓存必须按新核对协议重新核对');fs.writeFileSync(f.job.files[0].path,'changed after audit');await assert.rejects(runTaskLoop(options),{code:'TASK_SOURCE_CHANGED'});assert.equal(calls,2);
});
test('同一任务同时发起相同文本原件编辑只产生一个成果，正常重试不再编辑或审阅',async t=>{
 const f=fixture(t),state={...f.job,taskContract:{mode:'edit',sourceFileIds:[f.source.id]},editOnly:true};fs.writeFileSync(f.source.path,'旧的合成正文');f.source.text='旧的合成正文';let extractions=0,ai=0;
 const tools=createAssistantTools({session:{files:[f.source],messages:[]},job:state,save(){},askAI:async()=>{ai++;throw Error('文本不应审阅');},extractDocument:async file=>{extractions++;return{text:fs.readFileSync(file,'utf8')};}}),args={id:f.source.id,title:'修改',replacements:[{part:'',find:'旧的',replace:'新的'}],cells:[]};
 const result=await Promise.all([tools.execute('zhouzhi_edit_file',args,'one'),tools.execute('zhouzhi_edit_file',args,'two')]);assert.ok(result.every(r=>r.success));assert.equal(state.files.length,1);assert.equal(extractions,1);assert.equal(ai,0);
 assert.equal((await tools.execute('zhouzhi_edit_file',args,'retry')).success,true);assert.equal(extractions,1);assert.equal(fs.readFileSync(state.files[0].path,'utf8'),'新的合成正文');assert.equal(fs.readFileSync(f.source.path,'utf8'),'旧的合成正文');
 t.after(()=>fs.rmSync(state.files[0].path,{force:true}));
});

test('多次编辑不能把被替换的中间版本重新洗成可信原件；最终核对覆盖实际用过的祖先',async t=>{
 const f=fixture(t);await runNativeEdit(f.options);const first=f.job.files[0],bytes=fs.readFileSync(first.path),secondOptions={...f.options,source:first,args:{id:first.id,title:'第二次修改'}};
 fs.writeFileSync(first.path,'tampered parent');await assert.rejects(runNativeEdit(secondOptions),{code:'TASK_SOURCE_CHANGED'});assert.equal(f.job.files.length,1);
 fs.writeFileSync(first.path,bytes);await runNativeEdit(secondOptions);const second=f.job.files[1];assertNativeEditSnapshot(f.job,f.snapshot(),[second]);fs.writeFileSync(first.path,'changed after second edit');await assert.rejects(runNativeEdit(secondOptions),{code:'TASK_SOURCE_CHANGED'});assert.throws(()=>assertNativeEditSnapshot(f.job,f.snapshot(),[second]),{code:'TASK_SOURCE_CHANGED'});
});

test('交付后归档的中间稿仍被私有核对，不出现在可操作文件列表或重复交付',async t=>{
 const f=fixture(t);await runNativeEdit(f.options);const first=f.job.files[0];await runNativeEdit({...f.options,source:first,args:{id:first.id,title:'second'}});const second=f.job.files[1];f.job.editOnly=true;retainFinalEdits(f.job);assert.deepEqual(f.job.files.map(x=>x.id),[second.id]);assert.deepEqual(f.job.checkpoint.intermediateOutputs.map(x=>x.id),[first.id]);
 f.job.taskContract={mode:'edit',sourceFileIds:[f.source.id]};assert.equal(assertEditSource(f.job,second),true);assert.throws(()=>assertEditSource(f.job,{id:'unrelated'}),{code:'TASK_UNAUTHORIZED'});
 const tools=createAssistantTools({session:{files:[f.source],messages:[]},job:f.job,save(){}}),snap=await tools.auditSnapshot();assert.ok(snap.files.some(x=>x.id===first.id));assertNativeEditSnapshot(f.job,snap,[second]);
 const listed=await tools.execute('zhouzhi_list_files',{},'list');assert.equal(listed.success,true);assert.ok(!JSON.stringify(listed).includes(first.id));const denied=await tools.execute('zhouzhi_read_file',{id:first.id,offset:0,limit:100},'archived-read');assert.equal(denied.success,false);
 await runNativeEdit({...f.options,source:second,args:{id:second.id,title:'third'}});retainFinalEdits(f.job);assert.equal(f.job.files.length,1);assert.deepEqual(f.job.checkpoint.intermediateOutputs.map(x=>x.id),[first.id,second.id]);
 fs.writeFileSync(first.path,'tampered archived ancestor');const changed=await tools.auditSnapshot();assert.throws(()=>assertNativeEditSnapshot(f.job,changed),{code:'TASK_SOURCE_CHANGED'});
});

test('交付阶段续跑也会重读原生成果；后续文件制作期间被替换的成果不能发布',async t=>{
 const {createAssistant}=await import('../server/preview-assistant.mjs');
 for(const tamper of [false,true]){
  const f=fixture(t);await runNativeEdit(f.options);const native=f.job.files[0],session={id:'s',name:'合成续跑',files:[f.source],messages:[],interactionMode:'work'},job=f.job;
  Object.assign(job,{type:'general',sessionId:'s',status:'failed',canResume:true,interactionMode:'work',editOnly:false,taskContract:{mode:'create',formats:['md'],sourceFileIds:[],deliveryAuthorized:true}});job.checkpoint.result={answer:'合成续跑完成',files:[{title:'附页',format:'md',body:'合成附页'}]};job.checkpoint.stage='delivery';let ai=0,finish,watch=false;const terminal=new Promise(resolve=>finish=resolve);
  const assistant=createAssistant({db:{sessions:[session],jobs:[job]},save(){if(watch&&['completed','failed'].includes(job.status))finish();},askAI:async()=>{ai++;throw Error('已有交付检查点，不应再次分析');},steerAI:async()=>false,cancelAI:async()=>{},fileContext:()=>[],imageInputs:()=>[],artifact:async()=>{if(tamper)fs.writeFileSync(native.path,'late replacement');const output=path.join(f.dir,'appendix.md');fs.writeFileSync(output,'合成附页');return{id:'appendix',name:'附页.md',path:output};}});
  watch=true;assistant.continue(job.id);await terminal;
  assert.equal(ai,0);assert.equal(job.status,tamper?'failed':'completed');if(tamper){assert.equal(job.errorCode,'TASK_SOURCE_CHANGED');assert.equal(session.messages.filter(m=>m.role==='assistant').length,0);}else assert.equal(session.messages.filter(m=>m.role==='assistant').length,1);
 }
});

test('已核验原生编辑的重复回执不改变事实，不触发第二次最终验收',async t=>{
 const f=fixture(t),state={...f.job,taskContract:{mode:'edit',sourceFileIds:[f.source.id]},editOnly:true};fs.writeFileSync(f.source.path,'旧的合成正文');f.source.text='旧的合成正文';const tools=createAssistantTools({session:{files:[f.source],messages:[]},job:state,save(){},askAI:async()=>{throw Error('文本无需页面审阅');},extractDocument:async file=>({text:fs.readFileSync(file,'utf8')})}),args={id:f.source.id,title:'合成修改',replacements:[{part:'',find:'旧的',replace:'新的'}],cells:[]};
 await tools.execute('zhouzhi_edit_file',args,'initial');t.after(()=>fs.rmSync(state.files[0].path,{force:true}));state.checkpoint.analysisDraft={answer:'已另存修改版',files:[]};let calls=0;const o={job:state,tools,save(){},cancelled:()=>false,analyze:async()=>{throw Error('不重写');},askAI:async()=>{calls++;return{ready:true,checks:[{id:'request',status:'passed',reason:'已核对'}]};}};
 await runTaskLoop(o);assert.equal((await tools.execute('zhouzhi_edit_file',args,'repeat')).success,true);await runTaskLoop(o);assert.equal(calls,1);t.after(()=>fs.rmSync(state.files[0].path,{force:true}));
});
