import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import ExcelJS from 'exceljs';
import {safeOfficeFormula} from '../server/office-formula.mjs';
import {workbookSheets,makeWorkbook} from '../server/preview-workbook.mjs';import {verifyOfficeContent} from '../server/office-content.mjs';import {matchesOutputSchema} from '../server/preview-result.mjs';import {workbookSchema} from '../server/preview-design-schema.mjs';
const plan={sheets:[{name:'明细',columns:[{label:'名称',kind:'text'},{label:'数量',kind:'number'},{label:'单价（元）',kind:'currency'},{label:'小计（元）',kind:'currency'}],rows:[['A',2,1200,{formula:'B5*C5'}],['B',3,800,{formula:'B6*C6'}],['合计',null,null,{formula:'SUM(D5:D6)'}]]}]};
test('generated workbook preserves a long title and wrapped notes without relying on cell overflow',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-note-layout-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'notes.xlsx'),title='虚构项目预算核对与采购说明',body='金额单位：元。数据为用户提供的虚构测试数据；独立计算核对总额为5,300元。';
 await makeWorkbook(title,body,['名称','数量','单价','小计','总额'],[['A',2,1200,2400,null]],file);
 const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file);const s=wb.worksheets[0];
 assert.equal(s.getCell('A2').value,title);assert.equal(s.getCell('E2').master.address,'A2');
 assert.equal(s.getCell('A5').value,'A');assert.equal(s.getCell('D5').value,2400);
 let note; s.eachRow(row=>row.eachCell(c=>{if(typeof c.value==='string'&&c.value.replace(/\n/g,'')===body)note=c;}));assert.ok(note);assert.equal(note.alignment.vertical,'top');assert.ok(note._row.height>=50);assert.ok(note.value.split('\n').every(line=>!/^\s*[，。；：！？、）】》]/.test(line)));assert.equal((await verifyOfficeContent(file,{format:'xlsx',title,body,columns:['名称','数量','单价','小计','总额'],rows:[['A',2,1200,2400,null]]})).contentVerified,true);note.value=note.value.replace('虚构','真实');await wb.xlsx.writeFile(file);await assert.rejects(verifyOfficeContent(file,{format:'xlsx',title,body,columns:['名称','数量','单价','小计','总额'],rows:[['A',2,1200,2400,null]]}),/内容/);
});
test('new workbook schema supports explicit numeric formulas without treating formula-like text as executable',()=>{
 assert.equal(matchesOutputSchema(plan,workbookSchema),true);
 const sheets=workbookSheets([],[],[],plan);assert.equal(sheets[0].rows[0][3].formula,'B5*C5');
 const literal=structuredClone(plan);literal.sheets[0].rows[0][0]='=B5*C5';assert.equal(workbookSheets([],[],[],literal)[0].rows[0][0],'=B5*C5');
 const wrong=structuredClone(plan);wrong.sheets[0].rows[0][0]={formula:'B5*C5'};assert.throws(()=>workbookSheets([],[],[],wrong),/公式须/);
 const raw=structuredClone(plan);raw.sheets[0].rows[0][3]='=B5*C5';assert.throws(()=>workbookSheets([],[],[],raw),/数值列/);
});
test('formula delivery requires exact formulas and computed numeric caches, rather than accepting a blank or changed workbook',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-formula-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'book.xlsx'),wb=new ExcelJS.Workbook(),s=wb.addWorksheet('明细');s.getCell('A2').value='预算';
 s.getRow(4).values=plan.sheets[0].columns.map(c=>c.label);
 for(const [i,row] of plan.sheets[0].rows.entries())for(const [j,value] of row.entries())s.getCell(i+5,j+1).value=value;
 await wb.xlsx.writeFile(file);const options={format:'xlsx',title:'预算',body:'',workbook:plan};
 await assert.rejects(verifyOfficeContent(file,options),/内容/);
 for(const [address,result] of [['D5',2400],['D6',2400],['D7',4800]])s.getCell(address).value={formula:s.getCell(address).value.formula,result};
 await wb.xlsx.writeFile(file);assert.equal((await verifyOfficeContent(file,options)).contentVerified,true);
 s.getCell('D7').value={formula:'SUM(B5:B6)',result:5};await wb.xlsx.writeFile(file);await assert.rejects(verifyOfficeContent(file,options),/内容/);
});
test('dangerous formulas fail before file creation or recalculation',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-formula-boundary-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const formula of ['WEBSERVICE("https://example.com")',"'file:///etc/passwd'!A1","'../other.xlsx'!A1","'C:/private/data.xlsx'!A1",'DDE("cmd","x","y")']){
  const p=structuredClone(plan);p.sheets[0].rows[0][3]={formula};const target=path.join(dir,'blocked.xlsx');
  await assert.rejects(makeWorkbook('预算','',[],[],target,{plan:p}),/不支持外部/);assert.equal(fs.existsSync(target),false);
 }
});

test('invalid workbook planning is repaired once before audit or file creation; repeated invalid plans cannot deliver',async()=>{
 const {createAssistant}=await import('../server/preview-assistant.mjs');
 for(const repairSucceeds of [true,false]){
  const session={id:'planning-'+repairSucceeds,interactionMode:'work',messages:[],files:[]},db={sessions:[session],jobs:[]};let analyses=0,artifacts=0,audits=0;
  const good={answer:'已生成。',files:[{title:'预算',format:'xlsx',body:'',columns:[],rows:[],workbook:plan}]},bad=structuredClone(good);bad.files[0].workbook.sheets[0].rows.unshift(plan.sheets[0].columns.map(c=>c.label));
  const assistant=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,askAI:async(_id,text,schema)=>{
   if(schema.properties.ready){audits++;assert.equal(analyses,2);return{ready:true,checks:[{id:'request',status:'passed',reason:'结构与数据已核对'}]};}
   analyses++;if(analyses===2)assert.match(text,/rows只包含业务数据/);
   return analyses===1||!repairSucceeds?bad:good;
  },artifact:async(_t,_f,_b,_c,_r,_s,_p,_a,o)=>{artifacts++;assert.equal(analyses,2);o.onContentVerified({contentVerified:true});return{id:o.artifactId,name:'预算.xlsx'};}});
  await assistant.submit(session.id,{message:'制作Excel测试文件，不联网，不生图'});
  for(let i=0;i<150&&!['completed','failed'].includes(db.jobs[0].status);i++)await new Promise(r=>setImmediate(r));
  assert.equal(analyses,2);
  if(repairSucceeds){assert.equal(db.jobs[0].status,'completed');assert.equal(artifacts,1);assert.equal(audits,1);}
  else{assert.equal(db.jobs[0].status,'failed');assert.equal(db.jobs[0].errorCode,'OUTPUT_PLAN_INVALID');assert.equal(artifacts,0);assert.equal(audits,0);}
 }
});

test('formula path guards preserve ordinary division and literal slash text',()=>{
 assert.equal(safeOfficeFormula('A1/2'),'A1/2');
 assert.equal(safeOfficeFormula('SUBSTITUTE(A1,"/","-")'),'SUBSTITUTE(A1,"/","-")');
 assert.throws(()=>safeOfficeFormula("'/etc/data.xlsx'!A1"),/不支持外部/);
});
