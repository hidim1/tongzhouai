import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import JSZip from 'jszip';import ExcelJS from 'exceljs';
process.env.TONGZHOU_DATA_DIR=fs.mkdtempSync(os.tmpdir()+'/zhouzhi-source-backfill-');process.env.TONGZHOU_NO_AUTO_CONNECT='1';
const {plainProposal,plainDrawing}=await import('./helpers/membrane-plain-source.mjs');
const {proposalFacts,drawingFacts,validateSourceAssignments,matchSourcesWithAI}=await import('../server/membrane-source-backfill-evidence.mjs');
const {backfillDraft,sourceComponentSpec}=await import('../server/membrane-source-backfill-ledger.mjs');
const {readDrawingEvidence,readScaleEvidence}=await import('../server/membrane-bom-evidence.mjs');
const {buildProjectEquipment}=await import('../server/membrane-project-equipment.mjs');
const {fillStepOneTemplate}=await import('../server/membrane-step-one-template.mjs');
const {verifySourceDrawingMapping}=await import('../server/membrane-source-backfill-count.mjs');
const {sourceHash}=await import('../server/membrane-source-backfill-store.mjs');
const fakeAI=async(id,prompt,schema,images,progress,effort,{tools})=>{let data;for(const name of ['read_proposal_and_fields','read_process_drawing','read_case_and_guideline']){const r=await tools.execute(name,{},name);if(name==='read_proposal_and_fields')data=JSON.parse(r.contentItems[0].text);}return{assignments:[...new Map(data.facts.map(f=>[f.targetId,{targetId:f.targetId,factId:f.id}])).values()],issues:[]};};
async function plan(options={}){const p=await plainProposal(options.pressure||'63'),source=await proposalFacts(p.bytes,'卷式纳滤',{singleModule:true}),bytes=plainDrawing(options),e=readDrawingEvidence(bytes),view=e.views[0],facts=[...source.facts,...drawingFacts(view,source.targets)],matched=await matchSourcesWithAI({id:'unit-source',targets:source.targets,facts,view,askAI:fakeAI}),node=p.draft.processRoutes.nodes[0];const input={values:{F5:'1',B4:p.draft.values.B4},processRoutes:{nodes:[{id:node.id,type:'卷式纳滤',values:{},review:{values:{}},notes:{}}]}},updated=backfillDraft(input,node.id,matched,view),result={id:'source-backfill-00000000-0000-0000-0000-000000000001',nodeId:node.id,moduleType:node.type,sources:{dxfSha256:sourceHash(bytes),proposalSha256:sourceHash(p.bytes)},view,...updated},n=updated.draft.processRoutes.nodes[0];return{...p,proposalBytes:p.bytes,source,bytes,e,view,facts,matched,updated,result,node:n,ledger:buildProjectEquipment(updated.draft,n,null,result)};}
test('ordinary two-sheet proposal and raw DXF need no Zhouzhi custom metadata; source facts restore high-pressure fields',async()=>{const p=await plan();assert(!(await JSZip.loadAsync(p.proposalBytes)).file('customXml/zhouzhi-project-equipment.xml'));});
test('raw native attributes and independent quantities build actual modular BOM and same-PN wall reference',async()=>{const p=await plan();assert.equal(p.node.values.F14,'63');assert.equal(p.node.values.C12,'75');assert.equal(p.node.review.values.cores,'6');assert.equal(p.node.review.values.shells,'2');assert.equal(p.node.review.values.pump1Head,undefined);assert.equal(p.ledger.profile,'source-reconstructed-pressure-membrane');assert(!p.ledger.entries.some(e=>e.tags?.some(t=>t.startsWith('S0'))));assert.equal(p.ledger.entries.find(e=>e.name==='膜元件').quantity,12);const valve=p.ledger.entries.find(e=>e.tags?.includes('S1VC7101'));assert.match(valve.model,/DN100/);assert.match(valve.model,/PN63/);assert.match(valve.model,/壁厚/);assert.equal(valve.material,'316L');assert.equal(p.ledger.entries.find(e=>e.name==='框架').quantity,1);assert.equal(p.ledger.engineeringApproved,false);});
test('conflicting real values are never selected by AI; unreferenced facts are rejected',async()=>{const p=await plan({conflict:true});assert(p.matched.pending.some(i=>i.key==='node:F14'));assert.equal(p.node.values.F14,undefined);const rejected=validateSourceAssignments({assignments:[{targetId:'node:F14',factId:'invented'}],issues:[]},p.source.targets,p.facts);assert.equal(rejected.rejected.length,1);assert(!rejected.proposed.some(f=>f.targetId==='node:F14'));assert(rejected.pending.some(f=>f.key==='node:F14'));});
test('missing core/condition evidence stays pending instead of defaulting to six, and duplicate tags do not become confirmed counts',async()=>{const p=await plan({duplicate:true});const valve=p.ledger.entries.find(e=>e.tags?.includes('S1VP8101'));assert.equal(valve.quantity,null);assert.equal(valve.configuration,'missing-data');const no=await plan({missingCores:true});assert.equal(no.node.review.values.cores,'6');assert.match(JSON.stringify(no.updated.applied.find(a=>a.targetId==='review:cores')),/准则/);});
test('real original scale keeps five sheets, formulas and exact wall-reference XML; old example materials/parts are not copied',async()=>{const p=await plan(),template=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url)),out=await fillStepOneTemplate(template,p.updated.draft,'scale',{originalSheetsOnly:true,sourceBackfill:p.result}),w=new ExcelJS.Workbook();await w.xlsx.load(out.bytes);assert.deepEqual(w.worksheets.map(s=>s.name),['规模计算表','成本核算表','电气功率表','运行成本分析','标准壁厚表']);const a=await JSZip.loadAsync(template),b=await JSZip.loadAsync(out.bytes);assert.deepEqual(await a.file('xl/worksheets/sheet5.xml').async('nodebuffer'),await b.file('xl/worksheets/sheet5.xml').async('nodebuffer'));const scale=await readScaleEvidence(out.bytes),answer={rows:scale.rows.map(r=>({rowId:r.id,sourceIds:[],certainty:'missing',reason:'candidate'})),issues:[]},checked=verifySourceDrawingMapping(scale,p.view,answer);assert(checked.rows.every(r=>r.status==='identified'));const missing=structuredClone(scale);missing.projectEquipment.entries=missing.projectEquipment.entries.filter(e=>!e.tags?.includes('S1PI5001'));missing.rows=missing.rows.filter(r=>r.tags?.includes('S1PI5001')!==true);assert.throws(()=>verifySourceDrawingMapping(missing,p.view,answer),/未进入物料/);});
test('AI must call all three real tools before field assignments can be accepted',async()=>{const p=await plan();await assert.rejects(matchSourcesWithAI({id:'no-tools',targets:p.source.targets,facts:p.facts,view:p.view,askAI:async()=>({assignments:[],issues:[]})}),/实际读取/);});

test('omitted selection conditions keep core choice and resulting core quantity pending',async()=>{const p=await plan({missingCores:true,missingCondition:true});assert.equal(p.node.review.values.cores,undefined);assert.equal(p.ledger.entries.find(e=>e.name==='膜元件').quantity,null);});
test('ST is mixer, not frame; conductivity tag is instrument and absent range stays pending',async()=>{const p=await plan({extraEquipment:true});assert.equal(p.ledger.entries.find(e=>e.tags?.includes('S1ST1001')).name,'搅拌器');assert.equal(p.ledger.entries.filter(e=>e.name==='框架').length,1);const c=p.ledger.entries.find(e=>e.tags?.includes('S1CIT8101'));assert.equal(c.name,'电导率传感器');assert.match(c.model,/量程/);assert.equal(c.quantity,1);});
test('duplicate AI references do not prevent exact source values; omitted unique fields use source facts only',async()=>{const p=await plan(),fact=p.facts.find(f=>f.targetId==='node:F14');const matched=validateSourceAssignments({assignments:[{targetId:fact.targetId,factId:fact.id},{targetId:fact.targetId,factId:fact.id}],issues:[]},p.source.targets,p.facts);assert.equal(matched.proposed.filter(p=>p.targetId===fact.targetId).length,1);assert(matched.proposed.some(p=>p.targetId==='node:C12'&&p.value==='75'));});

test('same connected DN/PN normalize prefixes; inch series are preserved rather than rewritten as DN',()=>{const pipe={id:'pipe',tags:[],technicalAttributes:[{key:'DN',value:'DN100'},{key:'PN',value:'PN63'},{key:'MATERIAL',value:'316L'},{key:'TO_TAG',value:'S1VP6001'}]},c={id:'valve',tags:['S1VP6001'],technicalAttributes:[{key:'DN',value:'100'},{key:'PN',value:'63'}]},view={bounds:[0,0,100,100],components:[c,pipe]};let s=sourceComponentSpec(c,view,{});assert.match(s.model,/DN100/);assert(!s.specIssues.some(x=>x.includes('不一致')));c.technicalAttributes=[{key:'DN',value:'2"'},{key:'PN',value:'16'}];view.components=[c];s=sourceComponentSpec(c,view,{});assert.match(s.model,/2"/);assert(!s.model.includes('DN2'));});

test('AI field/fact mismatches cannot write a value or block other source-proven fields',async()=>{const p=await plan(),f=p.facts.find(f=>f.targetId==='node:C12'),matched=validateSourceAssignments({assignments:[{targetId:'node:F14',factId:f.id}],issues:[]},p.source.targets,p.facts);assert.equal(matched.rejected.length,1);assert.equal(matched.proposed.find(f=>f.targetId==='node:F14').value,'63');assert.equal(matched.proposed.find(f=>f.targetId==='node:C12').value,'75');assert(!matched.proposed.some(f=>f.targetId==='node:F14'&&f.value==='75'));});

test('one format repair uses already-read evidence, never bypasses tools or retries authentication failures',async()=>{const p=await plan();let calls=0;const repaired=await matchSourcesWithAI({id:'format-only',targets:p.source.targets,facts:p.facts,view:p.view,askAI:async(id,prompt,schema,images,progress,effort,options)=>{calls++;if(calls===1){for(const name of ['read_proposal_and_fields','read_process_drawing','read_case_and_guideline'])await options.tools.execute(name,{},name);options.onResultText('{"assignments":[],"issues":[],"extra":"bad format"}');throw Object.assign(Error('bad format'),{code:'AI_RESULT_FORMAT'});}assert(!options.tools);return{assignments:[],issues:[]};}});assert.equal(calls,2);assert.equal(repaired.proposed.find(f=>f.targetId==='node:F14').value,'63');let errors=0;await assert.rejects(matchSourcesWithAI({id:'auth-no-repair',targets:p.source.targets,facts:p.facts,view:p.view,askAI:async()=>{errors++;throw Object.assign(Error('auth'),{code:'AI_AUTH_REQUIRED'});}}),/auth/);assert.equal(errors,1);});

test('ordinary B8 supplies one module and preserves its cell provenance, never assigned across modules',async()=>{
 const p=await plan({pressure:'90'}),one=p.source.facts.find(f=>f.origin==='ordinary-module-description');
 assert.ok(one.sourceRef.includes('B8'));
 assert.equal(p.node.values.processRequirement,one.value);
 assert.equal(p.node.review.values.loopGroups,'1');
 assert.equal(p.node.review.values.shellsA,'2');
 assert.equal(p.node.review.values.groupsB,'0');
 assert.equal(p.node.review.values.pump1Head,undefined);
 const multiple=await proposalFacts(p.proposalBytes,'卷式纳滤',{singleModule:false});
 assert.ok(!multiple.facts.some(f=>f.origin==='ordinary-module-description'));
});

test('uploaded process drawing projects keep membrane hydraulic specifications, separate a drawing mismatch from a manufacturer selection',async()=>{
 const p=await plan({pressure:'120'}),d=structuredClone(p.updated.draft),n=d.processRoutes.nodes[0];
 n.values.F10='TEST-8040C-Y4';
 n.review.values.loopFlowA='20';
 const source=()=>buildProjectEquipment(d,n,null,p.result).entries;
 let entry=source().find(e=>e.name==='膜元件');
 assert.equal(entry.quantity,12);
 assert.match(entry.model,/8040.*37 m²\/支.*流道工况有冲突.*厂家型号待确认/);
 assert.doesNotMatch(entry.model,/水力候选|TEST-8040C-Y4/);
 n.review.values.pump3Flow='40';
 entry=source().find(e=>e.name==='膜元件');
 assert.match(entry.model,/水力候选.*Y4（65 mil）/);
 assert.match(entry.model,/厂家型号待确认/);
 assert.equal(entry.quantity,12);
});

test('only supplier feed protection takes the documented filter bag requirement, retaining a contrary drawing specification',()=>{
 const view={bounds:[0,0,100,100],components:[]};
 const part=(tag,spec='')=>({id:'filter',tags:[tag],technicalAttributes:spec?[{key:'SPEC',value:spec}]:[]});
 const inspect=(tag,model,spec)=>sourceComponentSpec(part(tag,spec),view,{F10:model});
 const expected=inspect('S1FB4001','TEST-8040C-Y4','DN50 / PN25');
 assert.match(expected.model,/滤袋精度100μm（准则要求）/);
 assert.ok(expected.specSources.some(s=>s.membraneModel==='TEST-8040C-Y4'&&s.sourceSha256?.length===64));
 const mismatch=inspect('S1FB4001','TEST-8040C-Y4','芯式 25μm');
 assert.match(mismatch.model,/芯式 25μm/);
 assert.ok(mismatch.specIssues.some(s=>s.includes('精度不符合')));
 assert.ok(mismatch.specIssues.some(s=>s.includes('型式')));
 for(const [tag,model] of [['S1FB1001','TEST-8040C-Y4'],['S0FB4001','TEST-8040C-Y4'],['S1FB4001','TEST-8040C-Y4-V3']]){
  assert.doesNotMatch(inspect(tag,model).model,/滤袋精度/);
 }
});

test('uploaded pump tags keep their own declared motor power in the compact cost specification',async()=>{
 const p=await plan(),view=structuredClone(p.view),feed=view.components.find(c=>c.tags.includes('S1PK3001'));
 const sources=[{key:'MOTOR_RATED_POWER_KW',value:'18.5'},{key:'POWER',value:'18.50 kW'}];
 feed.technicalAttributes.push(...sources);
 const ledger=buildProjectEquipment(p.updated.draft,p.node,null,{...p.result,view});
 const pump=ledger.entries.find(e=>e.tags?.includes('S1PK3001'));
 assert.equal(pump.costSpec,'18.5 kW');assert.equal(pump.power,18.5);assert.equal(pump.quantity,1);
 assert.equal(ledger.entries.find(e=>e.tags?.includes('S1PK5001')).costSpec,'功率待确认');
 const second=structuredClone(feed);second.id+='-second';second.tags=['S1PK3002'];
 second.technicalAttributes=second.technicalAttributes.filter(x=>!sources.some(s=>s.key===x.key));
 second.technicalAttributes.push({key:'电机额定功率',value:'22 kW'});view.components.push(second);
 const split=buildProjectEquipment(p.updated.draft,p.node,null,{...p.result,view}).entries.filter(e=>e.name==='输料泵');
 assert.deepEqual(split.map(e=>[e.costSpec,e.quantity]).sort(),[['18.5 kW',1],['22.0 kW',1]]);
});

test('motor rating refuses inconsistent attributes, unsupported units, or hydraulic-only evidence',()=>{
 const inspect=(attrs,reviewed)=>sourceComponentSpec({id:'pump',tags:['S1PK3001'],technicalAttributes:attrs.map(([key,value])=>({key,value}))},{components:[],bounds:[0,0,100,100]},{},reviewed);
 for(const attrs of [[['HEAD','40'],['FLOW','60'],['轴功率','18.5']],[['P2','18.5']],[['POWER','18500 W']],[['电机铭牌功率','0 kW']],[['POWER','22 kW'],['电机额定功率','18.5 kW']]]){
  assert.equal(inspect(attrs).power,null);assert.equal(inspect(attrs).costSpec,'功率待确认');
 }
 assert.equal(inspect([['电机铭牌功率','18.5 kW']],'22').power,null);
 assert.equal(inspect([],'22').costSpec,'22.0 kW');
});

test('rule upgrades retain the active adopted cost file only for unchanged inputs, correct node, matching revision and verified source files',async()=>{
 const {retainedSourceAcceptance}=await import('../server/membrane-source-backfill-store.mjs');
 const dir=fs.mkdtempSync(os.tmpdir()+'/accepted-source-'),bytes=Buffer.from('old approved file');
 try{
  const root={kind:'scale',id:'root',nodeId:'a',path:dir+'/root',sha256:sourceHash(bytes),sourceRevision:4,fingerprint:'fp'};
  const final={...root,id:'confirmed',path:dir+'/final',costWriteback:{listHash:'accept',rootScaleSha256:root.sha256}};
  fs.writeFileSync(root.path,bytes);fs.writeFileSync(final.path,bytes);
  const project={stepOne:{revision:4},stepOneFiles:{activeScaleDocumentId:final.id,exports:[root,final]}};
  const state={nodeId:'a',rulesRevision:'v2',currentInputsChanged:false};
  assert.equal(retainedSourceAcceptance(project,state,'v3').accepted.id,final.id);
  for(const changed of [{currentInputsChanged:true},{nodeId:'b'},{rulesRevision:'v3'}])
   assert.equal(retainedSourceAcceptance(project,{...state,...changed},'v3'),null);
  project.stepOne.revision++;assert.equal(retainedSourceAcceptance(project,state,'v3'),null);project.stepOne.revision--;
  project.stepOneFiles.activeScaleDocumentId=root.id;assert.equal(retainedSourceAcceptance(project,state,'v3'),null);
  project.stepOneFiles.activeScaleDocumentId=final.id;fs.writeFileSync(root.path,'tampered');
  assert.equal(retainedSourceAcceptance(project,state,'v3'),null);
 }finally{fs.rmSync(dir,{force:true,recursive:true});}
});


test('回读图纸时按设备设计压力和物料类别区分PI、PT、PIT，保留原图安装与量程',()=>{
 const spec=(type,pn,values,details={})=>{
  const c={id:'test-point',tags:['S1'+type+'5001'],technicalAttributes:Object.entries({PN:pn,...details}).map(([key,value])=>({key,value}))};
  return sourceComponentSpec(c,{bounds:[0,0,10,10],components:[c]},values);
 };
 for(const F14 of [undefined,'39.9'])assert.doesNotMatch(spec('PI','63',{F14}).model,/径向/);
 const gauge=spec('PI','25',{F14:'40',selectionMedium:'发酵液'},{RANGE:'0-1 MPa'});
 assert.match(gauge.model,/优先径向/);assert.doesNotMatch(gauge.model,/膜片/);assert.equal(gauge.costSpec,'0-1MPa，图示耐压PN25');
 assert.match(spec('PI','16',{F14:'40'},{SPEC:'轴向'}).model,/图示轴向.*复核/);
 for(const type of ['PT','PIT']){
  const sensor=spec(type,'63',{F14:'40',selectionMedium:'发酵液'});
  assert.match(sensor.model,/优先平齐膜片螺纹接口/);assert.doesNotMatch(sensor.model,/径向/);assert.equal(sensor.costSpec,'量程待确认，图示耐压PN63');
  assert.doesNotMatch(spec(type,'63',{F14:'40',selectionMedium:'其他'}).model,/平齐膜片/);
 }
});

test('只采纳图中明确标注的物料类别，保留测点选型依据',async()=>{
 const bytes=plainDrawing();
 const raw=bytes.toString().replace('进料质量一般或污染重=否','物料类别=发酵液');
 const view=readDrawingEvidence(Buffer.from(raw)).views[0];
 const source=await proposalFacts((await plainProposal()).bytes,'卷式纳滤',{singleModule:true});
 const field=drawingFacts(view,source.targets).find(f=>f.targetId==='review:selectionMedium');
 assert.equal(field.value,'发酵液');assert.equal(field.origin,'explicit-labelled-annotation');
 assert(!drawingFacts(readDrawingEvidence(bytes).views[0],source.targets).some(f=>f.targetId==='review:selectionMedium'));
});

test('原图按同一比例阀的选型工况和厂家指标核对降噪，边界独立于系统及PN',()=>{
 const component=(attrs)=>({id:'VC-A',tags:['S1VC7101'],technicalAttributes:attrs.map(([key,value])=>({key,value}))});
 const read=attrs=>{const c=component([['PN','100'],['MODEL','单级比例调节阀'],...attrs]);return sourceComponentSpec(c,{bounds:[0,0,10,10],components:[c]},{F14:'90'});};
 const pending=read([]);assert.match(pending.model,/选型压力/);assert.doesNotMatch(pending.model,/要求两级/);
 const boundary=read([['比例调节阀选型压力','4 MPa'],['厂家噪声指标','80 dB']]);assert.doesNotMatch(boundary.costSpec,/降噪选型待核/);
 const high=read([['比例调节阀选型压力','4.1 MPa'],['VALVE_SIZING_PRESSURE_BAR','41'],['厂家噪声指标','80 dB']]);assert.match(high.model,/单级与降噪级数要求冲突/);assert.match(high.model,/未达到小于80dB/);assert.match(high.costSpec,/降噪选型待核/);
 for(const value of ['待确认','63','压差63bar','≤63bar'])assert.doesNotMatch(read([['比例调节阀选型压力',value]]).model,/要求两级/);
 const ambiguous=read([['VALVE_SIZING_PRESSURE_BAR','63'],['比例调节阀选型压力','2.5 MPa']]);assert.match(ambiguous.model,/缺本阀唯一明确/);
 const noNoise=read([['VALVE_SIZING_PRESSURE_BAR','50'],['厂家噪声指标','小于80dB']]);assert.match(noNoise.model,/厂家噪声指标待确认/);
});
