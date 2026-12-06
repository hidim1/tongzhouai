import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {productData,productCheck,syncProductArea,electricDesign} from '../shared/membrane-research.mjs';
import {evaluateCoilSelection} from '../shared/membrane-selection-engine.mjs';
import {compareStandard,loopAllowance} from '../shared/membrane-standard-design.mjs';
import {normalizeStepOne} from '../shared/membrane-step-one.mjs';
import {caseLinkedKeys} from '../shared/membrane-case-workflow.mjs';
import {outerPipeBudget} from '../server/membrane-research-tools.mjs';
import {buildProjectEquipment,assertGraphEquipment} from '../server/membrane-project-equipment.mjs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {analyzeStepOneFile,previewImport,applyImport} from '../server/membrane-step-one-files.mjs';
import {readFlowSources} from '../server/membrane-flow-plan.mjs';
import {readScaleEvidence,readDrawingEvidence} from '../server/membrane-bom-evidence.mjs';
import {validateReferenceDecision,buildReferenceGraph,verifyReferenceGraph} from '../server/membrane-flow-reference.mjs';
import {createReferenceDxf,verifyReferenceReadback} from '../server/membrane-flow-reference-cad.mjs';
const file=p=>fs.readFileSync(new URL(p,import.meta.url));
function project(shells){
 const d=JSON.parse(file('./fixtures/membrane-project-equipment.json')),n=d.processRoutes.nodes[0];
 Object.assign(n.values,{C10:String(({5:110,8:175,12:270,18:400})[shells]),C11:'10',C12:'90',concentrationFactor:'10',C15:'0',F7:'15',F10:'8040-V1',F11:shells===18?'32.5':'34',F14:'40'});
 n.review={values:{designBasis:'浓缩倍率',pump5Count:'0'},standardName:'SW8040-8N40N1-V1H4('+shells+')',caseLinks:caseLinkedKeys.filter(k=>k!=='pump5Count')};
 return d;
}
test('产品表缺项、工况越限和手填优先',()=>{
 assert.equal(productData('CT98A-3838-V2').area,null);
 assert.equal(productData('CT98SS-3838-V3').area,5.6);
 assert.equal(productData('8040'),null);
 const n={type:'卷式纳滤',values:{F10:'CT98A-8040-FT-V1',F13:'10–50',F14:'40'}};
 syncProductArea(n);assert.equal(n.values.F11,'34');assert.ok(productCheck(n.values).conflicts.length);
 n.values.F10='8040';syncProductArea(n);assert.equal(n.values.F11,undefined);
 n.values.F11='30';n.values.F10='CT98SS-8040-V3';syncProductArea(n);assert.equal(n.values.F11,'30');
});
test('电驱动膜及管件核算不外推、不以零补缺价',()=>{
 assert.equal(electricDesign('ed',{pub_pairs:'120'}).voltage,140);
 assert.equal(electricDesign('bmed',{pub_pairs:'320'}).voltage,660);
 assert.equal(electricDesign('bmed',{pub_pairs:'321'}).flows,null);
 assert.equal(electricDesign('bmed',{}),null);
 const a=loopAllowance({material:'316L',pressure:'PN16',size:'DN80',valves:2,shells:5});
 assert.deepEqual([a.flanges,a.clamps],[10,20]);
 assert.equal(outerPipeBudget([10,null,2,3],10,1).total,null);
});
test('已知供液不足立即提示，三倍工况缺两倍点仍待核对',()=>{
 for(const size of [5,8,12]){
  const d=normalizeStepOne(project(size)),node=d.processRoutes.nodes[0];
  const check=r=>evaluateCoilSelection({...d.values,...node.values},{...node.review.values,...r}).checks.find(c=>c.id==='feed-duty');
  assert.equal(check({}).status,'conflict');
  assert.equal(check({feedAverageFactor:'3'}).status,'pending');
  assert.equal(check({feedAverageFactor:'3',twofoldFlux:'40'}).status,'conflict');
 }
});
test('冲突字段不取历史值，撤销失配方案',()=>{
 const d=normalizeStepOne(project(12)),n=d.processRoutes.nodes[0];
 assert.equal(n.review.values.pump3Flow,'150');assert.ok(!n.review.values.pump3Head);assert.ok(!n.review.values.pump1Power);
 const h=project(18).processRoutes.nodes[0],m=compareStandard({...project(18).values,...h.values},h.review.values);
 const warm=project(5);warm.processRoutes.nodes[0].values.F13='20–65';
 assert.ok(!normalizeStepOne(warm).processRoutes.nodes[0].review.standardName);
 assert.equal(m.required,19);assert.equal(m.eligible,false);
 n.values.C10='128';const changed=normalizeStepOne(d).processRoutes.nodes[0];
 assert.ok(!changed.review.standardName);assert.ok(!changed.review.values.pump0Power);
});
for(const shells of [5,8,12])test('标准方案双增压、原模板生成和图纸回读 '+shells,async()=>{
 const d=normalizeStepOne(project(shells)),n=d.processRoutes.nodes[0],master=buildProjectEquipment(d,n);
 assert.equal(master.profile,'industrial-coil-batch-one-loop',master.scopeIssue||JSON.stringify(n.review.values));
 const outputs={};
 for(const k of ['proposal','scale'])outputs[k]=(await fillStepOneTemplate(file('../server/templates/membrane-step-one/'+k+'.xlsx'),d,k,{originalSheetsOnly:true})).bytes;
 const analysis=await analyzeStepOneFile(outputs.scale,'scale'),config={newType:'卷式纳滤'},preview=previewImport(analysis,{},config);
 const restored=applyImport(analysis,{},config,preview.rows.filter(r=>r.valid).map(r=>r.id),true).processRoutes.nodes[0];
 assert.equal(restored.review.standardName,n.review.standardName);
 assert.equal(restored.review.values.pump2Flow,n.review.values.pump2Flow);
 const e=await readFlowSources(outputs.proposal,outputs.scale),a={application:'industrial-material',mode:'batch-one-loop',cipPump:'shared-feed',tankRole:'cip',sourceIds:e.facts.filter(f=>f.document==='scale'&&f.usable).map(f=>f.id),ruleIds:['SCOPE','MODES','GUARD','CIPFILTER','BACKFLOW','TAGS','VERSIONS'],questions:[]};
 const graph=assertGraphEquipment(buildReferenceGraph(validateReferenceDecision(e,a),e),master);
 verifyReferenceGraph(graph);
 const cad=createReferenceDxf(graph,e);assert(verifyReferenceReadback(cad.bytes,cad.manifest).passed);
 const labels=cad.manifest.texts.map(t=>t.text);
 assert.equal(cad.manifest.pages.length,1);
 assert.ok(labels.includes(shells+' 壳 × 4 芯 / 壳    共 '+(shells*4)+' 支'));
 assert.ok(labels.includes('初步设计 · 未审签'));
 assert.ok(!labels.some(t=>/指纹|规则包|联锁因果矩阵|候选|见依据页|舟知/.test(t)));
 for(const n of graph.nodes.filter(n=>n.symbol))assert.ok(labels.includes(n.tag),n.id);
 assert.equal(cad.manifest.inserts.filter(i=>i.attrs.PART_ID?.match(/^shell\d+$/)).length,shells);
 const scale=await readScaleEvidence(outputs.scale),drawing=readDrawingEvidence(cad.bytes);
 for(const [row,id] of [[19,'booster'],[20,'booster2'],[21,'booster-vfd'],[22,'booster2-vfd']]){
  assert.equal(scale.rows.find(r=>r.id==='cost-'+row)?.partIds.includes(id),true,id);
  assert.ok(drawing.views.some(v=>v.components.some(c=>c.equipmentId===id&&c.ledgerId===master.id)),id);
 }
});

test('研发模板 F40、F41 分别核验严格温度上限，范围、偏差与开闭区间不得混淆',()=>{
 for(const count of [5,8,12]){
  const d=project(count),n=d.processRoutes.nodes[0];
  const check=changes=>compareStandard({...d.values,...n.values,...changes},n.review.values);
  for(const F13 of ['20–30','20℃～44℃','低于45℃','小于 45 摄氏度','＜45','20<T<45','20≤温度＜45℃','≤44.9','40±4','0','-5至25']){
   assert.equal(check({F13}).eligible,true,F13);
  }
  for(const F13 of ['45','20–45','<=45','≤45','20<T≤45','40±5','40±6','不超过45℃','不高于45','45.1']){
   assert.equal(check({F13}).eligible,false,F13);assert.match(check({F13}).temperatureIssue,/低于 45/);
  }
  for(const F13 of ['','待定','常温','不低于45','45以下','>20','44至20','45<T<45','20℃或50℃','4 5']){
   assert.equal(check({F13}).eligible,false,F13);assert.match(check({F13}).temperatureIssue,/待确认/);
  }
  assert.equal(check({F12:'45',F13:'低于45'}).eligible,false);
  assert.equal(check({F12:'',F13:'20–30'}).eligible,false);
 }
});
test('原方案温度失配后撤销自动选泵，人工输入保留，18壳容量冲突仍拦截',()=>{
 const d=normalizeStepOne(project(5)),n=d.processRoutes.nodes[0];
 assert.equal(n.review.values.pump3Flow,'60');
 n.review.values.pump1Head='137';n.review.caseLinks=n.review.caseLinks.filter(k=>k!=='pump1Head');
 n.values.F13='20<T≤45';
 const changed=normalizeStepOne(d).processRoutes.nodes[0];
 assert.ok(!changed.review.standardName);assert.ok(!changed.review.values.pump3Flow);
 assert.equal(changed.review.values.pump1Head,'137');
 const h=project(18),node=h.processRoutes.nodes[0];
 const m=compareStandard({...h.values,...node.values,F13:'低于45℃'},node.review.values);
 assert.equal(m.eligible,false);assert.match(m.warning,/351/);
});
