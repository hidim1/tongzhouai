import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import ExcelJS from 'exceljs';
import {makeWorkbook} from '../server/preview-workbook.mjs';import {verifyOfficeContent} from '../server/office-content.mjs';
import {officePackage} from '../server/office-package.mjs';
test('助手宽表保留字号与单元格，分列打印并重复前两列，标题说明不跨完整表宽',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-wide-print-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'wide.xlsx'),columns=Array.from({length:18},(_,i)=>'Column '+(i+1)),rows=[['0007','Synthetic',...Array(14).fill(0),'Known status','Source '.repeat(20)],['0041','Unknown',...Array(14).fill(null),'Missing quantity','Source '.repeat(20)]],body='保留未知数量、明确零和来源位置。'.repeat(12);
 await makeWorkbook('宽表核对',body,columns,rows,file,{adaptiveLayout:true});const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file);const s=wb.worksheets[0];assert.equal((await verifyOfficeContent(file,{format:'xlsx',title:'宽表核对',body,columns,rows})).contentVerified,true);
 assert.equal(s.pageSetup.fitToPage,false);assert.equal(s.pageSetup.scale,100);assert.equal(s.pageSetup.paperSize,8);assert.equal(s.pageSetup.orientation,'landscape');assert.equal(s.pageSetup.printTitlesColumn,'A:B');assert.equal(s.pageSetup.printTitlesRow,'4:4');assert.equal(s.getCell('A5').value,'0007');assert.equal(s.getCell('C5').value,0);assert.equal(s.getCell('C6').value,null);assert.equal(s.getCell('C5').font.size,11);assert.equal(s.getCell('C5').alignment.shrinkToFit,undefined);
 const merges=s.model.merges;assert.ok(!merges.includes('A2:R2'));assert.ok(merges.every(range=>!range.endsWith(':R'+range.match(/\d+$/)[0])));assert.match(s.pageSetup.printArea,/R/);
 assert.equal(s.pageSetup.printArea,'A4:R10');assert.match(s.headerFooter.oddHeader,/宽表核对/);assert.equal(s.getCell('A10').value,null);assert.ok(s.getCell('C10').value.includes('保留未知数量'));assert.ok(merges.some(range=>range.startsWith('C10:')));
 const zip=await officePackage(file),xml=await zip.file('xl/workbook.xml').async('string');assert.ok(xml.includes('!$A$4:$R$10'));assert.equal((xml.match(/name="_xlnm.Print_Area"/g)||[]).length,1);
 s.getCell('C10').value='说明被截断';const tampered=path.join(dir,'tampered.xlsx');await wb.xlsx.writeFile(tampered);await assert.rejects(verifyOfficeContent(tampered,{format:'xlsx',title:'宽表核对',body,columns,rows}),{code:'OFFICE_CONTENT_FAILED'});
});
test('普通窄表、默认与工程生成维持原有单页宽打印规则',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-wide-scope-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const [name,count,options] of [['narrow',6,{adaptiveLayout:true}],['default',18,{}],['engineering',18,{engineering:true,adaptiveLayout:true}]]){
  const file=path.join(dir,name+'.xlsx');await makeWorkbook('范围', '',Array.from({length:count},(_,i)=>'C'+i),[Array(count).fill('原文')],file,options);const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file);assert.equal(wb.worksheets[0].pageSetup.fitToPage,true,name);assert.equal(wb.worksheets[0].pageSetup.fitToWidth,1,name);assert.equal(wb.worksheets[0].pageSetup.printTitlesColumn,undefined,name);
 }
});
