import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {Document,Packer,Paragraph} from 'docx';
import {addMaterial} from '../server/knowledge-materials.mjs';
import {knowledgeLookup} from '../server/knowledge-reference.mjs';
import {adjacentPumpRows,graphSearch,lookupFocus,namedTopic,topicMatch} from '../server/knowledge-graph.mjs';
import {KnowledgeStore} from '../server/knowledge-store.mjs';
import {researchTools} from '../server/membrane-research-tools.mjs';

test('指名检索把标题版号留作范围，按正文定位并保留含空格的原始偏移',()=>{
 const q='根据《电驱动膜装置工艺研发准则》V1.0 查询极水浓度';
 const topic=namedTopic(q);
 assert.equal(topic,'极水浓度');
 const prefix='🧪工况与依据。'.repeat(360);
 const text=prefix+'极 水浓 度见试验记录';
 const hit=topicMatch(text,topic);
 assert.equal(hit.offset,prefix.length);
 assert(hit.score>topicMatch('目录\n极水浓度……10',topic).score);
 assert.equal(topicMatch(null,topic).score,0);
});

test('指名后的设备知识与预算检索均优先返回正文条款，保持版本和原文位置',async t=>{
 const title='电驱动膜装置工艺研发准则';
 const {graph,lookup,research}=await fixture(t,[
  [title+'-V1.0-A目录','目录\n极水浓度……10。膜壳与管道。'],
  [title+'-V1.0-B其他','膜壳与管道。工艺研发准则。'],
  [title+'-V1.0-C正文','管道。极 水浓 度见试验记录。'],
  [title+'-V2.0-其他版本','极水浓度与管道。']
 ]);
 for(const q of [title+' V1.0 极水浓度','《'+title+'》V1.0 极水浓度']){
  const passages=graph(q),sources=lookup(q).sources,combined=research(q);
  for(const rows of [passages,sources,combined.passages,combined.sources]){
   assert.match(rows[0].title,/C正文/);
   assert(rows.every(x=>x.title.includes('V1.0')));
  }
  assert.match(passages[0].quote,/极 水浓 度/);
  assert.match(sources[0].native.text,/极 水浓 度/);
 }
});

async function fixture(t,rows){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'named-source-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const [name,text] of rows)await addMaterial(dir,name+'.docx','实操案例',await Packer.toBuffer(new Document({sections:[{children:[new Paragraph(text)]}]})));
 const store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());
 return {graph:(q,limit,offset)=>graphSearch(store.db,q,limit,offset),lookup:(q,limit,offset)=>knowledgeLookup(dir,{query:q,limit,offset}),research:q=>researchTools(dir).execute('membrane_research',{query:q})};
}
test('指定准则和版次不借同版号其他手册，缺件显式返回，保留真实设备型号',async t=>{
 const title='压力驱动膜装置工艺研发准则';
 const {graph,lookup,research}=await fixture(t,[
  ['变频器反送电指导V2.0','变频器指导V2.0，清洗泵扬程与压力表。'],
  [title+'-V2.01','卷式膜清洗泵扬程，较新修订。'],
  ['电驱动膜装置工艺研发准则-V1.0','电渗析整流电源与膜对数量。']
 ]);
 const q=title+'-V2.0.pdf 清洗泵扬程';
 assert.deepEqual(lookupFocus(q+' YTHN-63').models,['ythn-63']);
 assert.deepEqual(graph(q),[]);assert.deepEqual(lookup(q).sources,[]);
 assert.deepEqual(lookup(q).missingDocuments,[title+'V2.0']);
 assert.match(research(q).warnings.join(''),/未匹配.*V2.0/);
 const mixed=q+' 电驱动膜装置工艺研发准则 V1.0 整流电源';
 assert.equal(graph(mixed).length,1);assert.match(lookup(mixed).sources[0].title,/电驱动/);
 assert.deepEqual(lookup(mixed).missingDocuments,[title+'V2.0']);
});
test('明确机封表优先于泵分类，材料代号命中原段，NBR不误取HNBR',async t=>{
 const title='机械密封材料标识代号一览表';
 const {graph,lookup}=await fixture(t,[
  ['泵手册','离心泵机械密封圈 HNBR。安装维护说明。'],
  ['20181129-'+title,'机械密封材料标识，辅助密封圈 EPDM、NBR，结构件316L。']
 ]);
 for(const q of ['南方泵'+title+' EPDM NBR','辅助密封圈 EPDM NBR','nbr']){
  assert.match(graph(q)[0].title,/标识代号/);assert.match(lookup(q).sources[0].native.text,/辅助密封圈/);
 }
 assert.equal(graph('NBR').length,1);assert.equal(lookup('NBR').sources.length,1);
 assert.equal(graph('HNBR').length,1);
 for(const q of ['《泵手册》 NBR 辅助密封圈','《泵手册》 EPDM/NBR','《机械密封材料标识代号一览表》 FKM']){
   assert.deepEqual(graph(q),[]);assert.deepEqual(lookup(q).sources,[]);
   assert.equal(lookup(q).missingDocuments,undefined);
 }
});

test('书名号限定其他资料，版号后的英文材料代号不会取消版次限制',async t=>{
 const {lookup,graph}=await fixture(t,[
  ['项目密封选材手册-V2.01','离心泵辅助密封圈 EPDM'],
  ['项目密封选材手册-V2.0','离心泵辅助密封圈 EPDM'],
  ['其他泵资料-V2.0','离心泵辅助密封圈 EPDM'],
  ['无图谱概念手册-V2.0','泵辅助密封圈 EPDM'],
  ['工艺元件位号编码规则-V2.01','泵 EPDM']
 ]);
 const raw='《无图谱概念手册》 V2.0 EPDM';
 assert.equal(lookup(raw).sources.length,1);
 assert.deepEqual(graph(raw),[]); // 原文可检索，未建概念的段落不伪造图谱关系。
 for(const q of ['《项目密封选材手册-V2.0.pdf》 EPDM','《项目密封选材手册》 V2.0 EPDM']){
   for(const rows of [graph(q),lookup(q).sources]){
     assert.equal(rows.length,1);assert.match(rows[0].title,/选材手册-V2\.0(?:\.docx)?$/);
   }
 }
 for(const q of ['工艺元件位号编码规则 V2.0 EPDM','《未入库的泵资料》 EPDM']){
   assert.deepEqual(graph(q),[]);assert.equal(lookup(q).missingDocuments.length,1);
 }
});
test('知识问答改写关键词后，手册和图谱仍遵守用户指定版本',async t=>{
 const {createKnowledgeDiagnosis}=await import('../server/knowledge-diagnosis.mjs');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'named-agent-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 await addMaterial(dir,'其他手册V2.0.docx','实操案例',await Packer.toBuffer(new Document({sections:[{children:[new Paragraph('离心泵扬程与流量')] }]})));
 const seen=[];
 const service=createKnowledgeDiagnosis({dataDir:dir,ask:async(...args)=>{
   for(const tool of ['search_manuals','search_coil_graph']){
     const result=await args[6].tools.execute(tool,{query:'离心泵扬程',offset:0});
     const row=JSON.parse(result.contentItems[0].text);
     assert.deepEqual(row.sources,[]);
     assert.deepEqual(row.missingDocuments,['压力驱动膜装置工艺研发准则V2.0']);
     seen.push(tool);
   }
   return {summary:'未找到指定版本。',points:[{text:'需核对准则。',basis:'general',sourceIds:[]}],missingInfo:['压力驱动膜装置工艺研发准则V2.0']};
 }});
 service.start({component:'离心泵',problem:'根据压力驱动膜装置工艺研发准则V2.0核对扬程',mode:'question',requestId:'named_request_test',publicQuery:''});
 for(let i=0;i<200&&service.isRunning();i++)await new Promise(r=>setTimeout(r,10));
 assert.equal(service.status().questions[0].status,'completed');
 assert.deepEqual(seen,['search_manuals','search_coil_graph']);
});

test('多壳数对比先给各案例的命中，分页稳定，版本冲突跟随实际来源',async t=>{
 const family='SW8040-8N40N1-V1H4';
 const rows=[5,8,12,18].flatMap(n=>[1,2,3].map(i=>[
  family+(n===12?'（12）':'('+n+')')+'-图纸'+i,'膜壳增压泵，设计功率，版本冲突，记录'+n+'-'+i
 ]));
 const {graph,lookup,research}=await fixture(t,rows);
 assert.doesNotMatch(research('循环泵功率').warnings.join(' '),/351|12壳历史案例/);
 const q='８、１２、１８壳有哪些版本冲突，增压泵功率';
 for(const read of [graph,(q,l,o)=>lookup(q,l,o).sources]){
  const first=read(q,3,0),second=read(q,3,3);
  assert.equal(new Set(first.map(x=>x.title.split('-图纸')[0])).size,3);
  assert.deepEqual([...first,...second],read(q,6,0));
  assert(first.every(x=>!x.title.includes('(5)')));
 }
 const warnings=research('8壳和12壳的功率冲突').warnings.join(' ');
 assert.match(warnings,/8壳历史案例/);assert.match(warnings,/12壳历史案例/);assert.doesNotMatch(warnings,/18壳/);
 const missing=research('12壳和17壳增压泵').warnings.join(' ');
 assert.match(missing,/17壳.*没有对应/);assert.doesNotMatch(missing,/18壳/);
});
test('普通文件名里的括号编号不能触发标准方案冲突',async t=>{
 const {research}=await fixture(t,[['循环泵手册(12)','膜壳循环泵功率。']]);
 const result=research('循环泵功率');assert(result.sources.length);
 assert.deepEqual(result.warnings,[]);
});

test('完整案例文件名无需书名号，按原表泵行定位，缺失版次不替代',async t=>{
 const stem='SW8040-8N40N1-V1H4(12)-侧进并联-立式多级泵-';
 const material=stem+'工艺材料清单-20251226';
 const prefix='历史摘要提到内循环泵，扬程须核对。'+'说明文字。'.repeat(490);
 const line='A11 4 | C11 立式多级离心泵 | J11 S1PK6001 | K11 内循环泵 | L11 流量150m3/h，扬程28.2m';
 const {research}=await fixture(t,[
  [material,prefix+'\n'+line],
  [stem+'规模计算书',stem+'工艺材料清单 内循环泵 扬程35m'],
  ['20260108-'+stem+'标准装备研发需求表','循环泵扬程未指定。']
 ]);
 for(const title of [material+'.xlsx',stem.replace('(12)','（12）')+'工艺材料清单','《'+material+'》']){
  const r=research(title+' 内循环泵 扬程');
  for(const group of [r.passages,r.sources])assert(group.length&&group.every(x=>x.title===material));
  assert.match(r.sources[0].native.text,/S1PK6001/);
  assert.match(r.passages[0].quote,/S1PK6001/);
 }
 for(const title of [stem+'工艺材料清单-20991231.xlsx','20991231-'+stem+'标准装备研发需求表']){
  const r=research(title+' 循环泵扬程');
  assert.deepEqual(r.sources,[]);assert.deepEqual(r.passages,[]);
  assert(r.warnings.some(x=>x.includes('未匹配')));
 }
 const r=research('20260108-'+stem+'标准装备研发需求表 循环泵');
 assert(r.sources.every(x=>x.title.startsWith('20260108-'))&&r.sources.length);
});

test('预算摘录跨片段补齐同类泵行，偏移可回读，其他设备及不匹配原文不合并',()=>{
 const a='B6 增压泵（配变频电机） | C6 37 | D6 1',b='B7 增压泵（配变频电机） | C7 45 | D7 1';
 const text=['原件📄','B5 输料泵 | C5 11',a,b,'B8 循环泵 | C8 11'].join('\n');
 for(const quote of [a+'\n',b,b.slice(2),a.slice(0,8)]){
  const hit={kind:'sheet',offset:text.indexOf(quote),quote,versionId:'v1',ordinal:3};
  const r=adjacentPumpRows(text,hit);
  assert.equal(r.quote,a+'\n'+b);assert.equal(text.slice(r.offset,r.offset+r.quote.length),r.quote);
  assert.equal(adjacentPumpRows('错版'+text,hit),hit);
  for(const change of [{ocr:true},{kind:'page'}]){
   const other={...hit,...change};assert.equal(adjacentPumpRows(text,other),other);
  }
 }
});
