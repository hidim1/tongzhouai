import test from 'node:test';
import assert from 'node:assert/strict';
import {screenDuties,temperatureDuty,applyDutySelection} from '../server/membrane-duty-selection.mjs';
import {pressurePointDuties} from '../shared/membrane-pressure-duty.mjs';

test('production and cleaning must be met by the same handbook row, without extrapolation',()=>{
 const select=(duties,bar=16,model='')=>screenDuties({duties,bar,model,brand:'南元'})[0];
 const run={q:64,h:20},clean={q:64,h:30};
 assert.equal(select([run]).kw,5.5);
 assert.equal(select([run,clean]).kw,11);
 assert.equal(select([run,clean],40),undefined);
 assert.equal(select([run,clean],16,'AS64-10-1'),undefined);
 assert.equal(select([{q:29,h:20}]),undefined);
 assert.equal(select([{q:60,h:110}]).kw,30);
 assert.equal(select([{q:60,h:350}],40),undefined);
 assert.equal(screenDuties({bar:16,brand:'南方',duties:[{q:60,h:30}]})[0].kw,11);
});
test('temperature selection checks the complete normal envelope and rejects unresolved hot duty',()=>{
 const v={F13:'20–30',F12:'25.5',C28:'30',C9:'停机 CIP',F28:'0'};
 assert.equal(temperatureDuty(v).span,'0–100 ℃');
 for(const change of [{F13:'-5–30'},{F13:'30–20'},{F12:''},{C28:'100'},{C35:'需要'},{F28:'110'},{C28:''}])
  assert.equal(temperatureDuty({...v,...change}),null);
});
test('automatic profile still requires the point envelope and source, independent of pipe rating',()=>{
 const v={C8:'批次式',C9:'停机 CIP',C20:'工控机全自动',F14:'40'};
 const r={groupsA:'1',pressureDuty_feedPI_Min:'0',pressureDuty_feedPI_Max:'6',pressureDuty_feedPI_Peak:'8',pressureDuty_feedPI_Source:'本项目测点工况表'};
 const get=change=>pressurePointDuties(v,{...r,...change},[],{autoProfile:true}).feedPI;
 assert.equal(get({}).range.spanBar,10);
 for(const key of ['Min','Max','Peak','Source'])assert.equal(get({['pressureDuty_feedPI_'+key]:''}).range,null);
 assert.equal(get({pressureDuty_feedPI_Peak:'5'}).range,null);
 assert.equal(get({pressureDuty_feedPI_Catalog:'其他厂家'}).range,null);
});
test('automatic motor and drive use the same power, retaining explicit values and missing duties',()=>{
 const g={decision:{mode:'batch-one-loop',cipPump:'shared-feed',budget:{}}};
 const v={F14:'16',C9:'停机 CIP'};
 const r={pump0Flow:'60',pump0Head:'35',pump1Count:'1',pump2Count:'0',pump1Flow:'60',pump3Head:'20',density:'1000',cipFlow:'60',cipFeedHead:'30'};
 const make=()=>[3,4,19,21,27,28].map(n=>({key:'cost-'+n,quantity:1,partIds:[]}));
 const items=make(),d=applyDutySelection(items,v,r,g,[]);
 assert.equal(d.heads.pump1Head,'108.2');
 assert.deepEqual(d.powers,{pump0Power:'11',pump1Power:'30'});
 assert.equal(items[0].costSpec,items[1].costSpec);
 assert.equal(items[2].costSpec,items[3].costSpec);
 assert.equal(items[4].costSpec,undefined);
 const missing=applyDutySelection(make(),v,{...r,pump0Head:'',density:''},g,[]);
 assert.deepEqual(missing.powers,{});
 assert.deepEqual(applyDutySelection(make(),v,{...r,pump0Power:'15',pump1Power:'37'},g,[]).powers,{});
});

import fs from 'node:fs';
function preliminary(bar,overrides={},pipe={},mutate=()=>{}){
 const g=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-cip-short-pipe-failure.json',import.meta.url))).graph;
 const r={selectionApplication:'工业物料',sel_operationProfile:'批次停机清洗有内循环',
  pump0Flow:60,pump1Flow:60,pump1Count:1,pump2Count:0,pump3Flow:64,pump3Head:20,
  cipFlow:60,cipFeedHead:30,cipLoopHead:30,...overrides};
 const entries=[3,4,19,21,27,28].map(n=>({key:'cost-'+n,quantity:1,partIds:[]}));
 entries.push({key:'cost-11',quantity:4,model:'单袋式'},
  {key:'cost-6',quantity:1,partIds:['feedPI'],model:'量程待确认'},
  {key:'cost-33',quantity:2,partIds:['memInPI','memOutPI'],model:'量程待确认'});
 const points={feedPI:{},memInPI:{},memOutPI:{}};
 const pipes=[{link:'membrane-in',pressure:'PN'+bar,eligible:true,source:'项目',graphPresent:true,
  dutyReview:{production:{limit:4,innerDiameter:82.9,flow:64}},...pipe}];
 mutate(g,entries);
 const result=applyDutySelection(entries,{F14:bar,C9:'停机 CIP'},r,g,pipes,points);
 return {entries,points,...result};
}
test('design envelope selects budget duties without inventing operating heads or measured peaks',()=>{
 const l=preliminary(16);
 assert.deepEqual(l.powers,{pump0Power:'15',pump1Power:'30',pump3Power:'11'});
 assert.deepEqual(l.heads,{});
 assert.ok(l.checks[0].match.shutoff*0.0980665<=6);
 assert.equal(preliminary(16,{pump0Brand:'南元'}).powers.pump0Power,undefined);
 assert.equal(l.points.feedPI.preliminaryRange.spanBar,10);
 assert.equal(l.points.memOutPI.preliminaryRange.spanBar,16);
 assert.equal(l.points.memOutPI.range,undefined);
 assert.equal(l.entries[4].costSpec,l.entries[5].costSpec);
 const h=preliminary(40);
 assert.deepEqual(h.powers,{pump0Power:'15'});
 assert.equal(h.points.memInPI.preliminaryRange.spanBar,40);
 assert.ok(h.notes.some(n=>n.includes('41.32')));
});
test('partial point data, manual specifications, conflicting cleaning flows and broken circuits prevent inference',()=>{
 assert.equal(preliminary(16,{pressureDuty_feedPI_Min:'-1'}).points.feedPI.preliminaryRange,undefined);
 assert.equal(preliminary(16,{bom33Model:'自定'}).points.memOutPI.preliminaryRange,undefined);
 assert.equal(preliminary(16,{}, {cipFlow:'30'}).powers.pump3Power,undefined);
 assert.equal(preliminary(16,{}, {eligible:false}).powers.pump3Power,undefined);
 assert.deepEqual(preliminary(16,{}, {},g=>g.connections.pop()).powers,{});
});

test('confirmed parallel single bags use topology when the label contains only filtration precision',()=>{
 const topology=(g,entries)=>{
  Object.assign(entries[6],{quantity:4,partIds:['bag0','bag1','bag2','bag3'],model:'滤袋精度25μm；单袋生产流量20 m³/h'});
 };
 const selected=preliminary(16,{pump3Head:25},{},topology);
 assert.deepEqual(selected.powers,{pump0Power:'15',pump1Power:'30',pump3Power:'11'});
 assert.equal(selected.points.feedPI.preliminaryRange.spanBar,10);
 assert.equal(selected.points.memInPI.preliminaryRange.spanBar,16);
 for(const alter of [e=>e.quantity=2,e=>e.partIds[2]='bag1',e=>e.inputDeclaration={model:'多袋式'}]){
  const blocked=preliminary(16,{}, {},(g,es)=>{topology(g,es);alter(es[6]);});
  assert.deepEqual(blocked.powers,{});
  assert.equal(blocked.points.feedPI.preliminaryRange,undefined);
 }
});
