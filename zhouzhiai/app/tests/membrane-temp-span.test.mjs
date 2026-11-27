import test from 'node:test';
import assert from 'node:assert/strict';
import {partSpecification} from '../server/membrane-actual-bom.mjs';
import {sourceComponentSpec} from '../server/membrane-source-backfill-ledger.mjs';
import {hasDeclaredTemperatureSpan} from '../server/membrane-accessory-cost-spec.mjs';
test('温度测点有明确量程时只提示待核接口，生产温度和候选不能当量程',()=>{
 const part={id:'memTT',type:'TIT'},graph={nodes:[{...part,kind:'instrument'}],connections:[]};
 for(const [spec,known] of [['0–60℃',true],['量程：−20 至 60 °C',true],['生产温度0–60℃',false],['候选0–60℃',false],['60–0℃',false],['',false]]){
  assert.equal(hasDeclaredTemperatureSpan(part.type,spec),known);
  const e=partSpecification(part,{model:spec,material:'316L'},graph,{pipes:[]},{});
  assert.equal(e.model.includes('量程/安装接口待确认'),!known);
  assert(e.model.includes('安装接口待确认'));
  const c={id:'t1',tags:['S1TIT7101'],technicalAttributes:[{key:'RANGE',value:spec}]};
  const fromDrawing=sourceComponentSpec(c,{bounds:[0,0,100,100],components:[c]},{});
  assert.equal(JSON.stringify(fromDrawing).includes('量程/安装接口待确认'),!known);
 }
});
