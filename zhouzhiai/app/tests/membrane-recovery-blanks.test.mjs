import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {flowFormulaValue} from '../server/membrane-flow-formula.mjs';

const fixture = new URL('./fixtures/membrane-project-equipment.json', import.meta.url);
const template = fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx', import.meta.url));
async function generate(basis, recovery) {
 const draft = JSON.parse(fs.readFileSync(fixture));
 const node = draft.processRoutes.nodes[0];
 // Keep the original 120 m³ boundary case reproducible outside the author's local QA directory.
 Object.assign(node.values,{C10:'120',C11:'10',F7:'24',F11:'37',concentrationFactor:'5',C15:'24'});
 Object.assign(node.review.values,{cores:'4',shells:'3',shellsA:'3',pump3Flow:'48'});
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
test('同表备注标明核算依据与所需面积，两条计算独立，修改通量后同步更新',async()=>{
 for(const basis of ['浓缩倍率','回收率']){
  const {sheet}=await generate(basis,'75');
  const factor=basis==='浓缩倍率';
  assert.equal(sheet.getCell('K37').value,factor?'浓缩倍率 5倍':'回收率');
  assert.equal(flowFormulaValue(sheet,'F44'),375);
  assert.equal(flowFormulaValue(sheet,'K39'),factor?500:375);
  assert.equal(flowFormulaValue(sheet,'K41'),(factor?500:375)/37);
  assert.equal(flowFormulaValue(sheet,'J41'),444-flowFormulaValue(sheet,'K39'));
  sheet.getCell('F36').value=48;
  assert.equal(flowFormulaValue(sheet,'K39'),factor?250:187.5);
  sheet.getCell('C41').value=null;
  assert.equal(flowFormulaValue(sheet,'K39'),factor?250:null);
  assert.equal(flowFormulaValue(sheet,'K41'),factor?250/37:null);
 }
});
test('原备注已有内容时整组保留，不挤占备注或新增工作表',async()=>{
 const {default:JSZip}=await import('jszip');
 const zip=await JSZip.loadAsync(template),file='xl/worksheets/sheet1.xml';
 const xml=await zip.file(file).async('string');
 const updated=xml.replace(/<c r="K38" s="(\d+)"\/>/,'<c r="K38" s="$1" t="inlineStr"><is><t>工程师保留说明</t></is></c>');
 assert.notEqual(updated,xml);zip.file(file,updated);
 const draft=JSON.parse(fs.readFileSync(fixture));draft.processRoutes.nodes[0].review.values.designBasis='回收率';
 const {bytes}=await fillStepOneTemplate(await zip.generateAsync({type:'nodebuffer'}),draft,'scale',{originalSheetsOnly:true});
 const w=new ExcelJS.Workbook();await w.xlsx.load(bytes);
 assert.equal(w.worksheets.length,5);
 const sheet=w.getWorksheet('规模计算表');
 assert.equal(sheet.getCell('K38').value,'工程师保留说明');
 assert.equal(sheet.getCell('K36').value,null);
 assert.equal(sheet.getCell('K39').value,null);
});
