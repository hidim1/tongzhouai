import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {flowFormulaValue} from '../server/membrane-flow-formula.mjs';
import {knownPipeDesign} from '../shared/membrane-known-rules.mjs';
const load=p=>fs.readFileSync(new URL(p,import.meta.url));
const template=load('../server/templates/membrane-step-one/scale.xlsx');
async function output(q,p){
 const d=JSON.parse(load('./fixtures/membrane-selected-filter-export-project.json')).stepOne.draft,n=d.processRoutes.nodes[0];
 Object.assign(n.review.values,{cipFlow:String(p),cipWaterFlux:'50',cipPermeateFlow:String(q)});
 const {bytes,projectEquipment:g}=await fillStepOneTemplate(template,d,'scale',{nodeId:n.id,originalSheetsOnly:true});
 const w=new ExcelJS.Workbook();await w.xlsx.load(bytes);assert.equal(w.worksheets.length,5);
 const s=w.getWorksheet('规模计算表'),v=a=>flowFormulaValue(s,a);
 assert.equal(v('J40'),444);assert.equal(v('Q71'),q);assert.equal(v('P71'),p);
 return {s,v,rows:g.knownRules.pipes.rows.filter(x=>'QR'.includes(x.column))};
}
test('回罐两项工况互相矛盾或无法形成正回流时保留原输入，停选两路口径且无负流速',async()=>{
 for(const [q,p] of [[4,60],[22.2,10],[22.2,22.2],[0,60]]){
  const {s,v,rows}=await output(q,p);
  assert.equal(v('R71'),null);assert.equal(v('Q72'),null);assert.equal(v('R72'),null);
  assert(rows.every(x=>x.status==='invalid'&&x.candidate===null&&x.options.every(y=>y.velocity===null)));
  for(const a of ['Q91','R91'])assert.equal(s.getCell(a).value,'分流待确认');
  s.getCell('P71').value=60;s.getCell('Q71').value=22.2;
  assert.equal(v('R71'),37.8);assert(v('Q72')>0&&v('R72')>0);
 }
});
test('回罐容许一位小数的显示差，修正后仍按同一工况核量',async()=>{
 const {s,v,rows}=await output(22.3,60);
 assert.equal(v('R71'),37.7);assert(rows.every(x=>x.candidate));
 s.getCell('Q71').value=22.4;assert.equal(v('R71'),null);
});
test('纯水设计通量不作独立实测，明确零与缺失保持区分',()=>{
 const d=(r)=>knownPipeDesign({C25:'需要',C9:'停机 CIP',F14:'63',F11:'37'},{shells:'4',cores:'3',cipFlow:'60',...r},'卷式纳滤').rows.filter(x=>'QR'.includes(x.column));
 assert.deepEqual(d({}).map(x=>x.flow),[6.66,53.34]);
 assert.deepEqual(d({cipPermeateFlow:'0'}).map(x=>x.status),['inactive','reference']);
 assert.deepEqual(d({cipPermeateFlow:'4'}).map(x=>x.flow),[4,56]);
 assert.deepEqual(d({cipPermeateFlow:'0',cipWaterFlux:'50'}).map(x=>x.status),['invalid','invalid']);
});
