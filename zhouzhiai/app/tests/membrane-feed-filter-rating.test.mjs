import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {partSpecification} from '../server/membrane-actual-bom.mjs';
import {sourceComponentSpec} from '../server/membrane-source-backfill-ledger.mjs';
import {projectCostSpec} from '../server/membrane-selected-cost-spec.mjs';
import {createReferenceDxf,verifyReferenceReadback} from '../server/membrane-flow-reference-cad.mjs';
import {projectDocumentFingerprint} from '../server/membrane-project-document-version.mjs';

const bag=(model,channel='V3')=>({name:'保安过滤器',...partSpecification({id:'bag0',type:'FB'},{model},null,{pipes:[]},{F10:'TEST-8040C-'+channel})});
const source=b=>b.specSources.find(s=>s.requiredMicron);
test('same production precision is printed once and keeps the guideline source',()=>{
 for(const unit of ['μm','µm',' um','微米']){
  const b=bag('单袋式；滤袋25'+unit);
  assert.equal(projectCostSpec(b),'单袋式，滤袋25'+unit);
  assert.equal(source(b).designMicron,'25');
  assert.equal(source(b).sourceSha256.length,64);
 }
 assert.equal(source(bag('DN50')).designMicron,'25');
 assert.match(bag('DN50').model,/滤袋精度25μm/);
 assert.equal(source(bag('25μm','unknown')),undefined);
});
test('explicit precision within range wins; conflicting and ambiguous choices remain unresolved',()=>{
 const selected=bag('滤袋精度 7.5µm','V1');
 assert.equal(source(selected).designMicron,'7.5');
 assert.equal(source(selected).requiredMicron,'5–10');
 assert.equal(projectCostSpec(selected),'滤袋精度 7.5µm');
 for(const spec of ['12 um','5μm或10μm','5/10微米','候选5μm','≤10μm']){
  const b=bag('DN50；'+spec,'V2');
  assert.equal(source(b).designMicron,null);
  assert.ok(b.model.includes(spec));assert.ok(b.specIssues.length);
  assert.equal(projectCostSpec(b),'DN50，滤袋精度待确认');
  assert.equal(projectCostSpec({...b,confirmedRowId:'manual',model:'人工保留'}),'人工保留');
 }
});
test('uploaded drawing uses its own in-range precision and keeps contrary evidence separately',()=>{
 const from=(tag,value)=>sourceComponentSpec({id:'fb',tags:[tag],technicalAttributes:[{key:'SPEC',value}]},{bounds:[0,0,100,100],components:[]},{F10:'TEST-8040C-V1'});
 const b=from('S1FB4001','单袋 10微米');
 assert.equal(source(b).designMicron,'10');assert.doesNotMatch(b.model,/5–10/);
 const wrong=from('S1FB4001','25μm');
 assert.match(wrong.model,/25μm/);assert.ok(wrong.specIssues.length);
 assert.equal(source(from('S1FB1001','1mm')),undefined);
});
test('DXF visible text and block attributes agree with the selected precision or stay unresolved',()=>{
 for(const [model,expected] of [['7.5微米','7.5'],['25μm',null]]){
  const {graph:g,evidence:e}=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-cip-short-pipe-failure.json',import.meta.url)));
  const row=g.projectEquipment.entries.find(x=>x.name==='保安过滤器');
  Object.assign(row,bag(model,'V1'));
  const cad=createReferenceDxf(g,e);
  assert.ok(verifyReferenceReadback(cad.bytes,cad.manifest).passed);
  const blocks=cad.manifest.inserts.filter(i=>/^bag\d+$/.test(i.attrs.PART_ID));
  assert.ok(blocks.length);
  assert.ok(blocks.every(i=>(i.attrs.FILTER_MICRON??null)===expected));
  assert.ok(cad.manifest.texts.some(t=>t.text===(expected?'滤袋 7.5μm':'滤袋精度待确认')));
 }
});
test('only affected scale exports refresh, keeping the previous accepted fingerprint available',()=>{
 const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-filter-ports-export-project.json',import.meta.url))).stepOne.draft;
 const key=(kind,b,priorBagFormat)=>projectDocumentFingerprint({kind,draft,ledger:{entries:[b]},templateHash:'fixture',priorBagFormat});
 for(const [kind,b,change] of [['scale',bag('25μm'),true],['scale',bag('DN50'),false],['proposal',bag('25μm'),false]]){
  assert.equal(key(kind,b,false)!==key(kind,b,true),change);
 }
});
