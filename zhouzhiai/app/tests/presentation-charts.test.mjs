import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import JSZip from 'jszip';
import {inspectTemplate,readTemplateChart,editTemplate} from '../server/office-template.mjs';
import {officePackage,readPart,tags} from '../server/office-package.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';

async function fixture(t,{literal=false,formula=false,external=false,mismatch=false,shared=false,escape=false,titleOverlap=false,max=false,line=false,sharedData=false,threeD=false,categoryMismatch=false}={}){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-chart-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const file=path.join(dir,'source.pptx'),target=path.join(dir,'edited.pptx'),z=new JSZip(),book=new JSZip();
 const relType='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
 z.file('[Content_Types].xml','<Types/>');z.file('ppt/presentation.xml','<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="10" r:id="a"/><p:sldId id="11" r:id="b"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>');z.file('ppt/_rels/presentation.xml.rels','<Relationships><Relationship Id="a" Target="slides/slide1.xml"/><Relationship Id="b" Target="slides/slide2.xml"/></Relationships>');
 z.file('ppt/slides/slide1.xml','<p:sld xmlns:p="p" xmlns:a="a" xmlns:c="c" xmlns:r="r"><p:graphicFrame><p:cNvPr id="22"/><a:graphic><a:graphicData><c:chart r:id="chart1"/></a:graphicData></a:graphic></p:graphicFrame></p:sld>');z.file('ppt/slides/slide2.xml','<p:sld xmlns:p="p"><unchanged/></p:sld>');
 z.file('ppt/slides/_rels/slide1.xml.rels','<Relationships><Relationship Id="chart1" Type="'+relType+'chart" Target="'+(escape?'../../private/chart.xml':'../charts/chart1.xml')+'"/></Relationships>');
 if(shared)z.file('ppt/slides/_rels/slide2.xml.rels','<Relationships><Relationship Id="same" Type="'+relType+'chart" Target="../charts/chart1.xml"/></Relationships>');
 const pts=(values,numeric)=>'<c:'+ (numeric?'num':'str')+'Cache><c:ptCount val="2"/>'+values.map((v,i)=>'<c:pt idx="'+i+'"><c:v>'+v+'</c:v></c:pt>').join('')+'</c:'+(numeric?'num':'str')+'Cache>';
 const cat=literal?pts(['一月','二月'],false).replaceAll('strCache','strLit'):'<c:strRef><c:f>Data!$A$2:$A$3</c:f>'+pts(['一月','二月'],false)+'</c:strRef>';
 const val=literal?pts([18,6],true).replaceAll('numCache','numLit'):'<c:numRef><c:f>Data!$B$2:$B$3</c:f>'+pts([18,6],true)+'</c:numRef>';
 const plot=threeD?'bar3DChart':line?'lineChart':'barChart';z.file('ppt/charts/chart1.xml','<c:chartSpace xmlns:c="c" xmlns:r="r"><c:chart><c:plotArea><c:'+plot+'><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>完成量</c:v></c:tx><c:cat>'+cat+'</c:cat><c:val>'+val+'</c:val></c:ser></c:'+plot+'>'+(max?'<c:valAx><c:scaling><c:max val="20"/></c:scaling></c:valAx>':'')+'</c:plotArea>'+(titleOverlap?'<c:title><c:tx><c:strRef><c:f>Data!$B$2</c:f></c:strRef></c:tx></c:title>':'')+'</c:chart>'+(!literal?'<c:externalData r:id="data"/>':'')+'</c:chartSpace>');
 if(!literal){
  book.file('xl/workbook.xml','<workbook xmlns:r="r"><sheets><sheet name="Data" sheetId="1" r:id="s"/></sheets></workbook>');book.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="s" Type="'+relType+'worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  book.file('xl/worksheets/sheet1.xml','<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Category</t></is></c><c r="B1" t="inlineStr"><is><t>完成量</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>一月</t></is></c><c r="B2"><v>18</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>'+(categoryMismatch?'错误分类':'二月')+'</t></is></c><c r="B3">'+(formula?'<f>B2/3</f>':'')+'<v>'+(mismatch?'9':'6')+'</v></c></row></sheetData></worksheet>');book.file('docProps/unchanged.xml','preserve');
  z.file('ppt/embeddings/data.xlsx',await book.generateAsync({type:'nodebuffer'}));z.file('ppt/charts/_rels/chart1.xml.rels','<Relationships><Relationship Id="data" Type="'+relType+'package" Target="'+(external?'https://example.invalid/data.xlsx':'../embeddings/data.xlsx')+'"'+(external?' TargetMode="External"':'')+'/></Relationships>');
 if(sharedData)z.file('ppt/charts/_rels/chart2.xml.rels','<Relationships><Relationship Id="other" Type="'+relType+'package" Target="../embeddings/data.xlsx"/></Relationships>');}z.file('ppt/media/original.png','original-image');await fs.writeFile(file,await z.generateAsync({type:'nodebuffer'}));return{file,target,z,book};
}
const args=info=>({fingerprint:info.fingerprint,slideId:'10',elementId:'22',offset:0,limit:100});
const operation={action:'setSlideChartValues',slideId:'10',elementId:'22',seriesIndex:0,values:[18,12]};

test('原生图表修改同步显示缓存与内嵌数值，只改两部件并保留原件和其他页',async t=>{
 const f=await fixture(t),before=await fs.readFile(f.file),info=await inspectTemplate(f.file);assert.equal(info.slides[0].elements[0].chartDataEditable,true);
 const original=await readTemplateChart(f.file,args(info));assert.deepEqual(original.series[0].values,[18,6]);assert.deepEqual(original.series[0].categories,['一月','二月']);
 const evidence=await editTemplate(f.file,f.target,{fingerprint:info.fingerprint,operations:[operation]});assert.equal(evidence.changed[0].embeddedDataUpdated,true);assert.deepEqual(await fs.readFile(f.file),before);
 const out=await officePackage(f.target),changed=[];for(const n of Object.keys(f.z.files).filter(n=>!f.z.files[n].dir))if(!(await f.z.file(n).async('nodebuffer')).equals(await out.file(n).async('nodebuffer')))changed.push(n);assert.deepEqual(changed.sort(),['ppt/charts/chart1.xml','ppt/embeddings/data.xlsx']);
 const book=await JSZip.loadAsync(await out.file('ppt/embeddings/data.xlsx').async('nodebuffer'));assert.equal(await book.file('docProps/unchanged.xml').async('string'),'preserve');const $=await readPart(book,'xl/worksheets/sheet1.xml');assert.equal(tags($,'c').filter((_i,n)=>$(n).attr('r')==='B3').text(),'12');
 const updated=await inspectTemplate(f.target),read=await readTemplateChart(f.target,args(updated));assert.deepEqual(read.series[0].values,[18,12]);assert.equal(read.dataSource,'verified_embedded_workbook');
});

test('图表分页与任务范围受限；结构读框不等于读取数值',async t=>{
 const f=await fixture(t),info=await inspectTemplate(f.file),job={status:'running',fileIds:['a'],files:[],checkpoint:{}},tools=createAssistantTools({session:{files:[{id:'a',name:'source.pptx',path:f.file}],messages:[]},job,save(){}});
 const first=JSON.parse((await tools.execute('zhouzhi_read_chart',{id:'a',...args(info),limit:1},'first')).contentItems[0].text);assert.deepEqual(first.series[0].values,[18]);assert.equal(first.nextOffset,1);
 const second=JSON.parse((await tools.execute('zhouzhi_read_chart',{id:'a',...args(info),offset:1,limit:1},'second')).contentItems[0].text);assert.deepEqual(second.series[0].values,[6]);assert.equal(second.nextOffset,null);assert.equal(job.checkpoint.readCoverage,undefined);assert.equal(job.checkpoint.pageCoverage,undefined);
 assert.equal((await tools.execute('zhouzhi_read_chart',{id:'foreign',...args(info)},'foreign')).success,false);await assert.rejects(readTemplateChart(f.file,{...args(info),fingerprint:'stale'}),/版本/);await assert.rejects(readTemplateChart(f.file,{...args(info),offset:99}),/越界/);
});

test('外链、越界关系、共享图表、公式和缓存冲突均拒绝，不产生半成品',async t=>{
 for(const options of [{external:true},{escape:true},{shared:true},{formula:true},{mismatch:true},{categoryMismatch:true},{sharedData:true},{threeD:true}]){
  const f=await fixture(t,options),before=await fs.readFile(f.file),info=await inspectTemplate(f.file);assert.equal(info.slides[0].elements[0].chartDataEditable,false);
  await assert.rejects(editTemplate(f.file,f.target,{fingerprint:info.fingerprint,operations:[operation]}));assert.deepEqual(await fs.readFile(f.file),before);await assert.rejects(fs.access(f.target));
 }
});

test('不改分类、点数、标题共用数据或固定轴范围，坏输入不落盘',async t=>{
 for(const options of [{titleOverlap:true},{max:true}]){const f=await fixture(t,options),info=await inspectTemplate(f.file);await assert.rejects(editTemplate(f.file,f.target,{fingerprint:info.fingerprint,operations:[{...operation,values:[18,30]}]}));await assert.rejects(fs.access(f.target));}
 const f=await fixture(t),info=await inspectTemplate(f.file);for(const patch of [{seriesIndex:2},{values:[1]},{values:[1,Infinity]},{values:[1,'12']},{values:[1,Number.MAX_SAFE_INTEGER+1]}]){await assert.rejects(editTemplate(f.file,f.target,{fingerprint:info.fingerprint,operations:[{...operation,...patch}]}));await assert.rejects(fs.access(f.target));}
});

test('纯字面图表和普通折线图可按固定系列更新，不偷偷创建内嵌表',async t=>{
 for(const options of [{literal:true},{line:true}]){const f=await fixture(t,options),info=await inspectTemplate(f.file);await editTemplate(f.file,f.target,{fingerprint:info.fingerprint,operations:[operation]});const read=await readTemplateChart(f.target,args(await inspectTemplate(f.target)));assert.deepEqual(read.series[0].values,[18,12]);assert.equal(read.dataSource,options.literal?'literal':'verified_embedded_workbook');}
});

test('多系列独立单元格可分别修改，分类共享仍保留，两个缓存与内嵌数据一致',async t=>{
 const f=await fixture(t),chartPart='ppt/charts/chart1.xml',original=await f.z.file(chartPart).async('string'),first=original.match(/<c:ser>.*?<\/c:ser>/s)[0];
 const second=first.replace('idx val="0"','idx val="1"').replace('order val="0"','order val="1"').replace('完成量','其他量').replace('Data!$B$2:$B$3','Data!$C$2:$C$3').replace('<c:v>18</c:v>','<c:v>3</c:v>').replace('<c:v>6</c:v>','<c:v>9</c:v>');f.z.file(chartPart,original.replace('</c:barChart>',second+'</c:barChart>'));
 const part='xl/worksheets/sheet1.xml',$=await readPart(f.book,part);for(const [row,value] of [[2,3],[3,9]])tags($,'row').filter((_i,n)=>Number($(n).attr('r'))===row).append('<c r="C'+row+'"><v>'+value+'</v></c>');f.book.file(part,$.xml());f.z.file('ppt/embeddings/data.xlsx',await f.book.generateAsync({type:'nodebuffer'}));await fs.writeFile(f.file,await f.z.generateAsync({type:'nodebuffer'}));
 const info=await inspectTemplate(f.file);assert.equal(info.slides[0].elements[0].series.length,2);await editTemplate(f.file,f.target,{fingerprint:info.fingerprint,operations:[operation,{...operation,seriesIndex:1,values:[5,11]}]});const result=await readTemplateChart(f.target,args(await inspectTemplate(f.target)));assert.deepEqual(result.series.map(s=>s.values),[[18,12],[5,11]]);assert.deepEqual(result.series.map(s=>s.categories),[['一月','二月'],['一月','二月']]);
});
