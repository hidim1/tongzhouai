import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {pumpPortForLink} from '../shared/membrane-pump-ports.mjs';
import {deriveCaseWorkflow,resolveCasePipes} from '../shared/membrane-case-workflow.mjs';
import {pressureDutyFields,pressurePointDuties,productionHeadChecks} from '../shared/membrane-pressure-duty.mjs';
import {evaluateCoilSelection,selectionInputIssues} from '../shared/membrane-selection-engine.mjs';
import {buildProjectEquipment} from '../server/membrane-project-equipment.mjs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {analyzeStepOneFile} from '../server/membrane-step-one-files.mjs';
import {readFlowSources} from '../server/membrane-flow-plan.mjs';
import {createReferenceDxf,verifyReferenceReadback} from '../server/membrane-flow-reference-cad.mjs';
import {assertGraphEquipment} from '../server/membrane-project-equipment.mjs';
import {buildReferenceGraph,validateReferenceDecision} from '../server/membrane-flow-reference.mjs';

const project={F14:'25',C8:'批次式',C9:'停机 CIP',C20:'触摸屏半自动'};
const hydraulic={
  groupsA:'1',groupsB:'0',density:'1000',pressureDutySuction:'0.4',
  pressureDutyHydraulicSource:'生产工况水力复核版本 1',
  pump0Head:'30',pump1Head:'100',pump3Head:'20',
  pressureDuty_feedPI_Correction:'2',pressureDuty_filterPI_Correction:'5',
  pressureDuty_memInPI_Correction:'10',pressureDuty_memOutPI_Correction:'24',
};
function rangeInputs(id,min,max,peak,kind='sensor'){
  return Object.fromEntries(Object.entries({Min:min,Max:max,Peak:peak,Source:'工况和短时压力复核版本 1',
    Catalog:kind==='sensor'?'WIKA A-10 · G 1/4 A · NBR':'WIKA 232.50 NS100 · G 1/2 B',
  }).map(([key,value])=>['pressureDuty_'+id+'_'+key,value]));
}

test('串联增压逐段累计，未知拓扑或自动案例扬程不推测点压力，不将总需求写入首泵',()=>{
 const v={...project,F14:'40'},ctx={standardName:'SW8040-8N40N1-V1H4(5)'};
 const r={...hydraulic,cores:'4',shells:'5',pump0Count:'1',pump1Count:'1',pump2Count:'1',pump0Flow:'32',pump1Flow:'32',pump2Flow:'32',pump2Head:'60',selectionHeadBasis:'同工况',pump3CasingPressure:'15',casePumpPressure:'19',casePumpPressureSource:'明确工况'};
 const ports={pump1Model:'CDMF1-2',pump2Model:'CDMF5-8',pump1Connection:'法兰',pump2Connection:'法兰'};
 const between={from:'booster',to:'booster2'};
 assert.equal(pumpPortForLink(between,ports).status,'pending');
 assert.equal(pumpPortForLink(between,{...ports,pump2Model:'CDMF1-2'}).size,'DN25');
 assert.equal(pumpPortForLink({from:'booster2',to:'loopMix'},ports).size,'DN32');
 const material={...v,F24:'316L'},settings={...r,casePipeSeries:'DN',casePipePressure:'PN40'};
 const plan=resolveCasePipes(material,settings,[],{},true,ctx);
 const legs=plan.generated.filter(p=>p.link.startsWith('booster__')||p.link.startsWith('booster2__'));
 assert.deepEqual(legs.map(p=>p.link),['booster__booster2','booster2__loopMix']);
 assert(legs.every(p=>p.material==='316L'&&p.pressure==='PN40'&&p.size&&p.length===''));
 const changed=resolveCasePipes(material,plan.review,plan.generated,{},true,{});
 assert(!changed.generated.some(p=>p.link.includes('__loopMix')||p.link==='booster__booster2'));
 const duty=pressurePointDuties(v,r,[],ctx);
 assert(Math.abs(duty.memInPI.workingBar-(0.4+200*0.0980665))<1e-8);
 assert.equal(duty.memInPI.range,null);
 assert.equal(pressurePointDuties(v,r).memInPI.workingBar,null);
 assert.equal(pressurePointDuties(v,r,['pump2Head'],ctx).memInPI.workingBar,null);
 assert.equal(pressurePointDuties(v,{...r,pump2Flow:'33'},[],ctx).memInPI.workingBar,null);
 assert.equal(pressurePointDuties(v,r,['pump2Head'],ctx).feedPI.workingBar,duty.feedPI.workingBar);
 const checks=c=>evaluateCoilSelection(v,r,{},c).checks;
 assert.equal(checks(ctx).find(x=>x.id==='loop-inlet-pressure').status,'conflict');
 assert.equal(checks({}).find(x=>x.id==='loop-inlet-pressure').value,null);
 assert.equal(checks(ctx).find(x=>x.id==='case-booster-head').status,'reference');
 assert.equal(deriveCaseWorkflow(v,{...r,pump1Head:''}).proposals.pump1Head,undefined);
 const paths=productionHeadChecks({decision:{mode:'batch-one-loop',budget:{seriesBooster:true}}},r,duty,[]);
 assert.equal(paths.find(x=>x.link==='booster__booster2').pumpHead,130);
 assert.equal(paths.find(x=>x.link==='booster2__loopMix').pumpHead,190);
});
test('各测点仅用同一工况实际扬程和累计水头修正，案例参考扬程、无依据零值和设计压力不补空',()=>{
  const duty=pressurePointDuties(project,hydraulic);
  for(const [id,netHead] of Object.entries({feedPI:28,filterPI:25,memInPI:140,memOutPI:126})){
    assert(Math.abs(duty[id].workingBar-(0.4+netHead*0.0980665))<1e-8,id);
    assert.equal(duty[id].range,null,id);
  }
  const stale=pressurePointDuties(project,{...hydraulic,sel_operationProfile:'批次停机清洗无内循环'});
  assert.equal(Object.keys(stale).length,4);
  for(const point of Object.values(stale)){assert.equal(point.workingBar,null);assert.match(point.reason,/无内循环配置与单组循环排列冲突/);}
  const linked=pressurePointDuties(project,hydraulic,['pump3Head']);
  assert.equal(linked.memInPI.workingBar,null);
  assert.equal(linked.memOutPI.workingBar,null);
  assert.equal(linked.feedPI.workingBar,duty.feedPI.workingBar);
  for(const field of ['pressureDutySuction','density','pump0Head','pressureDutyHydraulicSource']){
    const draft={...hydraulic};delete draft[field];
    assert(Object.values(pressurePointDuties(project,draft)).every(point=>point.workingBar===null),field);
  }
  const partial=pressurePointDuties({...project,F14:'40'},{...hydraulic,pressureDuty_memOutPI_Correction:''});
  assert.equal(partial.memOutPI.workingBar,null);
  assert.equal(partial.memInPI.workingBar,duty.memInPI.workingBar);
  assert.deepEqual(pressurePointDuties({...project,C8:'连续式'},hydraulic),{});
});

test('按仪表实有档位分别核对波动持续压力和短时过载，未知来源、负压、型号类型及压力冲突保留待确认',()=>{
  let input={...hydraulic,...rangeInputs('feedPI','0','8.8','12','gauge')};
  let duty=pressurePointDuties({...project,C20:'触摸屏全自动'},input).feedPI;
  assert.equal(duty.range.text,'0–1 MPa');
  assert.equal(duty.range.workingLimitBar,9);
  assert.equal(duty.range.peakLimitBar,13);
  input.pressureDuty_feedPI_Max='9.1';
  assert.equal(pressurePointDuties({...project,C20:'触摸屏全自动'},input).feedPI.range.spanBar,16);

  input={...hydraulic,...rangeInputs('memInPI','0','15','24')};
  duty=pressurePointDuties(project,input).memInPI;
  assert.equal(duty.range.text,'0–1.6 MPa');
  assert.equal(duty.range.peakLimitBar,32);
  for(const [key,value,status] of [
    ['Peak','','pending'],['Source','','pending'],['Catalog','','pending'],
    ['Min','-0.2','pending'],['Peak','26','conflict'],['Max','10','conflict'],
    ['Catalog','WIKA 232.50 NS100 · G 1/2 B','conflict'],
  ]){
    duty=pressurePointDuties(project,{...input,['pressureDuty_memInPI_'+key]:value}).memInPI;
    assert.equal(duty.range,null,key);
    assert.equal(duty.status,status,key);
  }
  assert.deepEqual(selectionInputIssues({pressureDutySuction:'-0.1'}),[]);
  assert(selectionInputIssues({pressureDutySuction:'-0.15'}).some(x=>x.key==='pressureDutySuction'));
  assert(pressureDutyFields.some(f=>f.key==='pressureDuty_memInPI_Source'));
  assert(evaluateCoilSelection(project,input).checks.some(x=>x.id==='pressure-duty-memInPI'&&x.status==='recommendation'));
});

test('完整工况与已选目录的初设量程贯通原规模表、明细和CAD，保留显式手填规格和原5张表',async()=>{
  const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/auto-pipe-120m3.json',import.meta.url)));
  draft.values.C20='触摸屏半自动';
  const node=draft.processRoutes.nodes[0];
  node.review.caseLinks=[];
  Object.assign(node.review.values,hydraulic,rangeInputs('memInPI','0','15','24'));
  const ledger=buildProjectEquipment(draft,node);
  assert.equal(ledger.pressureDuties.memInPI.range.text,'0–1.6 MPa');
  const entry=ledger.entries.find(r=>r.partIds.includes('memInPI'));
  assert.match(entry.model,/^0–1\.6 MPa（初设量程）/);
  assert(entry.specSources.some(s=>s.url?.includes('ds_pe8160')));
  assert.match(ledger.entries.find(r=>r.partIds.includes('memOutPI')).model,/^量程待确认/);
  const manual=structuredClone(draft);
  manual.processRoutes.nodes[0].review.values.bom33Model='0–4 MPa';
  assert.match(buildProjectEquipment(manual,manual.processRoutes.nodes[0]).entries.find(r=>r.partIds.includes('memInPI')).model,/^0–4 MPa；/);

  const files=[];
  let costRow;
  for(const kind of ['proposal','scale']){
    const template=fs.readFileSync(new URL('../server/templates/membrane-step-one/'+kind+'.xlsx',import.meta.url));
    const result=await fillStepOneTemplate(template,draft,kind,{nodeId:node.id,originalSheetsOnly:true});
    if(kind==='scale')costRow=result.projectEquipment.entries.find(r=>r.key===entry.key).row;
    files.push(result.bytes);
  }
  const originalBook=new ExcelJS.Workbook();await originalBook.xlsx.load(files[1]);
  assert.equal(originalBook.worksheets.length,5);
  assert.equal(originalBook.getWorksheet('成本核算表').getCell('B'+costRow).text,'0-1.6MPa');
  const importResult=await analyzeStepOneFile(files[1],'scale');
  assert(importResult.records.some(r=>r.key==='pressureDuty_memInPI_Peak'&&r.valid&&r.value==='24'));
  const e=await readFlowSources(...files);
  const decision=validateReferenceDecision(e,{application:'industrial-material',mode:'batch-one-loop',cipPump:'shared-feed',tankRole:'cip',
    sourceIds:e.facts.filter(f=>f.document===e.primary&&f.usable).map(f=>f.id),ruleIds:['SCOPE','MODES','GUARD','CIPFILTER','BACKFLOW','TAGS','VERSIONS'],questions:[]});
  const graph=assertGraphEquipment(buildReferenceGraph(decision,e),e.projectEquipment);
  const cad=createReferenceDxf(graph,e);
  assert.equal(cad.manifest.inserts.find(i=>i.attrs.PART_ID==='memInPI').attrs.SPEC,entry.model);
  assert(verifyReferenceReadback(cad.bytes,cad.manifest).passed);
});
