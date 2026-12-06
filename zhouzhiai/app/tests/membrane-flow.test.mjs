import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import JSZip from 'jszip';
const data=fs.mkdtempSync(os.tmpdir()+'/zhouzhi-reference-regression-');process.env.TONGZHOU_DATA_DIR=data;process.env.TONGZHOU_NO_AUTO_CONNECT='1';
const {readFlowSources}=await import('../server/membrane-flow-plan.mjs'),{validateReferenceDecision,buildReferenceGraph,verifyReferenceGraph,planReferenceWithAI,referenceSymbols,referencePrerequisiteIssues,referenceScopeIssues}=await import('../server/membrane-flow-reference.mjs'),{createReferenceDxf,verifyReferenceReadback}=await import('../server/membrane-flow-reference-cad.mjs'),{fillStepOneTemplate}=await import('../server/membrane-step-one-template.mjs');
const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-flow-synthetic.json',import.meta.url))),n=draft.processRoutes.nodes[0],keys=[...Object.entries(draft.values),...Object.entries(n.values),...Object.entries(n.review.values)].filter(([,v])=>typeof v==='string'&&v.trim()).map(([k])=>k),inputs={};
for(const kind of ['proposal','scale'])inputs[kind]=(await fillStepOneTemplate(fs.readFileSync(new URL('../server/templates/membrane-step-one/'+kind+'.xlsx',import.meta.url)),draft,kind,{originalSheetsOnly:true})).bytes;
const e=await readFlowSources(inputs.proposal,inputs.scale,'scale',keys),answer=e=>({application:'industrial-material',mode:'batch-one-loop',cipPump:'shared-feed',tankRole:'cip',sourceIds:e.facts.filter(f=>f.document==='scale'&&f.usable).map(f=>f.id),ruleIds:['SCOPE','MODES','GUARD','CIPFILTER','BACKFLOW','TAGS','VERSIONS'],questions:['泵型号、功率、管径、膜壳透析口及清洗压力待工程核实，不采用例图值']});
test('原模板导出与公式计数：不增表，保留样式与原始图片',async()=>{
 const f=e.facts.find(f=>f.key==='pump3Count');assert.equal(f.value,'1');assert.equal(f.formula,'K45');assert(f.dependencies.length===1);assert.equal(e.facts.find(f=>f.key==='shells').value,'4');assert(!JSON.stringify(e).includes('合成测试业主'));
 for(const kind of ['proposal','scale']){const a=await JSZip.loadAsync(fs.readFileSync(new URL('../server/templates/membrane-step-one/'+kind+'.xlsx',import.meta.url))),b=await JSZip.loadAsync(inputs[kind]);const before=await a.file('xl/styles.xml').async('string'),after=await b.file('xl/styles.xml').async('string');if(kind==='proposal')assert.equal(after,before);else{const styles=x=>[...x.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].matchAll(/<xf\b[^>]*(?:\/>|>[\s\S]*?<\/xf>)/g)].map(m=>m[0]);assert.deepEqual(styles(after).slice(0,styles(before).length),styles(before));assert.equal(styles(after).length,styles(before).length+3);}const names=async z=>[...(await z.file('xl/workbook.xml').async('string')).matchAll(/<sheet\b[^>]*name="([^"]+)"/g)].map(m=>m[1]);assert.deepEqual(await names(b),await names(a));for(const p of Object.keys(a.files).filter(x=>/^xl\/media\//.test(x)&&!a.files[x].dir))assert.deepEqual(await b.file(p).async('nodebuffer'),await a.file(p).async('nodebuffer'));}
});
test('AI必须实际读两表和设计资料，模式或配置不明确时拒绝套图',async()=>{
 await assert.rejects(planReferenceWithAI({id:'no-read',evidence:e,askAI:async()=>answer(e)}),/读取回执/);const missingSource=structuredClone(answer(e));missingSource.sourceIds=missingSource.sourceIds.filter(id=>id!==e.facts.find(f=>f.document===e.primary&&f.key==='C8').id);assert.throws(()=>validateReferenceDecision(e,missingSource),/未引用配置判断/);const receipts=[];const g=await planReferenceWithAI({id:'read',evidence:e,askAI:async(_id,_p,_s,_i,_pr,_eff,o)=>{assert.equal(_s.properties.sourceIds.minItems,5);assert.equal(_s.properties.sourceIds.maxItems,5);assert.equal(_s.properties.sourceIds.items.enum.length,5);assert(_s.properties.sourceIds.items.enum.every(id=>e.facts.some(f=>f.id===id&&['C8','C9','labProcess','C24','C25'].includes(f.key))));await o.tools.execute('read_project_tables',{},'tables');await o.tools.execute('read_cad_design_reference',{},'rules');await o.tools.execute('read_engineering_audit',{},'audit');return answer(e);},onReceipt:r=>receipts.push(r)});assert.equal(g.decision.budget.shells,4);assert.equal(receipts.filter(r=>r.operation.startsWith('read_')).length,3);
 for(const [key,value]of [['C8','连续式'],['groupsA','2'],['shellsA','3'],['C20','全手动'],['pump3Flow','60']]){const bad=structuredClone(e);bad.facts.find(f=>f.document==='scale'&&f.key===key).value=value;assert.throws(()=>validateReferenceDecision(bad,answer(bad)));}assert.throws(()=>validateReferenceDecision(e,{...answer(e),cipPump:'independent'}));assert.throws(()=>validateReferenceDecision(e,{...answer(e),sourceIds:['fake']}));
});
test('必需泵工况流量缺失在调用AI前拦截，不用旧模板或生产通量猜值',async()=>{
 const missing=structuredClone(e);missing.facts=missing.facts.filter(f=>!['pump0Flow','pump1Flow'].includes(f.key));
 const issues=referencePrerequisiteIssues(missing);assert.deepEqual(issues.map(x=>x.key),['pump0Flow','pump1Flow']);assert(issues.every(x=>x.category==='project-input'));let calls=0;
 await assert.rejects(planReferenceWithAI({id:'missing-flow',evidence:missing,askAI:async()=>{calls++;throw Error('must not call');}}),err=>err.code==='FLOW_INPUT_REQUIRED'&&err.issues.length===2);assert.equal(calls,0);assert.deepEqual(referencePrerequisiteIssues(e),[]);
});
test('已填写连续式或不停机CIP属于能力边界，保留原值并在AI前拦截',async()=>{
 assert.deepEqual(referenceScopeIssues(e),[]);
 for(const [key,value]of [['C8','连续式'],['C9','不停机 CIP']]){
  const outside=structuredClone(e);outside.facts.find(f=>f.document===outside.primary&&f.key===key).value=value;
  const before=JSON.stringify(outside.facts);let calls=0;const issues=referenceScopeIssues(outside);
  assert.equal(issues.length,1);assert.equal(issues[0].key,key);assert.equal(issues[0].category,'capability');assert.match(issues[0].message,/输入已保留/);
  await assert.rejects(planReferenceWithAI({id:'scope-'+key,evidence:outside,askAI:async()=>{calls++;throw Error('must not call');}}),err=>err.code==='FLOW_SCOPE_UNSUPPORTED'&&err.issues[0].category==='capability');
  assert.equal(calls,0);assert.equal(JSON.stringify(outside.facts),before);
 }
});
test('高于40bar在AI前归为能力边界，空白或零压力归为待填写；40bar边界仍支持',async()=>{
 const edge=structuredClone(e);edge.facts.find(f=>f.document===edge.primary&&f.key==='F14').value='40';assert.deepEqual(referenceScopeIssues(edge),[]);assert.deepEqual(referencePrerequisiteIssues(edge),[]);
 for(const value of['40.1','60']){const outside=structuredClone(edge);outside.facts.find(f=>f.document===outside.primary&&f.key==='F14').value=value;let calls=0;const before=JSON.stringify(outside.facts);await assert.rejects(planReferenceWithAI({id:'high-pressure-'+value,evidence:outside,askAI:async()=>{calls++;}}),err=>err.code==='FLOW_SCOPE_UNSUPPORTED'&&err.issues.some(i=>i.key==='F14'&&i.category==='capability'));assert.equal(calls,0);assert.equal(JSON.stringify(outside.facts),before);}
 for(const value of['','0']){const missing=structuredClone(edge);missing.facts.find(f=>f.document===missing.primary&&f.key==='F14').value=value;let calls=0;await assert.rejects(planReferenceWithAI({id:'missing-pressure',evidence:missing,askAI:async()=>{calls++;}}),err=>err.code==='FLOW_INPUT_REQUIRED'&&err.issues.filter(i=>i.key==='F14'&&i.category==='project-input').length===1);assert.equal(calls,0);}
});
test('读取来源在工作簿阶段间响应取消，不继续解析另一份文件',async()=>{
 let checks=0;await assert.rejects(readFlowSources(inputs.proposal,Buffer.from('not a workbook'),'scale',keys,null,{check:()=>{if(++checks===2)throw Object.assign(Error('cancel-source-read'),{code:'TEST_ABORT'});}}),err=>err.code==='TEST_ABORT');assert.equal(checks,2);
});
test('实际回路与隔离：删内循环、错接客户罐、管线穿罐和数量差异均失败',()=>{
 const g=buildReferenceGraph(validateReferenceDecision(e,answer(e)),e);assert(verifyReferenceGraph(g).passed);assert.equal(g.nodes.filter(n=>n.kind==='membrane').length,4);assert.equal(g.nodes.filter(n=>n.kind==='filter'&&n.id.startsWith('bag')).length,4);
 const x=structuredClone(g);x.connections=x.connections.filter(p=>p.to!=='loopPump');assert.throws(()=>verifyReferenceGraph(x));const y=structuredClone(g);y.nodes.find(n=>n.id==='retFeed').states.push('cip');assert.throws(()=>verifyReferenceGraph(y));const z=structuredClone(g);z.connections.find(p=>p.from==='retFeed'&&p.to==='feedTank').points=[[705,460],[76,460],[76,212]];assert.throws(()=>verifyReferenceGraph(z),/穿过/);const q=structuredClone(g);q.decision.budget.shells=5;assert.throws(()=>verifyReferenceGraph(q));
});
test('原CAD符号与可编辑属性回读，任何符号、管线或位号改变均拒交付',()=>{
 const g=buildReferenceGraph(validateReferenceDecision(e,answer(e)),e),cad=createReferenceDxf(g,e),r=verifyReferenceReadback(cad.bytes,cad.manifest);assert(r.editableBlocks>25);assert(r.attributes>150);assert(r.topology.passed);assert(!cad.bytes.includes(Buffer.from('PFD-N')));assert.equal(referenceSymbols.source,'4502ef5d5fcf6e4c90561b2951607461c0b03d3b96d0c6965e0bb56880d7070d');
 const m=structuredClone(cad.manifest);m.inserts[0].attrs.TAG='S0TK999';assert.throws(()=>verifyReferenceReadback(cad.bytes,m));const b=Buffer.from(cad.bytes.toString().replace(/\n40\n3\.741422159265027\n/,'\n40\n9\n'));assert.notDeepEqual(b,cad.bytes);assert.throws(()=>verifyReferenceReadback(b,cad.manifest));
});
test('逐支路核查介质、隔离阀、管口及实际回读方向',()=>{
 const g=buildReferenceGraph(validateReferenceDecision(e,answer(e)),e);
 const cad=createReferenceDxf(g,e);
 assert.equal(verifyReferenceReadback(cad.bytes,cad.manifest).matchedPaths,g.connections.length);
 for(const caption of ['生产浓液回进料罐','清洗透析液回CIP罐','清洗浓液回CIP罐']){
  assert.equal(cad.manifest.texts.filter(t=>t.text.includes(caption)).length,1);
 }
 for(const bag of g.nodes.filter(n=>n.symbol==='袋式过滤器')){
  assert.ok(cad.manifest.texts.some(t=>t.text===bag.tag&&t.x>255&&t.y>bag.y&&t.y<bag.y+15));
 }
 for(const mutate of [
  x=>x.connections.splice(x.connections.findIndex(c=>c.from==='shell0'&&c.to==='perHeader'),1),
  x=>x.connections.find(c=>c.to==='perCip').stream='material',
  x=>x.nodes.find(n=>n.id==='cipSelect').states.push('production'),
  x=>x.connections.find(c=>c.to==='bag0').points.at(-1)[0]++
 ]){
  const x=structuredClone(g);mutate(x);assert.throws(()=>verifyReferenceGraph(x));
 }
 const m=structuredClone(cad.manifest);m.graph.connections[0].points.reverse();
 assert.throws(()=>verifyReferenceReadback(cad.bytes,m),/回读管线/);
});
test.after(()=>fs.rmSync(data,{recursive:true,force:true}));

test('不完整的工具回执只重试一次，两次读取不能合并作为设计依据',async()=>{
 const tools=['read_project_tables','read_cad_design_reference','read_engineering_audit'];
 async function exercise(secondRead) {
  const ids=[], receipts=[];
  const run=planReferenceWithAI({id:'receipt-test',evidence:e,onReceipt:r=>receipts.push(r),askAI:async(id,prompt,schema,items,progress,effort,opt)=>{
   assert.equal(opt.evidenceScope,'drawing-plan');assert.equal(opt.timeoutMs,300000);
   ids.push(id);
   for(const name of ids.length===1?tools.slice(0,1):secondRead) await opt.tools.execute(name,{},id+'-'+name);
   return answer(e);
  }});
  if(secondRead.length===3) assert.ok((await run).nodes.length);
  else await assert.rejects(run,/实际读取回执/);
  assert.deepEqual(ids,['receipt-test','receipt-test-reread']);
  assert.deepEqual(receipts.filter(r=>r.operation==='ai_plan_retry_missing_reads').map(r=>r.missing),[tools.slice(1)]);
 }
 await exercise(tools);
 await exercise(tools.slice(1));
});
