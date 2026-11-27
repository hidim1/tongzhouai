import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import ExcelJS from 'exceljs';
import {makeWorkbook} from '../server/preview-workbook.mjs';import {verifyOfficeContent} from '../server/office-content.mjs';
test('新建工作表按全角标点留足列宽，原文零值与文本编号不改写，默认及工程调用保持原规则',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-cell-layout-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const title='合成核价',columns=['编号','状态','普通文本','数量'],rows=[['001','已提供（零单价）','ASCII',0],['002','待确认','ASCII',null]],sheets={};
 for(const [name,options] of [['default',{}],['assistant',{adaptiveLayout:true}],['engineering',{engineering:true}]]){
  const file=path.join(dir,name+'.xlsx');await makeWorkbook(title,'',columns,rows,file,options);const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file);const s=wb.worksheets[0];sheets[name]=s;const first=name==='engineering'?2:5;
  assert.equal(s.getCell(first,1).value,'001');assert.equal(s.getCell(first,2).value,rows[0][1]);assert.equal(s.getCell(first,4).value,0);assert.equal(s.getCell(first+1,4).value,null);assert.equal(s.getCell(first,2).font.size,11);assert.equal(s.getCell(first,2).alignment.wrapText,true);assert.equal(s.getCell(first,2).alignment.shrinkToFit,undefined);
  if(name!=='engineering')assert.equal((await verifyOfficeContent(file,{format:'xlsx',title,columns,rows})).contentVerified,true);
 }
 assert.ok(sheets.assistant.getColumn(2).width>sheets.default.getColumn(2).width,'全角括号不能仍按半角估宽');assert.equal(sheets.default.getColumn(2).width,16);assert.equal(sheets.engineering.getColumn(2).width,16);assert.equal(sheets.assistant.getColumn(3).width,sheets.default.getColumn(3).width,'不改变普通ASCII列');assert.equal(sheets.assistant.getCell('B5').value,sheets.default.getCell('B5').value);
});
test('可读布局列宽有上限时，全角长文仍保留并分配多行高度，显式换行不丢失',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-cell-long-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'long.xlsx'),title='合成记录',text='已提供（零单价），请复核【适用条件】。\n未提供《更换周期》，保留未知。',columns=['状态'],rows=[[text]];
 await makeWorkbook(title,'',columns,rows,file,{adaptiveLayout:true,readableLayout:true});const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file);const s=wb.worksheets[0];assert.ok(s.getColumn(1).width<=18);assert.equal(s.getCell('A5').value,text);assert.ok(s.getRow(5).height>=100,'长文本不能被锁成单行');assert.equal(s.getCell('A5').font.size,12);assert.equal(s.getCell('A5').alignment.shrinkToFit,undefined);assert.equal((await verifyOfficeContent(file,{format:'xlsx',title,columns,rows})).contentVerified,true);
});
test('宽英文字符和超长单词按真实字体预留多行，不改变原始文本、字号和已有默认布局',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-wide-glyphs-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const text='MWMMMMWMMMMWMMMMWMMMMWMMMM '.repeat(8)+'原始条件不得省略 END-A',found={};
 for(const [name,options] of [['assistant',{adaptiveLayout:true}],['legacy',{}]]){
  const file=path.join(dir,name+'.xlsx');await makeWorkbook('合成换行','',['Description'],[[text]],file,options);const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file);const s=wb.worksheets[0];found[name]=s;
  assert.equal(s.getCell('A5').value,text);assert.equal(s.getCell('A5').font.size,11);assert.equal(s.getCell('A5').alignment.shrinkToFit,undefined);assert.equal((await verifyOfficeContent(file,{format:'xlsx',title:'合成换行',columns:['Description'],rows:[[text]]})).contentVerified,true);
 }
 assert.equal(found.assistant.getColumn(1).width,54);assert.equal(found.legacy.getColumn(1).width,50);assert.ok(found.assistant.getRow(5).height>=260);assert.ok(found.legacy.getRow(5).height<130);
});
