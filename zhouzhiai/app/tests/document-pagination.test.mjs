import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {makeDocument} from '../server/preview-document.mjs';import {officePackage,readPart,tags} from '../server/office-package.mjs';import {verifyOfficeContent} from '../server/office-content.mjs';
async function build(t,body){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pagination-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'report.docx');await makeDocument('合成核对报告',body,file,{adaptiveLayout:true});await verifyOfficeContent(file,{format:'docx',title:'合成核对报告',body});return readPart(await officePackage(file),'word/document.xml');}
test('明确单页PDF的紧凑间距只收紧留白，全文、字体字号、页大小和表格宽度不变',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pdf-spacing-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const title='合成说明',body='## 已知差异\n\n数量差为−8件，金额100元；未知不是0。\n\n|编号|数量|\n|---|---|\n|0007|2|\n\n- 补充数量和单价。';let before;
 for(const compactSpacing of [false,true]){
  const f=path.join(dir,String(compactSpacing)+'.docx');await makeDocument(title,body,f,{adaptiveLayout:true,compactSpacing});await verifyOfficeContent(f,{format:'docx',title,body});const zip=await officePackage(f),$=await readPart(zip,'word/document.xml'),styles=await readPart(zip,'word/styles.xml');
  const exact={text:tags($,'t').toArray().map(n=>$(n).text()),pageSize:tags($,'pgSz').toArray().map(n=>n.attribs),grid:tags($,'gridCol').toArray().map(n=>n.attribs),fontSizes:tags(styles,'sz').toArray().map(n=>n.attribs),fonts:tags(styles,'rFonts').toArray().map(n=>n.attribs)};
  if(!compactSpacing)before=exact;else{assert.deepEqual(exact,before);assert.ok(tags($,'spacing').toArray().some(n=>$(n).attr('w:after')==='80'));assert.ok(tags($,'tcMar').toArray().every(n=>tags($,'top',$(n)).attr('w:w')==='80'));}
  assert.equal(tags($,'trHeight').length,0);assert.equal(tags($,'spacing').toArray().some(n=>$(n).attr('w:lineRule')==='exact'),false);
 }
});
test('短中文标签与数字混排按实际字宽分列，不把三个汉字挤成竖排，也不缩小文字',async t=>{
 const $=await build(t,'| 物料 | 型号 | 数量 | 计量单位 | 未税单价（元） | 计算过程 | 未税小计（元） |\n|---|---|---|---|---|---|---|\n|密封垫|未提供|3|未注明|100.00|3 × 100.00|300.00|');
 const widths=tags($,'gridCol').toArray().map(n=>Number($(n).attr('w:w')));assert.equal(widths.reduce((a,b)=>a+b,0),9360);assert.ok(widths[1]>=880,'三个汉字加内边距应有足够空间');assert.ok(widths[3]>=1100,'四字表头不应缩成窄列');assert.ok(widths[4]>widths[2]);assert.equal(tags($,'pgSz').attr('w:orient'),'portrait','本例能在纵向纸张容纳');assert.equal(tags($,'sz').length,0,'不对文字施加局部缩小');
});
test('短表跨页时整体移到下一页，长表允许分页；短行本身不被拆断',async t=>{
 const $=await build(t,'| 参数 | 值 |\n|---|---|\n|流量|12.5 m³/h|\n|压力|0.35 MPa|\n\n| 编号 | 值 |\n|---|---|\n'+Array.from({length:20},(_,i)=>'|A-'+i+'|'+i+'|').join('\n'));
 const tables=tags($,'tbl').toArray(),shortRows=tags($,'tr',$(tables[0])).toArray(),longRows=tags($,'tr',$(tables[1])).toArray();assert.ok(shortRows.slice(0,-1).every(n=>tags($,'keepNext',$(n)).length>0));assert.equal(tags($,'keepNext',$(shortRows.at(-1))).length,0);assert.ok(shortRows.every(n=>tags($,'cantSplit',$(n)).length===1));assert.equal(tags($,'keepNext',$(tables[1])).length,0,'长表不能整表锁成一页');assert.equal(longRows.length,21);
});
test('简短列表与标题保持连贯，长列表不被强制挤到同一页',async t=>{
 const body='## 依据\n\n- 第一份资料说明。\n- 第二份资料说明。\n\n## 长清单\n\n'+Array.from({length:10},(_,i)=>'- 项目'+i+'。').join('\n');const $=await build(t,body),paragraphs=tags($,'p').toArray(),find=text=>$(paragraphs.find(n=>tags($,'t',$(n)).text()===text));
 assert.equal(tags($,'keepNext',find('第一份资料说明。')).length,1);assert.equal(tags($,'keepNext',find('第二份资料说明。')).length,0);assert.equal(tags($,'keepNext',find('项目0。')).length,0);
});
test('未明确启用工作助理排版时保留原有生成规则，不改变其他模块',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-pagination-scope-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'legacy.docx');
 await makeDocument('合成清单','- 第一项\n- 第二项\n\n|参数|值|\n|---|---|\n|流量|12.5|\n|压力|0.35|',file);
 const $=await readPart(await officePackage(file),'word/document.xml');assert.equal(tags($,'cantSplit').length,0);const list=tags($,'p').toArray().filter(n=>tags($,'numPr',$(n)).length);assert.ok(list.every(n=>tags($,'keepNext',$(n)).length===0));
});

test('长资料依据列获得更多宽度，同时空记录栏留有填写空间，正文不缩字且表头可跨页重复',async t=>{
 const body='| 检查项 | 资料依据 | 记录栏 |\n|---|---|---|\n'+Array.from({length:17},(_,i)=>'|'+(i%2?'检查周期与更换周期的区别':'检修前安全条件与顺序')+'|第2页：先隔离设备并确认完全泄压，再拆卸密封部件；资料未提供固定更换周期，不得将检查周期直接当作固定更换周期。| |').join('\n');
 const $=await build(t,body),widths=tags($,'gridCol').toArray().map(n=>Number($(n).attr('w:w')));assert.equal(widths.reduce((a,b)=>a+b,0),9360);assert.ok(widths[1]>widths[0]*1.5,'长原文不应与短标签分到近似宽度');assert.ok(widths[2]>=1500,'空白记录列不能挤成只够显示表头的窄缝');assert.equal(tags($,'tblLayout').attr('w:type'),'fixed');assert.equal(tags($,'tblHeader').toArray().filter(n=>!['false','0','off'].includes($(n).attr('w:val'))).length,1);assert.equal(tags($,'tr').length,18);assert.ok(tags($,'tr').toArray().slice(1).every(row=>tags($,'t',tags($,'tc',$(row)).eq(2)).text()===''));assert.equal(tags($,'sz').length,0);
});
test('少数超长单元格允许跨页，密集多列仍在页宽内，不设会裁切正文的固定行高',async t=>{
 const $=await build(t,'| 项目 | 说明 |\n|---|---|\n|短项|短说明|\n|长项|'+'这是必须完整保留的原文说明。'.repeat(90)+'|\n\n|甲|乙|丙|丁|戊|己|庚|辛|\n|---|---|---|---|---|---|---|---|\n| | | | | | | | |');const tables=tags($,'tbl').toArray(),rows=tags($,'tr',$(tables[0])).toArray();assert.equal(tags($,'cantSplit',$(rows[1])).length,1);assert.equal(tags($,'cantSplit',$(rows[2])).length,0,'超过单页的行不能被锁在同一页');assert.equal(tags($,'trHeight').length,0);const widths=tags($,'gridCol',$(tables[1])).toArray().map(n=>Number($(n).attr('w:w'))),page=Number(tags($,'tblW',$(tables[1])).attr('w:w'));assert.equal(widths.reduce((a,b)=>a+b,0),page);assert.ok(widths.every(w=>w>=600));assert.equal(tags($,'tr',$(tables[1])).length,2);
});

test('工作助理简报使用可增长的最小行距而不缩字，默认和其他用途的行距规则保持',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-brief-leading-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const title='合成简报',body='**数量与限制**：12.5 m³/h；0.35 MPa，不表示完整适配。\n\n## 复核\n\n| 项目 | 说明 |\n|---|---|\n|甲|**保留粗体和原文**|';let brief;
 for(const [name,purpose,adaptiveLayout] of [['brief','brief',true],['default','brief',false],['formal','formal',true],['analytical','analytical',true]]){
  const file=path.join(dir,name+'.docx');await makeDocument(title,body,file,{adaptiveLayout,design:{purpose,accent:'',density:'comfortable',rationale:'合成用途验证'}});await verifyOfficeContent(file,{format:'docx',title,body});const zip=await officePackage(file),$=await readPart(zip,'word/document.xml'),styles=await readPart(zip,'word/styles.xml');
  const rule=tags(styles,'pPrDefault').find('w\\:spacing').attr('w:lineRule');assert.equal(rule,name==='brief'?'atLeast':undefined,name);assert.equal(tags($,'spacing').toArray().some(n=>$(n).attr('w:lineRule')==='atLeast'),name==='brief');assert.equal(tags($,'trHeight').length,0);assert.equal(tags($,'sz').length,0);assert.equal(tags($,'spacing').toArray().some(n=>$(n).attr('w:lineRule')==='exact'),false);assert.ok(tags($,'b').length>0);
  if(name==='brief')brief={text:tags($,'t').toArray().map(n=>$(n).text()),size:tags(styles,'rPrDefault').find('w\\:sz').attr('w:val'),fonts:tags(styles,'rFonts').toArray().map(n=>styles(n).attr('w:ascii'))};
  if(name==='default'){assert.deepEqual(tags($,'t').toArray().map(n=>$(n).text()),brief.text);assert.equal(tags(styles,'rPrDefault').find('w\\:sz').attr('w:val'),brief.size);assert.deepEqual(tags(styles,'rFonts').toArray().map(n=>styles(n).attr('w:ascii')),brief.fonts);}
 }
});

test('简报最小行距不锁死长行和长表，全部文字和留白记录栏仍须真实保留',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-brief-long-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'long.docx'),title='合成简报',long='本段条件必须保留，不能把未知压力当成零，不能补造更换周期。'.repeat(100),body='| 项目 | 依据 | 记录 |\n|---|---|---|\n|长条目|'+long+'| |';await makeDocument(title,body,file,{adaptiveLayout:true,design:{purpose:'brief',accent:'',density:'comfortable',rationale:'合成长行验证'}});await verifyOfficeContent(file,{format:'docx',title,body});const $=await readPart(await officePackage(file),'word/document.xml'),row=tags($,'tr').eq(1);assert.equal(tags($,'cantSplit',row).length,0);assert.equal(tags($,'trHeight').length,0);assert.equal(tags($,'t',tags($,'tc',row).eq(1)).text(),long);assert.equal(tags($,'t',tags($,'tc',row).eq(2)).text(),'');assert.equal(tags($,'spacing').toArray().some(n=>$(n).attr('w:lineRule')==='exact'),false);
});
