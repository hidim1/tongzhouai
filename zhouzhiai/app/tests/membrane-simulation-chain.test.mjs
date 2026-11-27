import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {flowFormulaValue} from '../server/membrane-flow-formula.mjs';
test('分组物料衡算保留本组负差；下一组不沿用无效流量；零流量有效',async()=>{
 const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-project-equipment.json',import.meta.url)));
 Object.assign(draft.processRoutes.nodes[0].review.values,{simFeed0:'2',simArea0:'100',simFlux0:'50',simArea1:'100',simDiscounted1:'40',simWater1:'0',simArea2:'100',simDiscounted2:'20',simWater2:'1'});
 const scale=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url));
 const {bytes}=await fillStepOneTemplate(scale,draft,'scale',{originalSheetsOnly:true});
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes);const s=wb.worksheets[0],v=cell=>flowFormulaValue(s,cell);
 assert.equal(v('V34'),-3);for(const x of ['R35','V35','R36','V36'])assert.equal(v(x),null,x);
 s.getCell('R34').value=5;assert.equal(v('R35'),0);
 s.getCell('AA35').value=-1;assert.equal(v('R35'),null);
 s.getCell('S34').value=-100;assert.equal(v('U34'),null);
 s.getCell('S34').value=100;s.getCell('T34').value=-50;assert.equal(v('U34'),null);
 s.getCell('T34').value=null;assert.equal(v('R35'),null);
});
