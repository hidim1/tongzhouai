import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import JSZip from 'jszip';
import {inspectTemplate,editTemplate,readTemplateText} from '../server/office-template.mjs';import {officePackage,readPart,tags} from '../server/office-package.mjs';import {createAssistantTools} from '../server/assistant-tools.mjs';
async function fixture(t,{target='../notesSlides/noteB7.xml',mode='',body=true,repeat=false,field=false}={}){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-notes-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'source.pptx'),z=new JSZip();
 z.file('[Content_Types].xml','<Types/>');z.file('ppt/presentation.xml','<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="10" r:id="a"/><p:sldId id="11" r:id="b"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>');z.file('ppt/_rels/presentation.xml.rels','<Relationships><Relationship Id="a" Target="slides/slide1.xml"/><Relationship Id="b" Target="slides/slide2.xml"/></Relationships>');
 for(const i of [1,2])z.file('ppt/slides/slide'+i+'.xml','<p:sld xmlns:p="p" xmlns:a="a"><p:sp><p:cNvPr id="1"/><a:p><a:r><a:t>Visible '+i+'</a:t></a:r></a:p></p:sp></p:sld>');
 z.file('ppt/slides/_rels/slide2.xml.rels','<Relationships><Relationship Id="note" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="'+target+'"'+(mode?' TargetMode="'+mode+'"':'')+'/></Relationships>');
 z.file('ppt/notesSlides/noteB7.xml','<p:notes xmlns:p="p" xmlns:a="a"><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:fld id="page"><a:t>2</a:t></a:fld></a:p></p:txBody></p:sp>'+(body?'<p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr marL="42"/><a:r><a:rPr b="1"/><a:t>Source: 18÷</a:t></a:r><a:r><a:rPr lang="zh-CN"/><a:t>24=75%.</a:t></a:r>'+(repeat?'<a:r><a:t>18÷24=75%</a:t></a:r>':'')+(field?'<a:fld id="protected"><a:t>dynamic</a:t></a:fld>':'')+'</a:p></p:txBody></p:sp>':'')+'</p:notes>');z.file('ppt/media/unchanged.png','original-image');z.file('ppt/notesSlides/unrelated.xml','unrelated-notes');
 await fs.writeFile(file,await z.generateAsync({type:'nodebuffer'}));return{file,target:path.join(dir,'edited.pptx'),z};
}
const operation={action:'replaceSlideNotesText',slideId:'11',blockId:'note:0',find:'18÷24=75%',text:'20÷24≈83.3%'};
test('按真实关系定位演讲备注，跨run替换保留画面、图片、格式及页码字段，原件不变',async t=>{
 const f=await fixture(t),before=await fs.readFile(f.file),info=await inspectTemplate(f.file);assert.equal(info.slides[0].notes.available,false);assert.equal(info.slides[1].notes.blocks[0].text,'Source: 18÷24=75%.');
 await editTemplate(f.file,f.target,{fingerprint:info.fingerprint,operations:[operation]});assert.deepEqual(await fs.readFile(f.file),before);const z=await officePackage(f.target),$=await readPart(z,'ppt/notesSlides/noteB7.xml');
 assert.ok(tags($,'t').toArray().some(n=>$(n).text().includes('20÷24≈83.3%')));assert.equal(tags($,'rPr').first().attr('b'),'1');assert.equal(tags($,'pPr').first().attr('marL'),'42');assert.equal(tags($,'fld').first().attr('id'),'page');assert.equal(tags($,'fld').first().text(),'2');
 for(const n of ['ppt/slides/slide1.xml','ppt/slides/slide2.xml','ppt/media/unchanged.png','ppt/notesSlides/unrelated.xml'])assert.deepEqual(await z.file(n).async('nodebuffer'),await f.z.file(n).async('nodebuffer'),n);
});
test('备注读取工具可分页读真实块，不能跨到其他文件或虚构不存在的备注',async t=>{
 const f=await fixture(t),source={id:'current',name:'source.pptx',path:f.file,visualMetadataVersion:2},session={files:[source],messages:[]},job={status:'running',message:'修改PPT备注',fileIds:['current'],files:[],deliveryFormats:['pptx'],checkpoint:{}};
 const tools=createAssistantTools({session,job,save(){}}),r=await tools.execute('zhouzhi_inspect_template',{id:'current',part:'notes:11',offset:0,limit:1},'notes');assert.equal(r.success,true);assert.match(r.contentItems[0].text,/18÷24=75%/);assert.match(r.contentItems[0].text,/note:0/);assert.equal((await tools.execute('zhouzhi_inspect_template',{id:'foreign',part:'notes:11',offset:0,limit:1},'foreign')).success,false);
 assert.equal((await tools.execute('zhouzhi_inspect_template',{id:'current',part:'notes:10',offset:0,limit:1},'absent')).success,true);
 const definition=tools.definitions.find(d=>d.name==='zhouzhi_edit_template');assert.ok(JSON.stringify(definition).includes('replaceSlideNotesText'));
});
test('外部、越界备注关系、重复原文、动态字段、错误版本及错误段落均拒绝且不写文件',async t=>{
 for(const options of [{target:'https://example.invalid/notes.xml',mode:'External'},{target:'../../private/secret.xml'},{target:'../slideMasters/notes.xml'},{repeat:true},{field:true},{body:false}]){
  const f=await fixture(t,options),before=await fs.readFile(f.file);await assert.rejects(editTemplate(f.file,f.target,{fingerprint:(await import('node:crypto')).createHash('sha256').update(before).digest('hex'),operations:[operation]}));assert.deepEqual(await fs.readFile(f.file),before);await assert.rejects(fs.access(f.target));
 }
 const f=await fixture(t),info=await inspectTemplate(f.file);for(const op of [{...operation,blockId:'note:99'},{...operation,text:'跨\n段'},{...operation,find:'不存在'}])await assert.rejects(editTemplate(f.file,f.target,{fingerprint:info.fingerprint,operations:[op]}));await assert.rejects(editTemplate(f.file,f.target,{fingerprint:'stale',operations:[operation]}),/版本/);
});

test('长备注按字符分页读到尾部，绑定原件指纹且仅记录单块覆盖，不能把截断索引当全文',async t=>{
 const f=await fixture(t),long='合成备注。'.repeat(950)+'尾部标记LN-1127，检修前先关闭电源。';const $=await readPart(f.z,'ppt/notesSlides/noteB7.xml');
 const body=tags($,'sp').filter((_i,n)=>tags($,'ph',$(n)).first().attr('type')==='body');tags($,'t',body).first().text(long);tags($,'t',body).slice(1).text('');f.z.file('ppt/notesSlides/noteB7.xml',$.xml());await fs.writeFile(f.file,await f.z.generateAsync({type:'nodebuffer'}));const before=await fs.readFile(f.file),info=await inspectTemplate(f.file);
 const job={status:'running',message:'读取备注',fileIds:['a'],files:[],checkpoint:{}},tools=createAssistantTools({session:{files:[{id:'a',name:'source.pptx',path:f.file}],messages:[]},job,save(){}});
 const preview=JSON.parse((await tools.execute('zhouzhi_inspect_template',{id:'a',part:'notes:11',offset:0,limit:100},'index')).contentItems[0].text);
 assert.equal(preview.items[0].text.length,1500);assert.equal(preview.items[0].truncated,true);assert.equal(preview.items[0].textCharacters,long.length);assert.equal(preview.items[0].readMoreWith,'zhouzhi_read_template_text');assert.equal(job.checkpoint.readCoverage,undefined);
 let text='',offset=0,pages=0;while(offset!==null){const result=await tools.execute('zhouzhi_read_template_text',{id:'a',fingerprint:info.fingerprint,part:'notes:11',blockId:'note:0',offset,limit:900},'chunk-'+offset);assert.equal(result.success,true);const value=JSON.parse(result.contentItems[0].text);assert.equal(value.offset,offset);text+=value.text;offset=value.nextOffset;pages++;}
 assert.equal(text,long);assert.ok(pages>4);assert.equal(job.checkpoint.nativeTextCoverage.a.readCoverage['["notes:11","note:0"]'].complete,true);assert.equal(job.checkpoint.readCoverage,undefined);assert.equal(job.checkpoint.pageCoverage,undefined);assert.deepEqual(await fs.readFile(f.file),before);
 const foreign=await tools.execute('zhouzhi_read_template_text',{id:'foreign',fingerprint:info.fingerprint,part:'notes:11',blockId:'note:0',offset:0,limit:100},'foreign');assert.equal(foreign.success,false);
});

test('原生块全文读取拒绝越界、错误块、陈旧版本和不安全备注关系，不返回其他文件内容',async t=>{
 const f=await fixture(t),info=await inspectTemplate(f.file),args={fingerprint:info.fingerprint,part:'notes:11',blockId:'note:0',offset:0,limit:100};
 for(const patch of [{offset:-1},{offset:99999},{limit:12001},{limit:0},{fingerprint:'old'},{part:'../../private'},{blockId:'note:99'},{part:'notes:10'}])await assert.rejects(readTemplateText(f.file,{...args,...patch}));
 for(const target of ['https://example.invalid/note.xml','../../private/secret.xml']){const unsafe=await fixture(t,{target});await assert.rejects(readTemplateText(unsafe.file,{...args,fingerprint:(await import('node:crypto')).createHash('sha256').update(await fs.readFile(unsafe.file)).digest('hex')}));}
});

test('长Word正文和页眉可按结构ID读全文，块文字读取不修改原生对象',async t=>{
 const f=await fixture(t),file=path.join(path.dirname(f.file),'long.docx'),z=new JSZip(),long='正文与单位2.5 m³/h。'.repeat(500)+'尾部正文';
 z.file('word/document.xml','<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>'+long+'</w:t></w:r></w:p></w:body></w:document>');z.file('word/header2.xml','<w:hdr xmlns:w="w"><w:p><w:r><w:t>页眉原文</w:t></w:r></w:p></w:hdr>');await fs.writeFile(file,await z.generateAsync({type:'nodebuffer'}));const info=await inspectTemplate(file);
 const source=await fs.readFile(file);let text='',offset=0;while(offset!==null){const page=await readTemplateText(file,{fingerprint:info.fingerprint,part:'word/document.xml',blockId:'block:0',offset,limit:1200});text+=page.text;offset=page.nextOffset;}assert.equal(text,long);
 const header=await readTemplateText(file,{fingerprint:info.fingerprint,part:'word/header2.xml',blockId:'block:0',offset:0,limit:100});assert.equal(header.text,'页眉原文');assert.deepEqual(await fs.readFile(file),source);
});

test('原生图表框明确数据编辑边界，不能用移动框或文字修改当作数据更新',async t=>{
 const f=await fixture(t),name='ppt/slides/slide1.xml',xml=await f.z.file(name).async('string');f.z.file(name,xml.replace('</p:sld>','<p:graphicFrame xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="r"><p:cNvPr id="22"/><a:graphic><a:graphicData><c:chart r:id="chart1"/></a:graphicData></a:graphic></p:graphicFrame></p:sld>'));await fs.writeFile(f.file,await f.z.generateAsync({type:'nodebuffer'}));const before=await fs.readFile(f.file),info=await inspectTemplate(f.file),chart=info.slides[0].elements.find(e=>e.id==='22');assert.equal(chart.hasChart,true);assert.equal(chart.chartDataEditable,false);assert.ok(chart.chartDataNote.length>0);assert.equal(chart.text,'');
 await assert.rejects(editTemplate(f.file,f.target,{fingerprint:info.fingerprint,operations:[{action:'replaceChartData',slideId:'10',elementId:'22',values:[20,4]}]}),/不支持/);assert.deepEqual(await fs.readFile(f.file),before);await assert.rejects(fs.access(f.target));
});
