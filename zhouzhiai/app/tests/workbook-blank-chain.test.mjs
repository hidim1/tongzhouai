import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import ExcelJS from 'exceljs';import JSZip from 'jszip';
import {verifyOfficeContent} from '../server/office-content.mjs';import {formulaProvesBlank} from '../server/office-formula-blank.mjs';
test('数量空值沿可计数量和换算公式传递，OR缺项保护只接受已证明的真实空串缓存',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-blank-chain-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'chain.xlsx'),wb=new ExcelJS.Workbook(),s=wb.addWorksheet('明细'),p={sheets:[{name:'明细',columns:['原始','扣除','可计','系数','统一','订购','差额','单价','金额'].map((label,i)=>({label,kind:i===7||i===8?'currency':'number'})),rows:[]}]};s.getCell('A2').value='空值链';s.getRow(4).values=p.sheets[0].columns.map(c=>c.label);
 for(const [i,[raw,excluded,factor,order,price,eligible,delta,amount]] of [[3,1,1,4,30,2,-2,60],[null,null,1,2,null,'','',''],[0,0,1,0,3,0,0,0]].entries()){
  const n=5+i,row=[raw,excluded,{formula:`IF(A${n}="","",A${n}-B${n})`},factor,{formula:`IF(C${n}="","",C${n}*D${n})`},order,{formula:`IF(OR(F${n}="",E${n}=""),"",E${n}-F${n})`},price,{formula:`IF(OR(G${n}="",H${n}=""),"",MAX(0,-G${n})*H${n})`}];p.sheets[0].rows.push(row);s.getRow(n).values=row.map((v,j)=>v?.formula?{...v,...((j===2||j===4?eligible:j===6?delta:amount)===''?{}:{result:j===2||j===4?eligible:j===6?delta:amount})}:v);
 }
 await wb.xlsx.writeFile(file);const zip=await JSZip.loadAsync(await fs.readFile(file)),part='xl/worksheets/sheet1.xml';let xml=await zip.file(part).async('string');
 for(const address of ['C6','E6','G6','I6'])xml=xml.replace(new RegExp(`<c\\b[^>]*r="${address}"[^>]*>([\\s\\S]*?)</c>`),(_m,body)=>`<c r="${address}" t="str">${body.replace(/<v>[\s\S]*?<\/v>/g,'')}<v></v></c>`);
 zip.file(part,xml);const valid=await zip.generateAsync({type:'nodebuffer'});await fs.writeFile(file,valid);const options={format:'xlsx',title:'空值链',workbook:p};assert.equal((await verifyOfficeContent(file,options)).guardedBlankFormulaCells,4);
 async function tamper(address,attrs,cache){const z=await JSZip.loadAsync(valid);z.file(part,xml.replace(new RegExp(`<c\\b[^>]*r="${address}"[^>]*>([\\s\\S]*?)</c>`),(_m,body)=>`<c r="${address}" ${attrs}>${body.replace(/<v>[\s\S]*?<\/v>/g,'')}${cache}</c>`));await fs.writeFile(file,await z.generateAsync({type:'nodebuffer'}));}
 for(const address of ['C6','E6','G6','I6'])for(const [attrs,cache] of [['t="n"','<v>0</v>'],['t="str"',''],['t="e"','<v>#VALUE!</v>'],['t="str"','<v>待确认</v>']]){await tamper(address,attrs,cache);await assert.rejects(verifyOfficeContent(file,options),{code:'OFFICE_CONTENT_FAILED'});}
 for(const address of ['C7','E7','G7','I7']){await tamper(address,'t="str"','<v></v>');await assert.rejects(verifyOfficeContent(file,options),{code:'OFFICE_CONTENT_FAILED'});}
});
test('空值证明不依赖数值缓存，不以未知条件或循环推定空串',()=>{
 const cells=new Map([['A1',null],['B1',2],['C1',{formula:'IF(A1="","",A1)'}],['D1',{formula:'IF(D1="","",1)'}]]);
 assert.equal(formulaProvesBlank('IF(C1="","",C1*8)',cells),true);assert.equal(formulaProvesBlank('IF(OR(B1="",C1=""),"",B1-C1)',cells),true);
 for(const f of ['IF(OR(A1="",Z1=""),"",1)','IF(OR(A1="",D1=""),"",1)','IF(AND(ISNUMBER(A1),ISNUMBER(Z1)),1,"")','IF(OR(A1="",UNSUPPORTED(B1)),"",1)','IF(D1="","",1)'])assert.equal(formulaProvesBlank(f,cells),false,f);
});
