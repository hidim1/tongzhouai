import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {derivePiping} from '../shared/membrane-piping.mjs';
import {buildProjectEquipment} from '../server/membrane-project-equipment.mjs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-project-equipment.json',import.meta.url)));
const review=draft.processRoutes.nodes[0].review.values;
const pipe={id:'P001',link:'membrane-in',size:'DN100',pressure:'PN40',material:'316L',length:'12.5',flanges:'8',clampRule:'shells-x4',source:'软件验证用例',owner:'我方'};
const calc=(p={},r={},extra=[])=>derivePiping({pipes:[{...pipe,...p},...extra],interfaces:[]},{...review,...r}).pipes;
test('整组计量只适用于内循环，拒绝越界壳支路和冲突排列',()=>{
 for(const link of ['membrane-in','loop-return','feedHeader__shell5','shell0__retHeader'])assert.equal(calc({link})[0].clampQuantity,24);
 for(const link of ['feed-in','cip-in','product-out','shell0__perHeader','feedHeader__shell6'])assert.equal(calc({link})[0].clampQuantity,null);
 for(const r of [{shells:8},{groupsB:1},{shellsB:2},{groupsA:2},{shellsA:0},{loopGroups:2}])assert.equal(calc({},r)[0].clampQuantity,null);
});
test('手填值保留，冲突及可能重复时暂停整组计量，不影响法兰、管长和无关支路',()=>{
 const p=calc({clamps:'16'})[0];
 assert.deepEqual([p.clamps,p.clampQuantity,p.quantity,p.flangeQuantity],['16',null,12.5,8]);
 assert.match(p.pending.join(''),/手填卡箍/);
 assert.equal(calc({clamps:'24'})[0].clampQuantity,24);
 const manual={...pipe,id:'P002',link:'loop-return',clamps:'5',clampRule:'manual'};
 assert.deepEqual(calc({},{},[manual]).map(p=>p.clampQuantity),[null,5]);
 assert.deepEqual(calc({},{},[{...manual,link:'product-out'}]).map(p=>p.clampQuantity),[24,5]);
 assert.equal(calc({...manual,clamps:'0'})[0].clampQuantity,0);
});
test('实际模板与设备明细一致，冲突时撤销整组卡箍公式和图纸用量，手填可恢复',async()=>{
 const template=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url));
 for(const [edit,expected] of [[{},24],[{clamps:'16'},null],[{clamps:'16',clampRule:'manual'},16]]){
  const d=structuredClone(draft),n=d.processRoutes.nodes[0];
  n.review.values.pipeDetails=JSON.stringify({pipes:[{...pipe,...edit}],interfaces:[]});
  (n.review.sections??={}).pipeDetails=true;
  const ledger=buildProjectEquipment(d,n);
  assert.equal(ledger.parts.find(p=>p.id==='piping-CP-P001')?.measure??null,expected);
  const w=new ExcelJS.Workbook();await w.xlsx.load((await fillStepOneTemplate(template,d,'scale',{originalSheetsOnly:true})).bytes);
  assert.equal(w.worksheets.length,5);
  const c=w.getWorksheet('规模计算表').getCell('N100');
  if(expected===24)assert.match(c.formula,/\$J\$97\*4/);
  else assert.equal(c.value,expected??'待确认');
 }
});
