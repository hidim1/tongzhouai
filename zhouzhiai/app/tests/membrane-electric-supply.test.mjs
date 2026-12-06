import test from 'node:test';
import assert from 'node:assert/strict';
import {calculatePublicModule} from '../shared/membrane-step-one-public-math.mjs';

for(const [kind,pairs,volts] of [['ed',200,220],['bmed',320,660]]){
 const calc=(extra={})=>calculatePublicModule(kind,{pub_stacks:'2',pub_pairs:String(pairs),pub_bpmCount:'320',pub_voltage:String(volts),pub_areaOne:'0.5',pub_currentDensity:'200',...extra});
 test(kind+' 每堆选型与整机运行功率独立，超压时提示并保留工作点',()=>{
  for(const v of [volts-1,volts,volts+1]){
   const r=calc({pub_voltage:String(v)});
   assert.equal(r.outputs.current,100);
   assert.equal(r.outputs.dcPower,v/5);
   assert.equal(r.supply.voltage,volts);
   assert.equal(r.supply.voltageConflict,v>volts);
   assert.equal(r.supply.ratedKw,v>volts?null:volts/10);
   assert.equal(r.warnings.some(s=>s.includes('额定电压')),v>volts);
   assert.ok(r.supply.flows);
  }
  const blank=calc({pub_voltage:''});
  assert.equal(blank.outputs.dcPower,null);
  assert.equal(blank.supply.ratedKw,volts/10);
  assert.equal(calc({pub_pairs:''}).supply,undefined);
  assert.equal(calc({pub_pairs:String(pairs+1)}).supply.flows,null);
 });
 test(kind+' 空值和无效面积或电流密度不产生零功率选型',()=>{
  for(const key of ['pub_areaOne','pub_currentDensity'])for(const val of ['','0','-1']){
   const r=calc({[key]:val});
   assert.equal(r.outputs.current,null);assert.equal(r.outputs.dcPower,null);assert.equal(r.supply.ratedKw,null);
   if(key==='pub_areaOne')assert.equal(r.outputs[kind==='ed'?'membraneArea':'bpmArea'],null);
   if(val)assert.match(r.warnings.join(''),/大于零/);
  }
 });
}


test('电渗析实测上限仅作校核，超限、无效和电压冲突不确认选型功率',()=>{
 const input={pub_areaOne:'0.4',pub_currentDensity:'250',pub_pairs:'200',pub_voltage:'220',pub_stacks:'2'};
 for(const [limit,status,kw] of [['220','exceeded',null],['250','within',22],['251','within',22],['','missing',22],['0','invalid',null],['-1','invalid',null],['abc','invalid',null]]){
  const r=calculatePublicModule('ed',{...input,pub_limitingDensity:limit});
  assert.equal(r.supply.densityStatus,status);assert.equal(r.supply.ratedKw,kw);
  assert.equal(r.outputs.current,100);assert.equal(r.outputs.dcPower,44);
  assert.equal(r.supply.voltage,220);assert.ok(r.supply.flows);
  if(kw===null)assert.match(r.warnings.join(''),/选型功率待确认/);
 }
 const over={...input,pub_limitingDensity:'220',pub_voltage:'221'};
 const r=calculatePublicModule('ed',over);
 assert.equal(r.supply.voltageConflict,true);assert.equal(r.supply.ratedKw,null);
 assert.match(r.warnings.join(''),/实验允许上限/);assert.match(r.warnings.join(''),/额定电压/);
 assert.equal(r.outputs.dcPower,44.2);
 assert.match(calculatePublicModule('ed',{...over,pub_pairs:''}).warnings.join(''),/实验允许上限/);
 const b=calculatePublicModule('bmed',over);
 assert.equal(b.supply.densityStatus,null);assert.equal(b.supply.ratedKw,42);
});

test('电渗析按每台泵实际并联堆数独立折算，未填时仅列单堆',()=>{
 const input={pub_stacks:'2',pub_pairs:'200',pub_circuits:'连续运行'};
 const calc=x=>calculatePublicModule('ed',{...input,...x});
 const base=calc({}).supply;
 assert.deepEqual(base.hydraulics.perPump,[]);assert.match(base.hydraulics.scope,/单堆.*一次通过/);
 const s=calc({pub_parallel_dilute:'2',pub_parallel_concentrate:'1'}).supply;
 assert.deepEqual(s.hydraulics.perPump,[
  {medium:'淡水',count:2,design:24,recommended:19.2,minimum:15.2},
  {medium:'浓水',count:1,design:12,recommended:9.6,minimum:7.6}
 ]);
 assert.deepEqual(s.flows,base.flows);
 for(const patch of [{pub_parallel_dilute:'3'},{pub_parallel_dilute:'1.5'},{pub_parallel_dilute:'0'},{pub_parallel_dilute:'2',pub_stacks:''}]){
  const a=calc(patch);assert.deepEqual(a.supply.hydraulics.perPump,[]);assert.match(a.warnings.join(''),/堆数/);
 }
 assert.deepEqual(calc({pub_parallel_dilute:'2',pub_pairs:'201'}).supply.hydraulics.perPump,[]);
});
test('双极膜各液路分开折算，极水隔水不合并，错误仅影响该路',()=>{
 const a=calculatePublicModule('bmed',{pub_pairs:'320',pub_stacks:'3',pub_parallel_salt:'2',pub_parallel_acid:'4',pub_parallel_base:'3',pub_parallel_dilute:'2'});
 assert.deepEqual(a.supply.hydraulics.perPump,[
  {medium:'盐水',count:2,design:44,recommended:36,minimum:28},
  {medium:'碱液',count:3,design:54,recommended:42,minimum:30}
 ]);
 assert.match(a.warnings.join(''),/酸液/);assert.deepEqual(a.supply.flows['极水/隔水泵'],[6,'2.2×2','2×2']);
});
