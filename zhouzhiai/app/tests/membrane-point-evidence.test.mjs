import test from 'node:test';
import assert from 'node:assert/strict';
import {pressurePointDuties,productionHeadChecks} from '../shared/membrane-pressure-duty.mjs';
import {evaluateCoilSelection} from '../shared/membrane-selection-engine.mjs';
const values={C8:'批次式',C9:'停机 CIP',C20:'工控机全自动',F14:'25'};
const base={groupsA:'1',density:'1000',pressureDutySuction:'0.4',pressureDutyHydraulicSource:'实测记录R1',pump0Head:'30',pressureDuty_feedPI_Correction:'2'};
const point={Source:'工况表R1',Min:'0',Max:'5.5',Peak:'7',Catalog:'WIKA 232.50 NS100 · G 1/2 B'};
function run(p={},h={},pn='PN25'){
 const review={...base,...h,...Object.fromEntries(Object.entries({...point,...p}).map(([k,v])=>['pressureDuty_feedPI_'+k,v]))};
 const duties=pressurePointDuties(values,review),d=duties.feedPI;
 const seg=productionHeadChecks({decision:{mode:'batch-one-loop'}},review,duties,[{link:'feed-pump',pressure:pn}])[0];
 const check=evaluateCoilSelection(values,review).checks.find(x=>x.id==='pressure-duty-feedPI');
 return {d,seg,check};
}
test('placeholder records cannot confirm an instrument range, a peak or a hydraulic calculation',()=>{
 for(const label of ['待确认',' 未提供 ','—','/','TBD','n/a','无','暂无资料','待补充。']){
  const {d,seg}=run({Source:label},{pressureDutyHydraulicSource:label});
  assert.equal(d.workingBar,null);assert.equal(d.range,null);assert.equal(seg.peakBar,null);assert.equal(seg.status,'pending');
 }
});
test('independent pressure records remain usable when hydraulic source is unknown and vice versa',()=>{
 const {d,seg}=run({Source:'R1 试验记录，接口待确认'},{pressureDutyHydraulicSource:'待确认'});
 assert.equal(d.workingBar,null);assert.equal(d.range.spanBar,10);assert.equal(seg.peakBar,7);assert.equal(seg.highBar,5.5);
 const other=run({Source:'未知'});assert.ok(other.d.workingBar>3);assert.equal(other.d.range,null);
});
test('documented partial pressure contradictions block without a third field',()=>{
 for(const patch of [{Peak:'26',Min:''},{Max:'29',Peak:''},{Min:'9',Peak:''},{Max:'3',Peak:''},{Max:'',Peak:'2'}]){
  const {d,check}=run(patch);assert.equal(d.status,'conflict');assert.equal(d.range,null);assert.equal(check.blocking,true);assert.ok(d.sources.some(x=>x.source===point.Source));
  assert.equal(run({...patch,Source:'待确认'}).check.blocking,false);
 }
 assert.equal(run({Min:'',Peak:'25'}).d.status,'pending');
 assert.equal(run({Min:'-1'}).d.status,'pending');
});
test('compare each actual point against the corresponding pipe and keep catalogue errors separate',()=>{
 for(const patch of [{Peak:'17',Min:''},{Max:'17',Peak:''}])assert.equal(run(patch,{},'PN16').seg.status,'conflict');
 const wrong=run({Catalog:'WIKA A-10 · G 1/4 A · NBR'});
 assert.equal(wrong.d.status,'conflict');assert.equal(wrong.check.blocking,false);assert.equal(wrong.seg.status,'reference');
 assert.equal(run({Max:'3',Peak:''}).seg.status,'reference');
});
