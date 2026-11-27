import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {flowFormulaValue} from '../server/membrane-flow-formula.mjs';

const fixture = new URL('../../../2330-切换与清空依据/input.json', import.meta.url);
const template = fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx', import.meta.url));
async function generate(basis, recovery) {
 const draft = JSON.parse(fs.readFileSync(fixture));
 const node = draft.processRoutes.nodes[0];
 node.values.C12 = recovery;
 node.review.values.designBasis = basis;
 const {bytes} = await fillStepOneTemplate(template, draft, 'scale', {originalSheetsOnly:true});
 const workbook = new ExcelJS.Workbook();
 await workbook.xlsx.load(bytes);
 return {bytes, sheet: workbook.getWorksheet('规模计算表')};
}
test('回收率清空时产液、浓液、面积和建议壳数同时留空，保留选用的膜壳',async()=>{
 const {sheet,bytes} = await generate('回收率','');
 if(process.env.CHECK_XLSX) fs.writeFileSync(process.env.CHECK_XLSX,bytes);
 for(const address of ['C45','C42','F44','F45','J37','J41']) {
  assert.ok(sheet.getCell(address).formula?.includes('COUNT('),address);
  assert.equal(flowFormulaValue(sheet,address),null,address);
 }
 assert.equal(flowFormulaValue(sheet,'J40'),444);
 for(const [percent,permeate,area] of [[0,0,0],[75,90,375],[100,120,500]]) {
  sheet.getCell('C41').value=percent;
  assert.equal(flowFormulaValue(sheet,'C45'),permeate);
  assert.equal(flowFormulaValue(sheet,'C42'),120-permeate);
  assert.equal(flowFormulaValue(sheet,'F44'),area);
 }
 for(const percent of [-1,101]) {
  sheet.getCell('C41').value=percent;
  assert.equal(flowFormulaValue(sheet,'F44'),null);
 }
 sheet.getCell('C41').value=75;
 for(const cell of ['F36','C40','F40']) {
  const saved=sheet.getCell(cell).value;
  sheet.getCell(cell).value=0;
  assert.equal(flowFormulaValue(sheet,'F45'),null,cell);
  sheet.getCell(cell).value=saved;
 }
});
test('浓缩倍率仍可独立生成建议壳数与富裕面积',async()=>{
 const {sheet}=await generate('浓缩倍率','');
 assert.equal(flowFormulaValue(sheet,'F44'),null);
 assert.equal(flowFormulaValue(sheet,'J37'),4);
 assert.equal(flowFormulaValue(sheet,'J41'),-56);
});
