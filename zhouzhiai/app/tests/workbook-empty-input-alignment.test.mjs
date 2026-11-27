import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';import ExcelJS from 'exceljs';
import {makeWorkbook} from '../server/preview-workbook.mjs';import {editWorkbookStructure} from '../server/office-workbook-edit.mjs';
test('助手新表的明确数值空白格补值后保持数值对齐，未知标记、文本、默认和工程样式保持原状',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-empty-input-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const columns=[{label:'需求',kind:'number'},{label:'每箱件数',kind:'number'},{label:'单价',kind:'currency'},{label:'折扣',kind:'percentage'},{label:'日期',kind:'date'},{label:'编号',kind:'text'},{label:'自动',kind:'auto'}],rows=[[240,null,null,null,null,'0024',null],[0,'待确认','未提供','—',null,null,null]],plan={sheets:[{name:'预算',columns,rows}]};
 for(const [name,options] of [['assistant',{adaptiveLayout:true}],['default',{}],['engineering',{engineering:true,adaptiveLayout:true}]]){
  const source=path.join(dir,name+'.xlsx'),target=path.join(dir,name+'-filled.xlsx');await makeWorkbook('合成预算','',[],[],source,{plan,...options});const bytes=await fs.readFile(source),wb=new ExcelJS.Workbook();await wb.xlsx.readFile(source);const s=wb.worksheets[0],row=name==='engineering'?2:5;
  for(const col of [2,3,4])assert.equal(s.getCell(row,col).alignment.horizontal,name==='assistant'?'right':'left',name+': blank numeric '+col);
  assert.equal(s.getCell(row,5).alignment.horizontal,name==='assistant'?'center':'left');assert.equal(s.getCell(row,6).value,'0024');assert.equal(s.getCell(row,6).alignment.horizontal,'left');assert.equal(s.getCell(row,7).alignment.horizontal,'left');assert.equal(s.getCell(row+1,2).alignment.horizontal,'left');assert.equal(s.getCell(row+1,2).value,'待确认');assert.equal(s.getCell(row+1,1).value,0);
  await editWorkbookStructure(source,target,{fingerprint:createHash('sha256').update(bytes).digest('hex'),operations:[{action:'writeRange',sheet:'预算',startCell:'B'+row,rows:[[24]],formulas:[],templateRow:row}]});const filled=new ExcelJS.Workbook();await filled.xlsx.readFile(target);assert.equal(filled.worksheets[0].getCell(row,2).value,24);assert.deepEqual(filled.worksheets[0].getCell(row,2).alignment,s.getCell(row,2).alignment);assert.deepEqual(await fs.readFile(source),bytes);
 }
});
