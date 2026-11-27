import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePresentation,setAssistantPresentationMetadata} from '../server/preview-presentation.mjs';
import JSZip from 'jszip';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {load} from 'cheerio';
import {generalSchema,selectionSchema} from '../server/preview-ai.mjs';
const data=()=>({design:{rationale:'根据内容选择',background:'#FAF9F6',textColor:'#202C30',accentColor:'#006B65',fontFamily:'Arial Unicode MS'},slides:[{layout:'text',title:'工作安排',subtitle:'',paragraphs:['整理资料'],columns:[],tableHeaders:[],tableRows:[],chart:{type:'bar',categories:[],series:[],unit:''},notes:''}]});
test('新制助手PPT属性不泄露制作组件，实际页数与讲稿数量准确，正文不变',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'zhouzhi-ppt-meta-'));try{
  const file=path.join(dir,'synthetic.pptx'),z=new JSZip();z.file('docProps/core.xml','<coreProperties xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Exporter</dc:creator><lastModifiedBy>Exporter</lastModifiedBy><dc:title>Presentation</dc:title></coreProperties>');z.file('docProps/app.xml','<Properties><Application>Exporter</Application><Slides>0</Slides><Notes>0</Notes></Properties>');z.file('ppt/slides/slide1.xml','unchanged-content');await fs.writeFile(file,await z.generateAsync({type:'nodebuffer'}));
  await setAssistantPresentationMetadata(file,{title:'合成汇报',slideCount:3,notesCount:2});const out=await JSZip.loadAsync(await fs.readFile(file));assert.equal(await out.file('ppt/slides/slide1.xml').async('string'),'unchanged-content');const core=await out.file('docProps/core.xml').async('string'),app=await out.file('docProps/app.xml').async('string');assert.doesNotMatch(core+app,/Exporter/);assert.ok(load(core,{xmlMode:true}).text().includes('合成汇报'));assert.match(app,/<Slides>3<\/Slides>/);assert.match(app,/<Notes>2<\/Notes>/);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('通用AI输出支持原生PPT结构，不要求参考模板',()=>{
 const file=generalSchema.properties.files.items;assert.ok(file.properties.format.enum.includes('pptx'));assert.ok(file.properties.presentation);assert.deepEqual(validatePresentation(data()),data());assert.equal(selectionSchema.properties.templateIds.type,'array');
});
test('PPT低对比、未知字体、过密内容和伪造无效图表拒绝交付',()=>{
 for(const patch of [{background:'#202C30'},{fontFamily:'不存在的字体'}]){const d=data();Object.assign(d.design,patch);assert.throws(()=>validatePresentation(d));}
 const dense=data();dense.slides[0].paragraphs=['文'.repeat(400)];assert.throws(()=>validatePresentation(dense),/过密/);
 const chart=data();chart.slides[0].layout='chart';chart.slides[0].chart={type:'bar',categories:['一'],series:[{name:'数值',values:[1,2]}]};assert.throws(()=>validatePresentation(chart),/数据不完整/);
});
