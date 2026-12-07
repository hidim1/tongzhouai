import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {coilClass,trialHousing} from '../shared/membrane-pressure-class.mjs';
import {planProject} from '../server/membrane-network-plan.mjs';
import {networkBook,verifyNetworkBook} from '../server/membrane-network-book.mjs';
import {networkCad} from '../server/membrane-network-cad.mjs';
const project=(type,p,values={},review={})=>({values:{F5:'1'},processRoutes:{nodes:[{id:'route-'+randomUUID(),type,values:{deviceCount:'2',F14:String(p),...values},review:{values:review}}]}});
test('卷式九档边界、径向安装与泵前止回独立判断',()=>{
 for(const g of [6,10,16,25,40,63,100,120,160]){
  assert.equal(coilClass(g).grade,g);assert.equal(coilClass(g-.01).grade,g);
  assert.notEqual(coilClass(g+.01).grade,g);
 }
 assert.equal(coilClass(161).grade,null);assert.equal(coilClass(''),null);
 assert.deepEqual(coilClass(40),{p:40,grade:40,band:'中压',protect:false,radial:true});
 assert.equal(coilClass(16).band,'低压');assert.equal(coilClass(40.01).protect,true);
});
test('压力试排不替代已选装芯，低压水处理和食品级不套工业模板',()=>{
 const trial=(p,r={},v={})=>trialHousing({F14:String(p),...v},r)?.cores;
 assert.equal(trial(16),4);assert.equal(trial(25,{selectionHighSolids:'是'}),3);
 assert.equal(trial(63),6);assert.equal(trial(100,{selectionPoorFeed:'是'}),4);
 assert.equal(trial(10,{selectionApplication:'水处理'}),undefined);
 assert.equal(trial(40,{}, {B17:'食品级'}),undefined);assert.equal(trial(170),undefined);
});
test('高压分区、泵扬程、单壳透析与保护清单同步，未知独立管数留空',async()=>{
 const d=project('卷式纳滤',63,{F10:'8040',F11:'32',F7:'15',C8:'批次式',C9:'停机 CIP',C10:'100',C11:'10',C15:'0',concentrationFactor:'5'},
 {designBasis:'浓缩倍率',cores:'6',shells:'3',selectionApplication:'工业物料',twofoldFlux:'25',casePumpPressure:'50',casePumpPressureSource:'测试工况',density:'1000',pump0Head:'40',pump3Head:'35',housingRating:'40'});
 const p=planProject(d),m=p.modules[0].pressure;
 assert.match(m.notes.join(' '),/28.8 m³\/h/);assert.match(m.notes.join(' '),/434.9 m/);
 assert.match(m.warnings.join(' '),/双口/);assert.match(m.warnings.join(' '),/低于设计/);
 assert.equal(p.rows.find(x=>x.sourceKey==='extra-high-pressure-inlet-check').qty,null);
 const cad=networkCad(d,p);assert.ok(cad.verify(cad.bytes).passed);
 await verifyNetworkBook(await networkBook(d,p),p);
});
test('管式膜按流道和实际压损限制串联，陶瓷和中空独立核压',()=>{
 const plan=(t,p,r)=>planProject(project(t,p,{},r)).modules[0].pressure;
 const tube=plan('管式膜',8,{sel_channel:'12',sel_commonPressure:'1.5',sel_unitLoss:'1',sel_otherLoss:'0'});
 assert.match(tube.notes.join(' '),/最多串联 5 支/);assert.match(tube.warnings.join(' '),/超过管式膜/);
 assert.match(plan('陶瓷超滤',9).warnings.join(' '),/一般陶瓷/);
 assert.match(plan('中空超滤',3).notes.join(' '),/气擦洗/);
});
test('DTRO逐组件阀门乘安装台数，未知不套膜芯数',async()=>{
 for(const n of [null,7]){
  const d=project('DTRO',75,{processRequirement:n?'每台DTRO膜组件数量＝7':'',F10:'8040'},{sel_modules:'8'});
  const p=planProject(d);assert.deepEqual(p.rows.map(x=>x.qty),[2,n?14:null,n?14:null]);
  await verifyNetworkBook(await networkBook(d,p),p);
 }
});
