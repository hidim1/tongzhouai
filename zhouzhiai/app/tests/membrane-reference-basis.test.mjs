import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {KnowledgeStore} from '../server/knowledge-store.mjs';
import {indexDocument} from '../server/knowledge-graph.mjs';
import {researchTools} from '../server/membrane-research-tools.mjs';
import {referenceRole} from '../server/membrane-reference-basis.mjs';
import {createMembraneAgent,publicMembraneAgent} from '../server/membrane-agent.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t,{standard=true}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'membrane-basis-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const contents={
    ...(standard?{'工艺研发准则/电驱动膜装置工艺研发准则-V1.0.pdf':'电驱动膜极水浓度和压力应根据具体试验工况核对，不适用于卷式压力驱动膜。'}:{}),
    '供应商手册/型号甲泵手册.pdf':'泵流量与扬程应逐个工况核对，缺少运行点时不得选定型号。',
    '研发案例/SW8040-8N40N1-V1H4(12)-工艺材料清单.xlsx':'循环泵功率属于历史案例，需要按当前工况复核，不是通用标准。',
  };
  const files=[];for(const [relativePath,text] of Object.entries(contents)){
    const file=path.join(dir,'snapshot/原始资料',relativePath);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);
    files.push({relativePath,sha256:hash(text),bytes:Buffer.byteLength(text)});
  }
  fs.writeFileSync(path.join(dir,'snapshot/资料来源与校验清单.json'),JSON.stringify({version:1,fileCount:files.length,source:{reportedFileCount:files.length},archive:{sha256:'1'.repeat(64)},files}));
  const store=new KnowledgeStore({dataDir:dir});await store.importSnapshot({snapshotRelativePath:'snapshot',slug:'coil-engineering'});
  for(let task;(task=store.claim());){const text=fs.readFileSync(path.join(dir,task.locations[0]),'utf8');store.complete(task,{status:'text_ready',units:[{ordinal:1,kind:'page',label:'第1页',text,status:'text',structured:{}}],notes:[],issues:[]});}
  const docs=store.db.prepare('SELECT title,current_version_id versionId FROM documents').all();for(const d of docs)indexDocument(store,d.versionId);store.close();
  return {dir,docs,tools:researchTools(dir)};
}
const entry=(doc,action='compare',ordinal=1)=>({versionId:doc.versionId,ordinal,action,applicability:'仅限本次明确的对应工艺和型号',reason:'已按本轮工况核对来源，缺少参数保持待确认'});
const read=(tools,doc)=>tools.execute('membrane_read_reference',{versionId:doc.versionId,ordinal:1,offset:0});
function selection(catalog){
  const standard=catalog.documents.find(d=>d.standardCandidate),manual=catalog.documents.find(d=>d.role==='technical_reference');
  return {standard,manual};
}

test('classification separates company standards, model manuals, calculations and historical standard cases',()=>{
  assert.equal(referenceRole({title:'品牌统一表'}).standardCandidate,true);
  assert.equal(referenceRole({title:'电驱动膜装置工艺研发准则-V1.0'}).scope,'电驱动膜');
  assert.equal(referenceRole({title:'SW8040-8N40N1-V1H4(12)-标准装备研发规模计算表'}).standardCandidate,false);
  assert.equal(referenceRole({title:'20261027外围管路核算表'}).role,'calculation_reference');
  assert.equal(referenceRole({title:'南方泵参数手册'}).role,'technical_reference');
});

test('catalog puts standards first without pretending they apply; original reading is mandatory for adoption',async t=>{
  const {tools}=await fixture(t);assert.match(tools.validationIssues().join(),/目录/);
  assert.throws(()=>tools.execute('membrane_reference_catalog',{offset:30}),/offset=0/);
  const catalog=tools.execute('membrane_reference_catalog',{offset:0});assert.equal(catalog.documents[0].standardCandidate,true);
  assert.equal(JSON.stringify(catalog).includes('data_relative_path'),false);
  const {standard,manual}=selection(catalog);
  assert.throws(()=>tools.execute('membrane_record_basis',{standardReview:'字'.repeat(1001),decisions:[],gaps:[]}),/1000字/);
  assert.match(standard.boundary,/不等于国家/);
  assert.throws(()=>tools.execute('membrane_read_reference',{versionId:'arbitrary',ordinal:1,offset:0}),/本轮/);
  const query=tools.execute('membrane_research',{query:'泵流量扬程'});assert(query.sources.length);
  const args={standardReview:'电驱动准则与本轮压力膜工况不符，不作为参数依据。',decisions:[entry(standard,'exclude',0),entry(manual)],gaps:['缺少本项目适用的压力驱动准则与确认工况。']};
  assert.throws(()=>tools.execute('membrane_record_basis',{...args,decisions:[entry(standard,'exclude',999)]}),/不能编造页码/);
  assert.throws(()=>tools.execute('membrane_record_basis',args),/必须回读/);
  read(tools,manual);const record=tools.execute('membrane_record_basis',args);
  assert.equal(record.engineeringApproved,false);assert.deepEqual(tools.validationIssues(),[]);
  assert.equal(record.decisions[1].sourceId,manual.versionId+':1');
});

test('cannot bypass standards using only historical cases; missing standards stay explicit',async t=>{
  const {tools}=await fixture(t);const catalog=tools.execute('membrane_reference_catalog',{offset:0});
  const historical=catalog.documents.find(d=>d.role==='historical_case');read(tools,historical);
  assert.throws(()=>tools.execute('membrane_record_basis',{standardReview:'先沿用案例',decisions:[entry(historical)],gaps:['缺参数']}),/不能直接跳过标准/);
  const empty=await fixture(t,{standard:false});empty.tools.execute('membrane_reference_catalog',{offset:0});
  assert.throws(()=>empty.tools.execute('membrane_record_basis',{standardReview:'未找到准则',decisions:[],gaps:[]}),/未采用标准/);
  assert.equal(empty.tools.execute('membrane_record_basis',{standardReview:'当前库无适用标准，不能编造标准值',decisions:[],gaps:['缺适用准则与确认后的工况']} ).recorded,true);
});

test('basis is invalidated by continued research, changed OCR/source, or a superseded document version',async t=>{
  const {tools,dir}=await fixture(t);const {standard}=selection(tools.execute('membrane_reference_catalog',{offset:0}));read(tools,standard);
  const args={standardReview:'本次电驱动工况先核企业准则，再核设备手册。',decisions:[entry(standard,'adopt')],gaps:[]};
  tools.execute('membrane_record_basis',args);assert.deepEqual(tools.validationIssues(),[]);
  tools.execute('membrane_research',{query:'电驱动膜极水'});assert.match(tools.validationIssues().join(),/最新资料选择/);
  tools.execute('membrane_record_basis',args);
  const store=new KnowledgeStore({dataDir:dir});store.db.prepare(`UPDATE content_units SET text_sha256=? WHERE extraction_id=(SELECT e.id FROM document_versions v JOIN extractions e ON e.blob_sha256=v.blob_sha256 WHERE v.id=?)`).run('f'.repeat(64),standard.versionId);store.close();
  assert.match(tools.validationIssues().join(),/原文或识别结果已变化/);
  read(tools,standard);tools.execute('membrane_record_basis',args);
  const update=new KnowledgeStore({dataDir:dir});update.db.prepare('UPDATE documents SET current_version_id=NULL WHERE current_version_id=?').run(standard.versionId);update.close();
  assert.match(tools.validationIssues().join(),/版本已更新/);
});

test('scanned standards retain OCR provenance and require explicit review gaps rather than silent approval',async t=>{
  const {dir,tools,docs}=await fixture(t),standard=docs.find(d=>d.title.includes('工艺研发准则'));
  const store=new KnowledgeStore({dataDir:dir});
  const blob=store.db.prepare('SELECT blob_sha256 FROM document_versions WHERE id=?').get(standard.versionId).blob_sha256;
  store.db.prepare("UPDATE content_units SET text='',text_sha256=?,status='needs_ocr' WHERE extraction_id=(SELECT id FROM extractions WHERE blob_sha256=?)").run(hash(''),blob);
  store.queueOCR(blob);const task=store.claimOCR(blob);
  store.completeOCR(task,{text:'扫描准则中的电驱动膜要求，识别参数须核原件。',lines:[],blankCandidate:false,reviewRequired:true,metadata:{}});store.close();
  const cat=tools.execute('membrane_reference_catalog',{offset:0});assert.equal(cat.documents.find(d=>d.versionId===standard.versionId).ocrCompleted,1);
  const page=read(tools,standard);assert.equal(page.nativeText,'');assert(page.ocrText);assert.equal(page.ocrNeedsReview,true);
  const args={standardReview:'适用电驱动工况，识别疑点仍须复核。',decisions:[entry(standard,'adopt')],gaps:[]};
  assert.throws(()=>tools.execute('membrane_record_basis',args),/识别.*待复核/);
  tools.execute('membrane_record_basis',{...args,gaps:['扫描原件参数与单位尚待人工核对']});assert.deepEqual(tools.validationIssues(),[]);
});

test('knowledge entitlement is rechecked by every reference tool',async t=>{
  const {tools}=await fixture(t),previous={mode:process.env.ZHOUZHI_MEMBER_MODE,user:process.env.ZHOUZHI_MEMBER_USERNAME};
  try{
    process.env.ZHOUZHI_MEMBER_MODE='1';process.env.ZHOUZHI_MEMBER_USERNAME='zhouzhi09';
    assert.throws(()=>tools.execute('membrane_reference_catalog',{offset:0}),/无法读取知识库/);
  }finally{
    for(const [key,value] of [['ZHOUZHI_MEMBER_MODE',previous.mode],['ZHOUZHI_MEMBER_USERNAME',previous.user]])if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
});

test('missing OCR runtime fails before claiming any page or creating failed page records',async t=>{
  const {dir}=await fixture(t),store=new KnowledgeStore({dataDir:dir});
  store.db.exec("UPDATE content_units SET status='needs_ocr'");store.queueOCR();const before=store.ocrStatus();store.close();
  const run=spawnSync(process.execPath,['scripts/knowledge-ocr.mjs','--data',dir,'--python','python3','--binary',path.join(dir,'missing-ocr')],{encoding:'utf8'});
  assert.notEqual(run.status,0);assert.match(run.stderr,/LOCAL_OCR_RUNTIME_UNAVAILABLE/);
  const after=new KnowledgeStore({dataDir:dir});assert.deepEqual(after.ocrStatus(),before);after.close();
});

test('Agent tool loop rejects one-shot and summary-only evidence, repairs it and retains a private basis',async t=>{
  const {dir}=await fixture(t),job={id:'basis-test',type:'bom-audit',projectId:'project',status:'running'};
  const schema={type:'object',properties:{answer:{type:'string'}},required:['answer'],additionalProperties:false};
  const candidate={answer:'缺本项目适用的压力驱动准则，泵参数待工况确认。'};
  const value=r=>JSON.parse(r.contentItems[0].text);let turns=0;
  const runner=createMembraneAgent({knowledgeDataDir:dir,db:{jobs:[job]},save:()=>{},askAI:async(id,prompt,s,images,p,e,o)=>{
    turns++;assert.match(o.deliveryInstructions,/标准缺失就列缺口/);
    const call=async(name,args)=>{const r=await o.tools.execute(name,args,name);assert.equal(r.success,true,JSON.stringify(r));return value(r);};
    await call('membrane_read_task',{page:0});await call('membrane_plan',{steps:[{title:'核对标准适用性',criterion:'来源可回读，缺口不编造'}]});
    const early=await call('membrane_validate_result',{candidate});assert.equal(early.valid,false);
    const {standard,manual}=selection(await call('membrane_reference_catalog',{offset:0}));
    await call('membrane_read_reference',{versionId:manual.versionId,ordinal:1,offset:0});
    await call('membrane_record_basis',{standardReview:'本轮压力膜不能套用电驱动准则。',decisions:[entry(standard,'exclude',0),entry(manual)],gaps:['缺压力驱动准则和单泵工况']});
    assert.equal((await call('membrane_validate_result',{candidate})).valid,true);
    return candidate;
  }});
  assert.deepEqual(await runner.run(job.id,'按本项目工况核对泵选型。',schema),candidate);assert.equal(turns,1);
  const basis=job.checkpoint.membraneAgent.runs[0].referenceBasis;assert.equal(basis.decisions.length,2);
  assert(basis.decisions[1].readOffsets.includes(0));assert.doesNotMatch(JSON.stringify(publicMembraneAgent(job)),/referenceBasis|versionId|standardReview/);
  assert.deepEqual(publicMembraneAgent(job).referenceReview,{standardsUsed:0,pending:['缺压力驱动准则和单泵工况'],engineeringApproved:false});
});

test('drawing-plan and native-quantity do not reopen design decisions even with a populated library',async t=>{
  const {dir}=await fixture(t);
  for(const evidenceScope of ['drawing-plan','native-quantity']){
    const job={id:evidenceScope,type:'bom-audit',projectId:'project',status:'running'};
    const schema={type:'object',properties:{answer:{type:'string'}},required:['answer'],additionalProperties:false},candidate={answer:'只核本版已确认的清单'};
    const runner=createMembraneAgent({knowledgeDataDir:dir,db:{jobs:[job]},save:()=>{},askAI:async(id,p,s,im,pr,e,o)=>{
      assert(!o.tools.definitions.some(d=>d.name==='membrane_reference_catalog'));
      await o.tools.execute('membrane_read_task',{page:0});await o.tools.execute('membrane_plan',{steps:[{title:'按本版核对',criterion:'不改选型'}]});
      const result=await o.tools.execute('membrane_validate_result',{candidate});assert.equal(JSON.parse(result.contentItems[0].text).valid,true);return candidate;
    }});
    await runner.run(job.id,'按本版核对',schema,[],undefined,'medium',{evidenceScope});
  }
});
