import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildProjectEquipment} from '../server/membrane-project-equipment.mjs';

const fixture=new URL('./fixtures/membrane-project-equipment.json',import.meta.url);
function project(update=()=>{}){
 const draft=JSON.parse(fs.readFileSync(fixture));
 const node=draft.processRoutes.nodes[0];
 node.values.processRequirement='常规';
 update(node,draft);
 return buildProjectEquipment(draft,node);
}
const find=(ledger,key)=>ledger.entries.find(e=>e.key===key);

test('工艺要求在没有已确认流程图时保留，独立数量及位号待确认，模块管路不重复',()=>{
 const ledger=project();
 assert.equal(ledger.profile,'unconfirmed');
 for(const key of ['cost-11','cost-47','cost-48','extra-cipY']){
  const row=find(ledger,key);
  assert.ok(row.requirementBasis,key);
  assert.equal(row.quantity,null,key);
  assert.deepEqual(row.tags,[],key);
  assert.equal(row.gapReview.reason,row.requirementBasis);
 }
 assert.match(find(ledger,'cost-47').name,/透析总管止回阀/);
 assert.equal(find(ledger,'cost-47').material,'UPVC');
 assert.equal(find(ledger,'extra-cipY').material,'');
 const pipes=ledger.entries.filter(e=>e.name==='管路');
 assert.equal(pipes.length,new Set(pipes.map(e=>e.moduleCode)).size);
 assert.ok(pipes.some(e=>e.moduleCode==='8'));
});

test('保留原始人工声明；有图的真实图元不会叠加一份设计占位',()=>{
 const ledger=project(node=>Object.assign(node.review.values,{bom11State:'配置',bom11Count:'2',bom11Model:'多袋式',bom11Material:'316L'}));
 const row=find(ledger,'cost-11');
 assert.match(row.model,/多袋式/);
 assert.equal(row.inputDeclaration.quantity,2);
 assert.equal(row.quantity,null);
 const original=JSON.parse(fs.readFileSync(fixture)),withDrawing=buildProjectEquipment(original,original.processRoutes.nodes[0]);
 assert.notEqual(withDrawing.profile,'unconfirmed');
 for(const key of ['cost-47','cost-48','extra-cipY']){
  const rows=withDrawing.entries.filter(e=>e.key===key);
  assert.equal(rows.length,1);
  assert.equal(rows[0].quantity,rows[0].partIds.length);
  assert.equal(rows[0].requirementBasis,undefined);
 }
});

test('在线清洗按各组出口核对；有来源的低电导信息仅用于排除不合适仪表',()=>{
 const ledger=project((node,draft)=>{
  node.values.C9='不停机 CIP';
  Object.assign(node.review.values,{permeateConductivity:'2',permeateConductivitySource:'实测记录'});
 });
 assert.match(find(ledger,'cost-47').name,/各组透析出口/);
 assert.match(find(ledger,'cost-47').model,/无弹簧/);
 assert.match(find(ledger,'cost-48').model,/排除电磁型/);
 assert.equal(find(ledger,'cost-48').quantity,null);
});

test('有图清单保留已选且无图元的内循环隔断阀，位号和数量待确认',()=>{
 const draft=JSON.parse(fs.readFileSync(fixture));
 draft.values.F40='需要';
 const ledger=buildProjectEquipment(draft,draft.processRoutes.nodes[0]);
 assert.notEqual(ledger.profile,'unconfirmed');
 const valves=ledger.entries.filter(e=>e.name==='内循环隔断阀');
 assert.equal(valves.length,1);
 assert.deepEqual(valves[0].tags,[]);
 assert.equal(valves[0].quantity,null);
 assert.equal(valves[0].quantityMode,'declared-design');
});

test('低电导透析排除条件随实际测点进入图纸规格与成本表，读回否定表述不当作选用',()=>{
 for(const [value,basis,choice,forbidden,status] of [
  ['4.9','透析测量记录','',true,'recommendation'],['4.9','透析测量记录','排除电磁型',true,'recommendation'],
  ['4.9','透析测量记录','电磁流量计',true,'conflict'],['4.9','透析测量记录','不采用电磁型；另选电磁式',true,'conflict'],
  ['5','透析测量记录','电磁流量计',false,'pass'],['4.9','','',false,'pending']]){
  const b=project(n=>Object.assign(n.review.values,{permeateConductivity:value,permeateConductivitySource:basis,bom48Model:choice}));
  const rule=b.selectionReview.checks.find(c=>c.id==='flowmeter-type'),m=b.entries.find(c=>c.key==='cost-48');
  assert.equal(rule.status,status,choice);
  assert.equal(/排除电磁型|禁用电磁型/.test(m.costSpec),forbidden,choice);
  assert.equal(/排除电磁型|禁用电磁型/.test(m.model),forbidden,choice);
  if(status==='conflict')assert(m.costSpec.includes('冲突'));
 }
});
