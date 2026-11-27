import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import ExcelJS from 'exceljs';
import {coilReviewResults,pressureResults,normalizeStepOne,engineeringKey} from '../shared/membrane-step-one.mjs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {exportStepOneFile,analyzeStepOneFile,previewImport,applyImport} from '../server/membrane-step-one-files.mjs';
const id='route-44444444-4444-4444-8444-444444444444';
const node=()=>({id,type:'卷式纳滤',values:{deviceCount:'2',C10:'1280',C11:'24',C12:'75',concentrationFactor:'4',C15:'100',F7:'22.5',F11:'37'},review:{values:{designBasis:'回收率',cores:'4',shells:'13'}}});
const draft=()=>normalizeStepOne({values:{F5:'1',B2:'合成验证',B4:'设计依据联动',F2:'合成工程师'},processRoutes:{nodes:[node()]}});
test('设计依据切换只选择结果，两个输入链独立，缺项不回退',()=>{
 const n=node(),before=structuredClone(n.values),c=pressureResults(n.values);
 assert.equal(coilReviewResults(c,n.review.values).recommendedShells,13);
 n.review.values.designBasis='浓缩倍率';assert.equal(coilReviewResults(c,n.review.values).recommendedShells,14);assert.deepEqual(n.values,before);
 const factorOnly={...before,C12:''};assert.equal(coilReviewResults(pressureResults(factorOnly),n.review.values).recommendedShells,14);
 const missing={...before,C15:''};assert.equal(coilReviewResults(pressureResults(missing),n.review.values).recommendedShells,null);
 assert.equal(coilReviewResults(c,{cores:'4'}).recommendedShells,null);assert.equal(coilReviewResults(c,{cores:'4',designBasis:'未知'}).recommendedShells,null);
 assert.equal(coilReviewResults({F15:1776,F16:48},{cores:'4',designBasis:'回收率'}).recommendedShells,12);
 assert.equal(coilReviewResults({F15:0,F16:0},{cores:'4',designBasis:'回收率'}).recommendedShells,0);
 assert.equal(coilReviewResults(c,{cores:'0',designBasis:'回收率'}).recommendedShells,null);
 assert.equal(coilReviewResults(c,{cores:'2.5',designBasis:'回收率'}).recommendedShells,null);
 const d=draft(),key=engineeringKey(d);d.processRoutes.nodes[0].review.values.designBasis='浓缩倍率';assert.notEqual(engineeringKey(d),key,'Basis changes must invalidate generated documents');
});
test('真实原格式文件保留独立参数、明确所选依据并可再次导入',{timeout:15000},async()=>{
 for(const kind of ['proposal','scale'])for(const basis of ['回收率','浓缩倍率','']){
  const d=draft();d.processRoutes.nodes[0].review.values.designBasis=basis;
  const input=await fs.readFile(new URL('../server/templates/membrane-step-one/'+kind+'.xlsx',import.meta.url));
  const out=await fillStepOneTemplate(input,d,kind),book=new ExcelJS.Workbook();await book.xlsx.load(out.bytes);
  const s=book.getWorksheet('设计依据');assert.equal(s.getCell('B2').value??'',basis);
  assert.equal(s.getCell(kind==='scale'?'B3':'B4').value,kind==='scale'?4:75);
  assert.equal(s.getCell(kind==='scale'?'B4':'B3').formula,`'${book.worksheets[0].name}'!C41`);
  assert(s.getCell('B5').formula.includes('B2="浓缩倍率"'));assert(s.getCell('B5').formula.includes('B2="回收率"'));
  const a=await analyzeStepOneFile(out.bytes,kind);assert.equal(a.records.find(r=>r.key==='C12')?.value,'75');assert.equal(a.records.find(r=>r.key==='concentrationFactor')?.value,'4');
  assert.equal(a.records.find(r=>r.key==='designBasis')?.value??'',basis);
  const preview=previewImport(a,{}, {newType:'卷式纳滤'});const imported=applyImport(a,{}, {newType:'卷式纳滤'},preview.rows.filter(r=>r.valid).map(r=>r.id),true);
  assert.equal(imported.processRoutes.nodes[0].values.C12,'75');assert.equal(imported.processRoutes.nodes[0].values.concentrationFactor,'4');assert.equal(imported.processRoutes.nodes[0].review.values?.designBasis??'',basis);
  if(kind==='scale'){
   const main=book.getWorksheet('规模计算表');assert.equal(main.getCell('C45').formula,'C39*C41/100','Original recovery formula stays independent');
   assert.equal(main.getCell('J37').formula,'IF(AND(COUNT(\'设计依据\'!B6,J36)=2,J36>0),ROUNDUP(\'设计依据\'!B6/J36,0),"")');
   assert.equal(main.getCell('J41').formula,'IF(COUNT(J40,\'设计依据\'!B5)=2,J40-\'设计依据\'!B5,"")');
   const power=book.getWorksheet('电气功率表');assert.equal(power.getCell('D8').formula,'IF(D7="","",D7)');assert.equal(power.getCell('E8').formula,'IF(E7="","",E7)');assert.equal(book.getWorksheet('运行成本分析').getCell('D7').formula,'规模计算表!F34');assert.equal(book.getWorksheet('运行成本分析').getCell('D28').formula,'(D18*D23+D19*D24)*D6/15');
  }
 }
});
test('通用文件导出也遵循所选依据与整数建议，独立参数不丢失',async()=>{
 for(const basis of ['回收率','浓缩倍率']){
  const d=draft();d.processRoutes.nodes[0].review.values.designBasis=basis;const out=await exportStepOneFile(d,'scale'),book=new ExcelJS.Workbook();await book.xlsx.load(out);const review=book.getWorksheet('设计核对');let shells;
  review.eachRow(r=>{if(r.getCell(1).value==='计算膜壳数量')shells=r.getCell(2);});
  assert(shells.formula.includes('ROUNDUP'));assert.equal(shells.result,basis==='回收率'?13:14);
  const a=await analyzeStepOneFile(out,'scale');assert.equal(a.records.find(r=>r.key==='designBasis').value,basis);
 }
});
