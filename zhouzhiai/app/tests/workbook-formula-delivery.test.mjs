import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import ExcelJS from 'exceljs';
import {safeOfficeFormula} from '../server/office-formula.mjs';
import {workbookSheets,makeWorkbook} from '../server/preview-workbook.mjs';import {verifyOfficeContent} from '../server/office-content.mjs';import {matchesOutputSchema} from '../server/preview-result.mjs';import {workbookSchema} from '../server/preview-design-schema.mjs';
import JSZip from 'jszip';
import {formulaProvesBlank} from '../server/office-formula-blank.mjs';
import {extractDocument} from '../server/documents.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';
const plan={sheets:[{name:'明细',columns:[{label:'名称',kind:'text'},{label:'数量',kind:'number'},{label:'单价（元）',kind:'currency'},{label:'小计（元）',kind:'currency'}],rows:[['A',2,1200,{formula:'B5*C5'}],['B',3,800,{formula:'B6*C6'}],['合计',null,null,{formula:'SUM(D5:D6)'}]]}]};
test('空分支证明不依赖缓存，日期和零是数字，未知函数和循环保持未知',()=>{
 const cells=new Map([['A1',0],['B1',new Date('2026-11-08')],['C1','L'],['D1','l'],['E1',null],['F1',{formula:'IF(AND(ISNUMBER(F1)),1,"")'}]]);
 for(const f of ['IF(AND(ISNUMBER(A1)),1,"")','IF(AND(ISNUMBER(B1)),1,"")','IF(AND(C1=D1),1,"")','IF(AND(ISNUMBER(Z1)),1,"")','IF(AND(ISNUMBER(F1)),1,"")','IF(AND(ISNUMBER(E1),UNSUPPORTED(A1)),1,"")','IF(OR(ISNUMBER(E1)),1,"")'])assert.equal(formulaProvesBlank(f,cells),false,f);
 assert.equal(formulaProvesBlank('IF(AND(ISNUMBER($E$1)),1,"")',cells),true);
});
test('数量与单位条件可证明的公式空串保留，零、缺缓存和伪造空串仍拒绝',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-conditional-blank-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'book.xlsx'),wb=new ExcelJS.Workbook(),s=wb.addWorksheet('明细');
 const p={sheets:[{name:'明细',columns:[{label:'订购',kind:'number'},{label:'实收',kind:'number'},{label:'订单单位',kind:'text'},{label:'实收单位',kind:'text'},{label:'差额',kind:'number'},{label:'单价',kind:'currency'},{label:'金额',kind:'currency'}],rows:[]} ]};
 const inputs=[[10,2,'件','件',12.5,-8,100],[2,null,'套','套',null,'',''],[20,2,'L','桶',8,'',''],[0,0,'件','件',3,0,0]];
 s.getCell('A2').value='核对';s.getRow(4).values=p.sheets[0].columns.map(c=>c.label);
 for(const [i,[a,b,c,d,price,delta,amount]] of inputs.entries()){
  const n=i+5,row=[a,b,c,d,{formula:`IF(AND(ISNUMBER(A${n}),ISNUMBER(B${n}),C${n}=D${n}),B${n}-A${n},"")`},price,{formula:`IF(AND(ISNUMBER(E${n}),ISNUMBER(F${n})),MAX(0,-E${n})*F${n},"")`}];p.sheets[0].rows.push(row);s.getRow(n).values=row.map((v,j)=>v?.formula?{...v,...((j===4?delta:amount)===''?{}:{result:j===4?delta:amount})}:v);
 }
 await wb.xlsx.writeFile(file);const zip=await JSZip.loadAsync(fs.readFileSync(file)),part='xl/worksheets/sheet1.xml';let xml=await zip.file(part).async('string');
 for(const address of ['E6','G6','E7','G7'])xml=xml.replace(new RegExp(`<c\\b[^>]*r="${address}"[^>]*>([\\s\\S]*?)</c>`),(_m,body)=>`<c r="${address}" t="str">${body.replace(/<v>[\\s\\S]*?<\/v>/g,'')}<v></v></c>`);
 zip.file(part,xml);const valid=await zip.generateAsync({type:'nodebuffer'});fs.writeFileSync(file,valid);const options={format:'xlsx',title:'核对',workbook:p};assert.equal((await verifyOfficeContent(file,options)).guardedBlankFormulaCells,4);
 async function altered(address,attrs,cache){const z=await JSZip.loadAsync(valid);z.file(part,xml.replace(new RegExp(`<c\\b[^>]*r="${address}"[^>]*>([\\s\\S]*?)</c>`),(_m,body)=>`<c r="${address}" ${attrs}>${body.replace(/<v>[\\s\\S]*?<\/v>/g,'')}${cache}</c>`));fs.writeFileSync(file,await z.generateAsync({type:'nodebuffer'}));}
 for(const address of ['E6','G6','E7','G7'])for(const [attrs,cache] of [['t="n"','<v>0</v>'],['t="str"',''],['t="e"','<v>#VALUE!</v>'],['t="str"','<v>待确认</v>']]){await altered(address,attrs,cache);await assert.rejects(verifyOfficeContent(file,options),/内容/);}
 for(const address of ['E5','G5','E8','G8']){await altered(address,'t="str"','<v></v>');await assert.rejects(verifyOfficeContent(file,options),/内容/);}
 fs.writeFileSync(file,valid);const changed=structuredClone(p);changed.sheets[0].rows[2][3]='L';await assert.rejects(verifyOfficeContent(file,{...options,workbook:changed}),/内容/);
});
test('缺价保护公式只接受可证明的空字符串缓存，零值、无缓存和错误缓存不混淆',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-blank-formula-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'blank.xlsx'),wb=new ExcelJS.Workbook(),s=wb.addWorksheet('明细'),p=structuredClone(plan);p.sheets[0].rows=[['A',2,null,{formula:'IF(C5="","",B5*C5)'}],['B',3,0,{formula:'IF(C6="","",B6*C6)'}]];
 s.getCell('A2').value='缺价';s.getRow(4).values=p.sheets[0].columns.map(c=>c.label);s.getRow(5).values=['A',2,null,{formula:'IF(C5="","",B5*C5)'}];s.getRow(6).values=['B',3,0,{formula:'IF(C6="","",B6*C6)',result:0}];await wb.xlsx.writeFile(file);
 const raw=fs.readFileSync(file),options={format:'xlsx',title:'缺价',workbook:p};await assert.rejects(verifyOfficeContent(file,options),/内容/);
 async function cache(attrs,content){const zip=await JSZip.loadAsync(raw),name='xl/worksheets/sheet1.xml',xml=await zip.file(name).async('string');zip.file(name,xml.replace(/<c\b[^>]*r="D5"[^>]*>[\s\S]*?<\/c>/,'<c r="D5" '+attrs+'><f>IF(C5=&quot;&quot;,&quot;&quot;,B5*C5)</f>'+content+'</c>'));fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));}
 await cache('t="str"','<v></v>');assert.equal((await verifyOfficeContent(file,options)).guardedBlankFormulaCells,1);
 const parsed=await extractDocument(file),cells=parsed.sheets[0].cells;assert.equal(parsed.cellMetadataVersion,3);assert.equal(cells.find(c=>c.address==='D5').value,'');assert.equal(cells.find(c=>c.address==='D5').cacheMissing,false);assert.equal(cells.find(c=>c.address==='D6').value,0);assert.equal(cells.find(c=>c.address==='D6').cacheMissing,false);assert.equal(parsed.sheets[0].rows.find(r=>Object.hasOwn(r,'D6')).D6,'0');
 const historical={id:'legacy',name:'blank.xlsx',path:file,text:'旧缓存误标为缺失',cellMetadataVersion:2},job={id:'cache-refresh',status:'running',message:'核对数据',fileIds:['legacy'],files:[],checkpoint:{}},tools=createAssistantTools({session:{files:[historical],messages:[]},job,extractDocument,save(){}}),read=await tools.execute('zhouzhi_read_file',{id:'legacy',offset:0,limit:12000},'read');assert.equal(read.success,true);assert.match(JSON.parse(read.contentItems[0].text).text,/D6=0/);assert.equal(historical.text,'旧缓存误标为缺失');
 for(const [attrs,v] of [['t="str"',''],['t="n"','<v>0</v>'],['t="e"','<v>#VALUE!</v>'],['t="str"','<v>待确认</v>']]){await cache(attrs,v);await assert.rejects(verifyOfficeContent(file,options),/内容/);}
 await cache('t="str"','<v></v>');const notGuarded=structuredClone(p);notGuarded.sheets[0].rows[0][3]={formula:'B5*C5'};await assert.rejects(verifyOfficeContent(file,{...options,workbook:notGuarded}),/内容/);
 const filled=structuredClone(p);filled.sheets[0].rows[0][2]=120;await assert.rejects(verifyOfficeContent(file,{...options,workbook:filled}),/内容/);
 const zip=await JSZip.loadAsync(fs.readFileSync(file)),name='xl/worksheets/sheet1.xml';zip.file(name,(await zip.file(name).async('string')).replace(/(<c\b[^>]*r="D6"[^>]*>[\s\S]*?)<v>0<\/v>/,'$1'));fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));await assert.rejects(verifyOfficeContent(file,options),/内容/);assert.equal((await extractDocument(file)).sheets[0].cells.find(c=>c.address==='D6').cacheMissing,true);
});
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
 const {createAssistant}=await import('./helpers/assistant-artifact-storage.mjs');
 for(const repairSucceeds of [true,false]){
  const session={id:'planning-'+repairSucceeds,interactionMode:'work',messages:[],files:[]},db={sessions:[session],jobs:[]};let analyses=0,artifacts=0,audits=0;
  const good={answer:'已生成。',files:[{title:'预算',format:'xlsx',body:'',columns:[],rows:[],workbook:plan}]},bad=structuredClone(good);bad.files[0].workbook.sheets[0].rows.unshift(plan.sheets[0].columns.map(c=>c.label));
  const assistant=createAssistant({db,save(){},fileContext:x=>x,imageInputs:()=>[],cancelAI:async()=>{},steerAI:async()=>false,askAI:async(_id,text,schema)=>{
   if(schema.properties.ready){audits++;assert.equal(analyses,2);return{ready:true,checks:[{id:'request',status:'passed',reason:'结构与数据已核对'}]};}
   analyses++;if(analyses===2)assert.match(text,/rows只包含业务数据/);
   return analyses===1||!repairSucceeds?bad:good;
  },artifact:async(_t,_f,_b,_c,_r,_s,_p,_a,o)=>{artifacts++;assert.equal(analyses,2);o.onContentVerified({contentVerified:true});return{id:o.artifactId,name:'预算.xlsx'};}});
  await assistant.submit(session.id,{message:'制作Excel测试文件，不联网，不生图'});
  for(let i=0;i<150&&!['completed','failed'].includes(db.jobs[0].status);i++)await new Promise(r=>setTimeout(r,2));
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
