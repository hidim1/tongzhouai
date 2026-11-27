import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';
const data=fs.mkdtempSync(os.tmpdir()+'/zhouzhi-operating-fixes-');process.env.TONGZHOU_DATA_DIR=data;process.env.TONGZHOU_NO_AUTO_CONNECT='1';
const {buildProjectEquipment,assertGraphEquipment}=await import('../server/membrane-project-equipment.mjs');
const {pipingCoverage,assertPipingCoverage}=await import('../shared/membrane-piping-coverage.mjs');
const {normalizeStepOne}=await import('../shared/membrane-step-one.mjs');
const {resolveCasePipes}=await import('../shared/membrane-case-workflow.mjs');
const {coilCaseDesign}=await import('../shared/membrane-case-design.mjs');
const {technicalProjectContext}=await import('../server/membrane-technical-context.mjs');
const {fillStepOneTemplate}=await import('../server/membrane-step-one-template.mjs');
const {readFlowSources}=await import('../server/membrane-flow-plan.mjs');
const {readScaleEvidence,readDrawingEvidence}=await import('../server/membrane-bom-evidence.mjs');
const {writeProjectPackage,readProjectPackage}=await import('../server/membrane-ledger-package.mjs');
const {referenceScopeIssues,referencePrerequisiteIssues,configurationSources,planReferenceWithAI}=await import('../server/membrane-flow-reference.mjs');
const {auditEngineering}=await import('../server/membrane-flow-engineering.mjs');
const {auditWithAI}=await import('../server/membrane-bom-audit.mjs');
const {default:JSZip}=await import('jszip');const {default:ExcelJS}=await import('exceljs');
const fresh=()=>JSON.parse(fs.readFileSync(new URL('./fixtures/auto-pipe-120m3.json',import.meta.url)));
const templates=Object.fromEntries(['proposal','scale'].map(k=>[k,fs.readFileSync(new URL('../server/templates/membrane-step-one/'+k+'.xlsx',import.meta.url))]));
const required=['1','2','3','4','5','6','7','8'];
const books=async d=>Object.fromEntries(await Promise.all(['proposal','scale'].map(async k=>[k,(await fillStepOneTemplate(templates[k],d,k,{originalSheetsOnly:true})).bytes])));
const evidence=async d=>{const b=await books(d);return readFlowSources(b.proposal,b.scale);};

test('fractional design pressure uses PN40 only as a traceable reference and keeps every wet section',()=>{
 const d=fresh(),n=d.processRoutes.nodes[0];n.values.F14='25.1';const original=structuredClone(d),ledger=buildProjectEquipment(d,n);
 assert.equal(ledger.profile,'industrial-coil-batch-one-loop');assert(ledger.piping.pipes.length>0);assert(ledger.piping.pipes.every(p=>p.pressure==='PN40'&&p.wall?.pressure==='PN40'));
 assert.deepEqual(ledger.entries.filter(e=>e.name==='管路').map(e=>e.moduleCode).sort(),required);
 assert(ledger.entries.filter(e=>e.name==='管路').every(e=>e.quantity===1));assert.equal(ledger.engineeringApproved,false);assert.deepEqual(d,original);
});
test('unknown material/wall never drops an existing process piping assembly or invents dimensions',()=>{
 const d=fresh(),n=d.processRoutes.nodes[0];for(const k of ['F23','F24','F25'])n.values[k]='双相钢';
 const ledger=buildProjectEquipment(d,n);assert.equal(ledger.piping.pipes.length,0);
 assert.deepEqual(ledger.entries.filter(e=>e.name==='管路').map(e=>e.moduleCode).sort(),required);
 for(const e of ledger.entries.filter(e=>e.name==='管路')){assert.equal(e.quantity,1);assert.equal(e.material,'');assert.deepEqual(e.partIds,[]);assert.match(e.selectionStatus,/待确认/);}
 assert.equal(pipingCoverage(ledger).passed,true);assert(!ledger.parts.some(p=>p.origin==='piping'));
});
test('an explicit insufficient PN remains explicit and is never silently raised',()=>{
 const d=fresh(),n=d.processRoutes.nodes[0];n.values.F14='25.1';const plan=resolveCasePipes({...d.values,...n.values},{...n.review.values,casePipeSeries:'DN',casePipePressure:'PN25'});
 assert.equal(plan.pipes.pipes.length,0);assert(plan.pending.length);assert.equal(plan.review.casePipePressure,'PN25');
});
test('undimensioned piping keeps a concrete scoped material without borrowing a conflicting zone or a CIP default',()=>{
 const d=fresh(),n=d.processRoutes.nodes[0];
 for(const key of ['F23','F24','F25'])n.values[key]='2205';
 const ledger=buildProjectEquipment(d,n),sets=ledger.entries.filter(e=>e.piping);
 assert.equal(ledger.piping.pipes.length,0);assert.equal(sets.length,8);
 for(const code of ['2','3','4','5','6','7','8']){const row=sets.find(e=>e.moduleCode===code);assert.equal(row.material,'2205');assert(row.materialSources.length);assert.deepEqual(row.drawingBasis.pipeIds,[]);}
 assert.equal(sets.find(e=>e.moduleCode==='1').material,'');
 n.values.F24='2507';const split=buildProjectEquipment(d,n).entries.filter(e=>e.piping);
 assert.equal(split.find(e=>e.moduleCode==='7').material,'');assert(split.find(e=>e.moduleCode==='7').materialIssues.some(s=>s.includes('不同')));
 assert.equal(split.find(e=>e.moduleCode==='2').material,'2205');assert.equal(split.find(e=>e.moduleCode==='6').material,'2507');
});
test('independent coverage catches missing or duplicate assemblies even when quantities and all remaining rows agree',()=>{
 const d=fresh(),ledger=buildProjectEquipment(d,d.processRoutes.nodes[0]);assertPipingCoverage(ledger);
 for(const code of required){const bad=structuredClone(ledger);bad.entries=bad.entries.filter(e=>!(e.name==='管路'&&e.moduleCode===code));assert.throws(()=>assertPipingCoverage(bad),e=>e.code==='PROJECT_BOM_INCOMPLETE');}
 const duplicate=structuredClone(ledger);duplicate.entries.push({...duplicate.entries.find(e=>e.name==='管路'),key:'extra'});assert.throws(()=>assertPipingCoverage(duplicate),/重复/);
});
test('real workbook with a valid package hash but a missing assembly is rejected before AI recount',async()=>{
 const d=fresh(),b=await books(d),zip=await JSZip.loadAsync(b.scale),ledger=await readProjectPackage(zip);
 ledger.entries=ledger.entries.filter(e=>!(e.name==='管路'&&e.moduleCode==='3'));
 const raw=await zip.file('customXml/zhouzhi-project-equipment.xml').async('string'),payload=JSON.parse(Buffer.from(raw.match(/<payload[^>]*>([^<]+)<\/payload>/)[1],'base64'));
 await writeProjectPackage(zip,ledger,payload.projection.refs);const corrupted=await zip.generateAsync({type:'nodebuffer'}),scale=await readScaleEvidence(corrupted);let calls=0;
 await assert.rejects(auditWithAI({id:'missing-assembly',scale,drawing:{views:[]},askAI:async()=>{calls++;}}),e=>e.code==='PROJECT_BOM_INCOMPLETE');assert.equal(calls,0);
});
test('fractional-pressure real files retain original worksheet lists, styles and wall-reference XML',async()=>{
 const d=fresh();d.processRoutes.nodes[0].values.F14='25.1';const b=await books(d);
 for(const kind of ['proposal','scale']){const w=new ExcelJS.Workbook();await w.xlsx.load(b[kind]);assert.equal(w.worksheets.length,kind==='proposal'?2:5);const z=await JSZip.loadAsync(b[kind]),a=await JSZip.loadAsync(templates[kind]);
  if(kind==='scale')assert.deepEqual(await a.file('xl/worksheets/sheet5.xml').async('nodebuffer'),await z.file('xl/worksheets/sheet5.xml').async('nodebuffer'));
  const ledger=await readProjectPackage(z);assertPipingCoverage(ledger);assert.equal(ledger.entries.filter(e=>e.name==='管路').length,8);
 }
});
function noLoopDraft(){const d=fresh(),n=d.processRoutes.nodes[0],r=n.review.values;r.sel_operationProfile='批次停机清洗无内循环';r.groupsA='0';r.groupsB='0';r.loopGroups='0';r.shellsA='0';r.shellsB='0';r.pump3Flow='';r.loopFlowA='';n.review.caseLinks=[];n.values.processRequirement='合成软件测试：工业物料卷式膜，批次式、停机CIP、无内循环。1台进料泵兼清洗，1台增压泵，设置1个CIP清洗罐。';return normalizeStepOne(d);}
test('no-loop mode does not require an imaginary circulation arrangement/head/flow',async()=>{
 const d=noLoopDraft(),n=d.processRoutes.nodes[0],math=coilCaseDesign(n.values,n.review.values);
 for(const id of ['case-arrangement','case-groups','case-loop-head']){const c=math.checks.find(c=>c.id===id);assert.equal(c.status,'not-applicable');assert.equal(c.blocking,false);}
 const e=await evidence(d);e.engineeringAudit=auditEngineering(e,{});assert(!e.engineeringAudit.checks.some(c=>c.id==='selection-case-arrangement'&&c.status==='fail'));
 const scope=referenceScopeIssues(e);assert(scope.some(i=>i.category==='capability'&&i.key==='sel_operationProfile'));assert.deepEqual(referencePrerequisiteIssues(e),[]);let calls=0;
 await assert.rejects(planReferenceWithAI({id:'no-loop',evidence:e,askAI:async()=>{calls++;}}),e=>e.code==='FLOW_SCOPE_UNSUPPORTED');assert.equal(calls,0);
});
test('two explicit circulation groups are preserved and classified as a capability boundary before AI',async()=>{
 const d=fresh(),n=d.processRoutes.nodes[0],r=n.review.values;n.review.caseLinks=[];Object.assign(r,{groupsA:'2',groupsB:'0',shellsA:'2',shellsB:'0',shells:'4',loopGroups:'2'});
 n.values.processRequirement='合成软件测试：工业物料卷式膜，批次停机CIP，2组内循环各2只膜壳，1台进料泵兼清洗，1台增压泵，1个CIP清洗罐。';
 const e=await evidence(d),before=JSON.stringify(e.facts);assert(referenceScopeIssues(e).some(i=>i.key==='groupsA'&&i.category==='capability'));assert.deepEqual(referencePrerequisiteIssues(e),[]);let calls=0;
 e.engineeringAudit={hasFailures:false};await assert.rejects(planReferenceWithAI({id:'groups',evidence:e,askAI:async()=>{calls++;}}),e=>e.code==='FLOW_SCOPE_UNSUPPORTED');assert.equal(calls,0);assert.equal(JSON.stringify(e.facts),before);
});
test('independent CIP is stopped explicitly before AI and its source list includes its own pump count',async()=>{
 const d=fresh(),n=d.processRoutes.nodes[0];n.values.C24='需要';n.review.values.pump5Count='1';n.values.processRequirement='合成软件测试：工业物料卷式膜，批次、停机CIP、一组内循环，独立CIP泵，1个CIP清洗罐。';
 const e=await evidence(d);e.engineeringAudit={hasFailures:false};assert(referenceScopeIssues(e).some(i=>i.key==='C24'&&i.category==='capability'));assert(configurationSources(e).some(s=>s.key==='pump5Count'));let calls=0;
 await assert.rejects(planReferenceWithAI({id:'independent',evidence:e,askAI:async()=>{calls++;}}),e=>e.code==='FLOW_SCOPE_UNSUPPORTED');assert.equal(calls,0);
});
test('AI drawing rule identifiers are limited to the actual loaded rule package',async()=>{
 const e=await evidence(fresh());e.engineeringAudit={hasFailures:false};let captured;
 await assert.rejects(planReferenceWithAI({id:'enum',evidence:e,askAI:async(_id,_prompt,schema)=>{captured=schema;throw Error('enum-inspection-complete');}}),/enum-inspection/);
 const ids=captured.properties.ruleIds.items.enum;assert(ids.includes('SCOPE'));assert(ids.includes('CIPFILTER'));assert(!ids.includes('MEMBRANE_CONFIGURATION'));assert.equal(captured.properties.ruleIds.uniqueItems,true);
});
test('technical writing receives known source units and independent formula results without changing adopted quantities',()=>{
 const d=fresh(),node=d.processRoutes.nodes[0],ledger=buildProjectEquipment(d,node),context=technicalProjectContext({stepOne:{revision:7,draft:d}},{bomAudit:{projectEquipment:ledger},rows:[{name:'框架',quantity:2}]});
 assert.equal(context.inputs.find(i=>i.key==='C10').unit,'m³/批');assert.equal(context.inputs.find(i=>i.key==='F14').unit,'bar');assert.equal(context.sourceRevision,7);
 assert(context.computed.some(i=>i.label.startsWith('回收率链')&&i.unit==='m³/批'));assert(context.computed.some(i=>i.label.startsWith('浓缩倍率链')));assert.equal(context.engineeringApproved,false);
 assert.equal(technicalProjectContext({},{}),null);
});
test.after(()=>fs.rmSync(data,{recursive:true,force:true}));
