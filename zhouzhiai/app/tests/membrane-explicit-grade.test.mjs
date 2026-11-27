import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import JSZip from 'jszip';import ExcelJS from 'exceljs';
import {buildProjectEquipment} from '../server/membrane-project-equipment.mjs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {readProjectPackage} from '../server/membrane-ledger-package.mjs';
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/auto-pipe-120m3.json',import.meta.url)));
const run=label=>{const d=structuredClone(fixture),n=d.processRoutes.nodes[0];n.values.F25='其他';n.notes={...n.notes,F25:label};return{d,n,l:buildProjectEquipment(d,n)};};
test('explicit duplex and stainless grade labels in module notes reach wetted valves/instruments without a new material choice',()=>{
 for(const [label,expected]of [['双相钢2205','2205'],['双相不锈钢2507','2507'],['双相钢 2205','2205'],['不锈钢316L','316L'],['SUS316L','316L'],['SS 316L','316L']]){const {n,l}=run(label);for(const id of ['perCheck','perProduct','perCip','perFIT']){const e=l.entries.find(e=>e.partIds.includes(id));assert.equal(e.material,expected,label+'/'+id);assert.equal(e.engineeringSelected,false);assert.match(e.materialScope,/接液/);}assert.equal(n.notes.F25,label);assert.equal(l.entries.find(e=>e.partIds.includes('memInPI')).material,'316L');}
});
test('a pending or ambiguous material, conflicting class or malformed grade is never normalized into a selected grade',()=>{
 for(const label of ['双相钢','双相钢2205或2507','双相钢2205待确认','双相钢22050','双相钢316L','不锈钢UPVC','SUS316Ti','SS1316L','不锈钢316L（待定）']){const{l}=run(label);for(const id of ['perCheck','perFIT'])assert.equal(l.entries.find(e=>e.partIds.includes(id)).material,'',label+'/'+id);}
});
test('the two original templates preserve explicit note input, grade output and original sheet set',async()=>{
 const {d,n}=run('双相钢2205');for(const kind of ['proposal','scale']){const source=fs.readFileSync(new URL('../server/templates/membrane-step-one/'+kind+'.xlsx',import.meta.url)),out=await fillStepOneTemplate(source,d,kind,{originalSheetsOnly:true}),z=await JSZip.loadAsync(out.bytes),l=await readProjectPackage(z),wb=new ExcelJS.Workbook();await wb.xlsx.load(out.bytes);assert.equal(wb.worksheets.length,kind==='scale'?5:2);assert.equal(n.notes.F25,'双相钢2205');for(const id of ['perCheck','perFIT']){const e=l.entries.find(e=>e.partIds.includes(id));assert.equal(e.material,'2205');if(kind==='scale')assert.equal(wb.getWorksheet('成本核算表').getCell('C'+e.row).text,'2205');}}
});
