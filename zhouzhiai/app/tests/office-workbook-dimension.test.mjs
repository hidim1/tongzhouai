import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import JSZip from 'jszip';import {createHash} from 'node:crypto';
import {editWorkbookStructure} from '../server/office-workbook-edit.mjs';import {officePackage,readPart,tags} from '../server/office-package.mjs';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
async function fixture(t,{ref='C5:F9',prefix='',single=false,duplicate=false}={}){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-used-range-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'source.xlsx'),out=path.join(dir,'out.xlsx'),z=new JSZip(),p=prefix?prefix+':':'',dimension=ref===null?'':'<'+p+'dimension ref="'+ref+'"/>';
 z.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');z.file('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="s1"/></sheets></workbook>');z.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="s1" Target="worksheets/sheet1.xml"/></Relationships>');z.file('xl/styles.xml','unchanged synthetic style resource');
 z.file('xl/worksheets/sheet1.xml','<'+p+'worksheet xmlns'+(prefix?':'+prefix:'')+'="'+ns+'"><'+p+'sheetPr/>'+dimension+(duplicate?dimension:'')+'<'+p+'sheetViews/><'+p+'sheetData><'+p+'row r="5"><'+p+'c r="C5" s="1"><'+p+'v>3</'+p+'v></'+p+'c></'+p+'row>'+(single?'':'<'+p+'row r="9"><'+p+'c r="F9" s="2"/></'+p+'row>')+'</'+p+'sheetData><'+p+'pageMargins left="0.7" right="0.7" top="0.7" bottom="0.7" header="0.3" footer="0.3"/></'+p+'worksheet>');
 const bytes=await z.generateAsync({type:'nodebuffer'});await fs.writeFile(source,bytes);const fingerprint=createHash('sha256').update(bytes).digest('hex');
 const edit=async(operations=[{action:'writeRange',sheet:'Data',startCell:'C5',templateRow:0,rows:[[15]],formulas:[]}])=>{await editWorkbookStructure(source,out,{fingerprint,operations});const zip=await officePackage(out),$=await readPart(zip,'xl/worksheets/sheet1.xml');assert.deepEqual(await fs.readFile(source),bytes);assert.equal(await zip.file('xl/styles.xml').async('string'),'unchanged synthetic style resource');return{zip,$,ref:tags($,'dimension').attr('ref')};};return{source,out,edit,bytes};
}
test('已有单元格写入保留真实起点和原有效大范围，不新增A1或缩小预留范围，样式与打印边距不动',async t=>{
 for(const ref of ['C5:F9','B3:K20']){const h=await fixture(t,{ref}),result=await h.edit();assert.equal(result.ref,ref);const before=await readPart(await officePackage(h.source),'xl/worksheets/sheet1.xml');tags(result.$,'v',tags(result.$,'c').filter((_i,n)=>result.$(n).attr('r')==='C5')).text('3');assert.equal(result.$.xml(),before.xml());assert.equal(tags(result.$,'row').length,2);}
});
test('真实新增单元格按原范围并集扩展上下左右，不强制从A1开始，空值物化单元格也计入范围',async t=>{
 for(const [startCell,expected,value] of [['C4','C4:F9',1],['A6','A5:F9',1],['H12','C5:H12',1],['B3','B3:F9',null]]){const h=await fixture(t),result=await h.edit([{action:'writeRange',sheet:'Data',startCell,templateRow:0,rows:[[value]],formulas:[]}]);assert.equal(result.ref,expected,startCell);assert.equal(tags(result.$,'c').filter((_i,n)=>result.$(n).attr('r')===startCell).length,1);}
 const h=await fixture(t,{ref:'B3:K20'}),r=await h.edit([{action:'writeRange',sheet:'Data',startCell:'A25',templateRow:0,rows:[[1]],formulas:[]}]);assert.equal(r.ref,'A3:K25');
});
test('同表多次写入及明确新增公式合并范围，不丢失前一操作和原格式空单元格',async t=>{
 const h=await fixture(t),r=await h.edit([{action:'writeRange',sheet:'Data',startCell:'C4',templateRow:0,rows:[[1]],formulas:[]},{action:'writeRange',sheet:'Data',startCell:'C5',templateRow:0,rows:[],formulas:[{address:'J11',formula:'SUM(C5:C5)'}]}]);assert.equal(r.ref,'C4:J11');assert.equal(tags(r.$,'f').text(),'SUM(C5:C5)');assert.equal(tags(r.$,'c').filter((_i,n)=>r.$(n).attr('r')==='F9').attr('s'),'2');
});
test('单格原范围保持原有合法表示，清空已有值不删除物化单元格也不缩小范围',async t=>{
 for(const ref of ['C5','C5:C5']){const h=await fixture(t,{ref,single:true}),r=await h.edit();assert.equal(r.ref,ref);}
 const h=await fixture(t),r=await h.edit([{action:'writeRange',sheet:'Data',startCell:'C5',templateRow:0,rows:[[null]],formulas:[]}]);assert.equal(r.ref,'C5:F9');assert.equal(tags(r.$,'c').length,2);
});
test('缺失或错误范围按实际物化单元格修正；原范围不能掩盖现有范围外的真实单元格',async t=>{
 for(const ref of [null,'A1:','Z20:A1','XFE1:XFE2','C5:C5']){const h=await fixture(t,{ref}),r=await h.edit();assert.equal(r.ref,'C5:F9',String(ref));}
});
test('补缺失dimension保持命名空间前缀并位于sheetPr之后，重复范围拒绝且不覆盖目标',async t=>{
 const h=await fixture(t,{ref:null,prefix:'q'}),r=await h.edit();assert.equal(r.ref,'C5:F9');assert.equal(tags(r.$,'dimension')[0].name,'q:dimension');assert.deepEqual(tags(r.$,'worksheet').first().children().toArray().slice(0,3).map(n=>n.name),['q:sheetPr','q:dimension','q:sheetViews']);
 const bad=await fixture(t,{duplicate:true});await fs.writeFile(bad.out,'preserve previous candidate');await assert.rejects(bad.edit(),/范围定义不唯一/);assert.equal(await fs.readFile(bad.out,'utf8'),'preserve previous candidate');
});
test('最大合法行列可准确扩展，越界不写成果；新增表的单格范围从实际起点开始',async t=>{
 const h=await fixture(t),r=await h.edit([{action:'writeRange',sheet:'Data',startCell:'XFD1048576',templateRow:0,rows:[[1]],formulas:[]}]);assert.equal(r.ref,'C5:XFD1048576');
 for(const startCell of ['XFE1','A1048577']){const h=await fixture(t);await assert.rejects(h.edit([{action:'writeRange',sheet:'Data',startCell,templateRow:0,rows:[[1]],formulas:[]}]),/越界/);await assert.rejects(fs.access(h.out));}
 const added=await fixture(t),newSheet=await added.edit([{action:'addSheet',sheet:'New',startCell:'D7',templateRow:0,rows:[[5]],formulas:[]}]),$=await readPart(newSheet.zip,'xl/worksheets/sheet2.xml');assert.equal(tags($,'dimension').attr('ref'),'D7');
});
