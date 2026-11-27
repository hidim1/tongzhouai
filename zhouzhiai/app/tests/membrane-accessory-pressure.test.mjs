import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import JSZip from 'jszip';import ExcelJS from 'exceljs';
import {partSpecification} from '../server/membrane-actual-bom.mjs';import {normalizePiping} from '../shared/membrane-piping.mjs';import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';import {readFlowSources} from '../server/membrane-flow-plan.mjs';import {referenceToolPayload,buildReferenceGraph,validateReferenceDecision} from '../server/membrane-flow-reference.mjs';import {createReferenceDxf,verifyReferenceReadback} from '../server/membrane-flow-reference-cad.mjs';import {assertGraphEquipment} from '../server/membrane-project-equipment.mjs';
const line={id:'P-rated',size:'DN50',pressure:'PN40',material:'316L',source:'Synthetic confirmed pressure requirement, not supplier approval',owner:'我方',link:'test'};
test('过滤器和仪表明确PN低于相邻管段时提示，仪表量程与主管DN不当作额定等级',()=>{
 for(const part of [{id:'instrument',type:'PIT',kind:'instrument'},{id:'bag0',type:'FB',kind:'filter'},{id:'cipY',type:'FB',kind:'filter'}]){
  const graph={nodes:[part],connections:part.kind==='instrument'?[{from:'tee',to:part.id,measurement:true}]:[]},pipe={...line,linkInfo:{from:'in',to:part.kind==='instrument'?'tee':part.id}},check=(model,pipes=[pipe])=>partSpecification(part,{model},graph,{pipes},{F14:'40'});
  const low=check('额定PN10');assert(low.specIssues.some(x=>/额定PN10低于.*PN40/.test(x)),part.id);assert(low.model.includes('承压要求PN40'));assert.equal(low.engineeringSelected,false);assert.equal(low.specSources[0].pipeId,line.id);if(part.kind==='instrument')assert(!low.model.includes('DN50'));else assert(low.model.includes('DN50'),'过滤器已明确的管段接口要求应投影；不代表实际孔径或厂家选型');assert.equal(check('额定PN40').specIssues.some(x=>/低于/.test(x)),false);
  for(const model of ['量程0–40bar','型号XPN10','PN1.6','Class150','型号40'])assert(!check(model).specIssues.some(x=>/额定PN|多个PN/.test(x)),model);
  assert(check('PN10/PN40').specIssues.some(x=>/多个PN/.test(x)));assert(!check('PN10',[{...pipe,pressure:''}]).specIssues.some(x=>/额定PN10低于/.test(x)));assert(!check('PN10',[{...pipe,owner:'待确认'}]).specIssues.some(x=>/额定PN10低于/.test(x)));assert(!check('PN10',[{...pipe,source:''}]).specIssues.some(x=>/额定PN10低于/.test(x)));
  const mixed=check('PN10',[pipe,{...pipe,id:'P-other',pressure:'PN16'}]);assert(mixed.specIssues.some(x=>/相邻压力等级不同/.test(x)));assert(!mixed.model.includes('承压要求PN40'));assert(!mixed.specIssues.some(x=>/额定PN10低于/.test(x)));
 }
});
test('真实两表保留过滤器和仪表承压冲突及原填写值，舟知读表载荷包含出处与提醒',async()=>{
 const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-project-equipment.json',import.meta.url))),node=draft.processRoutes.nodes[0],r=node.review.values;Object.assign(r,{bom11Model:'额定PN10',bom33Model:'额定PN10'});r.pipeDetails=JSON.stringify(normalizePiping({pipes:[{...line,id:'P101',link:'membrane-in',length:'12.5',flanges:'8',clamps:'0'},{...line,id:'P102',link:'guardIn__bag0',length:'1.5',flanges:'2',clamps:'0'}],interfaces:[]}));
 const original=structuredClone(draft),files=[];for(const kind of ['proposal','scale']){const template=fs.readFileSync(new URL('../server/templates/membrane-step-one/'+kind+'.xlsx',import.meta.url)),out=await fillStepOneTemplate(template,draft,kind,{nodeId:node.id,originalSheetsOnly:true});files.push(out.bytes);const wb=new ExcelJS.Workbook();await wb.xlsx.load(out.bytes);assert.equal(wb.worksheets.length,kind==='proposal'?2:5);assert.equal(out.externalFormulas,false);}
 const evidence=await readFlowSources(...files),rows=referenceToolPayload('read_project_tables',evidence).projectEquipment.materials;for(const id of ['bag0','memInPI']){const row=rows.find(r=>r.partIds.includes(id));assert(row,id);assert(row.model.startsWith(id==='memInPI'?'量程待确认；额定PN10':'额定PN10'));assert(row.specIssues.some(x=>/额定PN10低于.*PN40/.test(x)),id);assert(row.specSources.some(s=>s.source===line.source),id);}assert.deepEqual(draft,original);
 const decision=validateReferenceDecision(evidence,{application:'industrial-material',mode:'batch-one-loop',cipPump:'shared-feed',tankRole:'cip',sourceIds:evidence.facts.filter(f=>f.document===evidence.primary&&f.usable).map(f=>f.id),ruleIds:['SCOPE','MODES','GUARD','CIPFILTER','BACKFLOW','TAGS','VERSIONS'],questions:[]}),graph=buildReferenceGraph(decision,evidence);assertGraphEquipment(graph,evidence.projectEquipment);const before=structuredClone(graph),cad=createReferenceDxf(graph,evidence);assert(verifyReferenceReadback(cad.bytes,cad.manifest).passed);assert.deepEqual(graph,before);assert.equal(cad.manifest.pipeLabelBounds.length,2);for(const {bounds:a,occupied}of cad.manifest.pipeLabelBounds)assert(!occupied.some(b=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1]),'Pipe annotation overlaps a component or existing caption');
});

test('压力表和压力传感器规格先显示本测点量程，管路PN只用于耐压核对',()=>{
 const types=['PI','PT','PIT'];
 for(const type of types){
  const part={id:'pressure',type,kind:'instrument'};
  const graph={nodes:[part],connections:[{from:'tee',to:part.id,measurement:true}]};
  const detail={pipes:[{...line,linkInfo:{from:'in',to:'tee'}}]};
  const model=value=>partSpecification(part,{model:value},graph,detail).model;
  assert.match(model(''),/^量程待确认；承压要求PN40（测点耐压）/);
  for(const declared of ['0-1MPa','0–4 MPa','量程：−0.1～0.6 MPa']){
   const output=model(declared);
   assert(output.startsWith(declared+'；'));
   assert.match(output,/PN40（测点耐压）/);
   assert.doesNotMatch(output,/量程待确认/);
  }
  for(const other of ['PN40','允许过载 4 MPa','允许压力0–4 MPa','4–0 MPa']){
   assert.match(model(other),/^量程待确认/);
  }
 }
});

test('外部图的压力仪表明确规格量程优先于厂家型号，与耐压各自保留',async()=>{
 const {sourceComponentSpec}=await import('../server/membrane-source-backfill-ledger.mjs');
 const view={bounds:[0,0,100,100],components:[]};
 const gauge={id:'gauge',tags:['S1PI3001'],technicalAttributes:[
  {key:'MODEL',value:'P-GAUGE'}, {key:'SPEC',value:'0-1MPa'}, {key:'PN',value:'PN10'},
 ]};
 const known=sourceComponentSpec(gauge,view,{}).model;
 assert.match(known,/^0-1MPa；P-GAUGE；承压要求PN10/);
 assert.doesNotMatch(known,/量程待确认/);
 const withoutRange={...gauge,technicalAttributes:gauge.technicalAttributes.filter(a=>a.key!=='SPEC')};
 assert.match(sourceComponentSpec(withoutRange,view,{}).model,/^量程待确认；P-GAUGE/);
});
