import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import ExcelJS from 'exceljs';import JSZip from 'jszip';
import {formulaProvesText} from '../server/office-formula-text.mjs';
import {verifyOfficeContent} from '../server/office-content.mjs';
test('text formula proof selects only literal branches using known planned text, never cached or ambiguous conditions',()=>{
 const p=new Map([['A1','待确认'],['B1','READY'],['C1',0],['D1',{formula:'A1'}],['E1','a"b']]);
 assert.equal(formulaProvesText('IF(A1="待确认","待确认",A1*2)',p),'待确认');
 assert.equal(formulaProvesText('IF($B$1="ready","通过","未通过")',p),'通过');
 assert.equal(formulaProvesText('IF(B1="no","通过","未通过")',p),'未通过');
 assert.equal(formulaProvesText('IF(E1="a""b","含""引号","其他")',p),'含"引号');
 for(const f of ['IF(Z1="待确认","待确认",1)','IF(D1="待确认","待确认",1)','IF(C1="0","待确认",1)','IF(A1="待确认","",1)','IF(OR(A1="待确认",Z1=""),"待确认",1)','IF(A1="待确认",B1,1)','IF(A1="待确认","待确认",1)+1','IF(A1="待确认","待确认",1)junk'])assert.equal(formulaProvesText(f,p),undefined,f);
});
test('saved formula text must equal the independently proven branch; wrong text, zero, missing/error cache, formula or input edits are rejected',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-text-formula-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'text.xlsx'),wb=new ExcelJS.Workbook(),s=wb.addWorksheet('明细');
 const formula='IF(B5="待确认","待确认",B5*C5)',p={sheets:[{name:'明细',columns:[{label:'编号',kind:'text'},{label:'数量',kind:'number'},{label:'单价',kind:'currency'},{label:'金额',kind:'currency'}],rows:[['A-03','待确认',9.99,{formula}]]}]};
 s.getCell('A2').value='核对';s.getRow(4).values=p.sheets[0].columns.map(c=>c.label);s.getRow(5).values=['A-03','待确认',9.99,{formula,result:'待确认'}];await wb.xlsx.writeFile(file);
 const good=await fs.readFile(file),options={format:'xlsx',title:'核对',workbook:p};assert.equal((await verifyOfficeContent(file,options)).contentVerified,true);
 const part='xl/worksheets/sheet1.xml';
 for(const [type,cache] of [['str','<v>其他</v>'],['n','<v>0</v>'],['str','<v></v>'],['str',''],['e','<v>#VALUE!</v>']]){
  const z=await JSZip.loadAsync(good),xml=await z.file(part).async('string');z.file(part,xml.replace(/<c\b[^>]*r="D5"[^>]*>([\s\S]*?)<\/c>/,(_m,body)=>'<c r="D5" t="'+type+'">'+body.replace(/<v>[\s\S]*?<\/v>/g,'')+cache+'</c>'));await fs.writeFile(file,await z.generateAsync({type:'nodebuffer'}));await assert.rejects(verifyOfficeContent(file,options),{code:'OFFICE_CONTENT_FAILED'});
 }
 await fs.writeFile(file,good);
 const changed=structuredClone(p);changed.sheets[0].rows[0][1]='待核对';await assert.rejects(verifyOfficeContent(file,{...options,workbook:changed}),{code:'OFFICE_CONTENT_FAILED'});
 const numeric=structuredClone(p);numeric.sheets[0].rows[0][3]={formula:'B5*C5'};await assert.rejects(verifyOfficeContent(file,{...options,workbook:numeric}),{code:'OFFICE_CONTENT_FAILED'});
});
test('ISNUMBER text branches follow only bounded proven planned text dependencies, never numeric caches or cycles',()=>{
 const p=new Map([['B7','待确认'],['C7','L'],['D7',{formula:'IF(ISNUMBER(B7),IF(C7="mL",B7/1000,B7),"待确认")'}],['X1',{formula:'SUM(A1:A9)'}],['Y1',{formula:'IF(ISNUMBER(Y1),1,"待确认")'}],['Z1',0]]);
 assert.equal(formulaProvesText(p.get('D7').formula,p),'待确认');assert.equal(formulaProvesText('IF(ISNUMBER($D$7),D7*9.99,"待确认")',p),'待确认');
 for(const f of ['IF(ISNUMBER(M1),1,"待确认")','IF(ISNUMBER(X1),1,"待确认")','IF(ISNUMBER(Y1),1,"待确认")','IF(ISNUMBER(Z1),Z1*2,"待确认")','IF(ISNUMBER(B7),1,"")','IF(ISNUMBER(B7),1,D7)','IF(ISNUMBER(B7),1,"待确认")junk','IF(ISNUMBER(Sheet2!B7),1,"待确认")'])assert.equal(formulaProvesText(f,p),undefined,f);
 const chain=new Map([['A1','pending']]);for(let i=2;i<=40;i++)chain.set('A'+i,{formula:'IF(ISNUMBER(A'+(i-1)+'),1,"pending")'});assert.equal(formulaProvesText(chain.get('A40').formula,chain),undefined);
});
test('dependent unknown formulas retain exact planned text and reject cache, formula and source mutations',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-dependent-text-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'dependent.xlsx'),wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet('核对'),conversion='IF(ISNUMBER(B5),IF(C5="mL",B5/1000,B5),"待确认")',amount='IF(ISNUMBER(D5),D5*E5,"待确认")',plan={sheets:[{name:'核对',columns:[{label:'编号',kind:'text'},{label:'原数量',kind:'number'},{label:'单位',kind:'text'},{label:'L',kind:'number'},{label:'单价',kind:'currency'},{label:'金额',kind:'currency'}],rows:[['0009','待确认','L',{formula:conversion},9.99,{formula:amount}]]}]};sheet.getCell('A2').value='合成';sheet.getRow(4).values=plan.sheets[0].columns.map(c=>c.label);sheet.getRow(5).values=['0009','待确认','L',{formula:conversion,result:'待确认'},9.99,{formula:amount,result:'待确认'}];await wb.xlsx.writeFile(file);const good=await fs.readFile(file),options={format:'xlsx',title:'合成',workbook:plan};assert.equal((await verifyOfficeContent(file,options)).contentVerified,true);
 for(const address of ['D5','F5'])for(const [type,cache] of [['str','<v>其他</v>'],['n','<v>0</v>'],['str',''],['e','<v>#VALUE!</v>']]){const z=await JSZip.loadAsync(good),part='xl/worksheets/sheet1.xml',xml=await z.file(part).async('string');z.file(part,xml.replace(new RegExp('<c\\b[^>]*r="'+address+'"[^>]*>([\\s\\S]*?)<\\/c>'),(_m,body)=>'<c r="'+address+'" t="'+type+'">'+body.replace(/<v>[\s\S]*?<\/v>/g,'')+cache+'</c>'));await fs.writeFile(file,await z.generateAsync({type:'nodebuffer'}));await assert.rejects(verifyOfficeContent(file,options),{code:'OFFICE_CONTENT_FAILED'});}
 await fs.writeFile(file,good);const numeric=structuredClone(plan);numeric.sheets[0].rows[0][1]=0;await assert.rejects(verifyOfficeContent(file,{...options,workbook:numeric}),{code:'OFFICE_CONTENT_FAILED'});
});
