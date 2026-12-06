import test from 'node:test';
import assert from 'node:assert/strict';
import {readValveRows,matchValveRoles} from '../server/membrane-valve-roles.mjs';
const ret='C19 气动蝶阀 | G19 2 | J19 S1VP8001 S1VP7001 | K19 浓缩清洗回罐、透析清洗回罐';
const select='C21 气动蝶阀 | G21 2 | J21 S1VP2001 S1VP1002 | K21 清洗、进料切换阀';
const parse=text=>readValveRows([{ordinal:1,text}]);
test('同列两个用途按工段和回罐编号拆分，不依赖顺序',()=>{
 assert.deepEqual(parse(ret+'\n'+select).map(x=>[x.id,x.tag]),[['retCip','S1VP7001'],['perCip','S1VP8001'],['cipSelect','S1VP1002']]);
 for(const line of [ret.replace('7001','7002'),ret.replace('S1VP8','S0VP8'),ret.replace('G19 2','G19 3'),ret.replace('K19','K20'),ret.replace('透析清洗回罐','透析液出'),select.replace('2001','1003'),select.replace('气动蝶阀','手动蝶阀'),ret+'\n'+ret])assert.deepEqual(parse(line),[]);
});
test('相同尾号不能把罐排放认作供液。冲突、重复、客户供货或跨版均不取数',()=>{
 function check(change=()=>{}){
  const scale={pumpProof:{revision:'v',drawingHash:'h',valves:parse(select)},originalDrawingHash:'h',rows:[{id:'r',partIds:['cipSelect'],tags:['S1VP1001'],section:'清洗模块',quantityMode:'count-parts'}],projectEquipment:{parts:[{id:'cipSelect',type:'VP',tag:'S1VP1001',quantity:1}]}};
  const view={components:['S1VP1001','S1VP1002'].map((tag,i)=>({id:'v'+i,block:'自动开关阀',tags:[tag]}))};
  const answer={rows:[{rowId:'r',certainty:'conditional',sourceIds:['v0','v1']}]};
  change(scale,view,answer);return matchValveRoles(scale,view,answer,'S1',c=>!c.customer).get('r')?.id;
 }
 assert.equal(check(),'v1');
 for(const change of [s=>s.originalDrawingHash='other',s=>s.projectEquipment.parts[0].type='VB',s=>s.rows.push({...s.rows[0]}),(_,v)=>v.components.pop(),(_,v)=>v.components.push(v.components[1]),(_,v)=>v.components[1].customer=true,(_,v)=>v.components[1].rangeInvalid=true,(_,v,a)=>a.rows[0].certainty='direct',(_,v,a)=>a.rows.push({rowId:'other',certainty:'direct',sourceIds:['v1']})])assert.equal(check(change),undefined);
});
