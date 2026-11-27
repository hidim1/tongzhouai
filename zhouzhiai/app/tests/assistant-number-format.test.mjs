import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import ExcelJS from 'exceljs';
import {twoDecimalNumbers} from '../server/assistant-number-format.mjs';import {makeWorkbook} from '../server/preview-workbook.mjs';import {verifyOfficeContent} from '../server/office-content.mjs';
test('new-workbook numeric display requires direct instructions, not filenames, quotations, refusals or money-only requests',()=>{
 for(const message of ['按完整精度汇总，显示两位小数','所有数值保留2位小数','数量和金额显示两位小数'])assert(twoDecimalNumbers({message}));
 for(const message of ['不要统一显示两位小数','不需要显示两位小数','金额显示两位小数','请解释“显示两位小数”是什么意思','请读取显示两位小数.xlsx'])assert(!twoDecimalNumbers({message},[{name:'显示两位小数.xlsx'}]),message);
 assert(twoDecimalNumbers({message:'输出核对表',guidance:[{message:'数量显示2位小数'}]}));
});
test('explicit two-decimal number formatting changes display only; quantities, text IDs, unknowns and default behavior remain intact',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-number-format-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const plan={sheets:[{name:'合成',columns:[{label:'编号',kind:'text'},{label:'数量',kind:'number'},{label:'金额',kind:'currency'}],rows:[['0007',2.5,15.625],['0008',0,0],['0009','待确认','待确认']]}]};
 for(const enabled of [false,true]){const file=path.join(dir,String(enabled)+'.xlsx');await makeWorkbook('核对','',[],[],file,{plan,adaptiveLayout:true,twoDecimalNumbers:enabled});const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file);const sheet=wb.worksheets[0];assert.equal(sheet.getCell('A5').value,'0007');assert.equal(sheet.getCell('B5').value,2.5);assert.equal(sheet.getCell('C5').value,15.625);assert.equal(sheet.getCell('B6').value,0);assert.equal(sheet.getCell('B7').value,'待确认');assert.equal(/0\.00/.test(sheet.getCell('B5').numFmt),enabled);assert.match(sheet.getCell('C5').numFmt,/0\.00/);assert((await verifyOfficeContent(file,{format:'xlsx',title:'核对',workbook:plan})).contentVerified);}
});
