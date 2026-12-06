import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {Document,Packer,Paragraph} from 'docx';
import {addMaterial} from '../server/knowledge-materials.mjs';
import {knowledgeLookup} from '../server/knowledge-reference.mjs';
import {caseScope,caseSheetTopic,graphSearch,topicMatch} from '../server/knowledge-graph.mjs';
import {KnowledgeStore} from '../server/knowledge-store.mjs';
import {researchTools} from '../server/membrane-research-tools.mjs';

async function fixture(t,rows){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'named-source-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const [name,text] of rows)await addMaterial(dir,name+'.docx','实操案例',await Packer.toBuffer(new Document({sections:[{children:[new Paragraph(text)]}]})));
 const store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());
 return {graph:(q,limit,offset)=>graphSearch(store.db,q,limit,offset),lookup:(q,limit,offset)=>knowledgeLookup(dir,{query:q,limit,offset}),research:q=>researchTools(dir).execute('membrane_research',{query:q})};
}
const topic=q=>caseSheetTopic(q,caseScope(q));
const stem='SW8040-8N40N1-V1H4(18)-侧进并联-立式多级泵-';
test('仅在指定案例查询泵或比对数据时定位结构行，数值不匹配前缀',()=>{
 for(const q of ['18壳和12壳','输料泵','18壳 pH 3.0 至 8.0'])assert.equal(topic(q),null);
 const t=topic('１８壳 32.4 和 32.5 来源');
 const a='A31 输料泵 | C31 31 | D31 32.45 | E31 7.5';
 assert.equal(topicMatch(a,t).score,0);
 assert.equal(topicMatch(a+'\n'+a.replace('32.45','32.4'),t).offset,a.length+1);
 assert.equal(topicMatch(a,topic('18壳循环泵')).score,0);
});
test('同案不同文件的泵参数分别可见，别称、翻页、缺版和原段位置保持一致',async t=>{
 const prefix='输料泵与循环泵。\n'+'设备说明。'.repeat(540)+'\n';
 const rows=[
  [stem+'规模计算表',prefix+'B70 输料泵 | C70 45 | D70 32.4 | E70 7.5'],
  [stem+'工艺材料清单',prefix+'J13 S1PK4002 | K13 进料泵 | L13 流量45m3/h，扬程32.5m'],
  [stem.replace('(18)','(8)')+'规模计算表',prefix+'B70 输料泵 | C70 45 | D70 99 | E70 7.5']
 ];
 const {graph,lookup}=await fixture(t,rows);
 for(const q of ['18壳供料泵扬程','18壳 输料泵 功率','１８支膜壳 32.4 与 32.5 来源']){
  for(const read of [graph,(q,n,k)=>lookup(q,n,k).sources]){
   const hits=read(q,2,0);
   assert.deepEqual(hits,[...read(q,1,0),...read(q,1,1)]);
   assert.deepEqual(new Set(hits.map(x=>x.title)),new Set(rows.slice(0,2).map(x=>x[0])));
   for(const h of hits){
    const quote=h.quote??h.native.text,offset=h.offset??h.native.offset;
    assert.match(quote,h.title.includes('清单')?/32\.5m/:/D70 32\.4/);
    assert.equal(rows.find(([title])=>title===h.title)[1].slice(offset,offset+quote.length),quote);
   }
  }
 }
 const missing=stem+'规模计算表-20991231.xlsx 输料泵扬程';
 assert.deepEqual(graph(missing),[]);assert.deepEqual(lookup(missing).sources,[]);
});
test('单案未命中时通用泵手册仍可查，明确提示不能用作该案选型',async t=>{
 const {research}=await fixture(t,[['通用泵手册','输料泵流量、扬程与功率'],[stem+'规模计算表','输料泵流量']]);
 const r=research('10壳输料泵扬程');
 assert(r.sources.some(x=>x.title==='通用泵手册'));
 assert.match(r.warnings.join(''),/10壳.*本次结果中命中.*通用手册不能证明/);
 assert(!r.passages.some(x=>x.title.startsWith(stem)));
 assert.doesNotMatch(research('18壳输料泵扬程').warnings.join(''),/未在本次结果中命中/);
});
test('电气表的功率、台数、备用数量不挤掉同案泵工况行',()=>{
 const electrical='A5 膜系统 | B5 输料泵 | C5 15 | D5 1 | E5 0 | F5 15 | G5 12 | H5 380 | I5 连续运行 | J5 变频';
 const duty='B67 输料泵 | C67 测试型号 | D67 42 | E67 39.2 | F67 15';
 assert.equal(topicMatch(electrical+'\n'+duty,topic('18壳进料泵扬程')).offset,electrical.length+1);
});
test('有同壳数案例时仍能按明确型号定位其他来源，查手册不锁定历史表',async t=>{
 const {graph,lookup}=await fixture(t,[
  [stem+'规模计算表','A81 输料泵 | B81 泵甲 | C81 45 | D81 32.4 | E81 7.5'],
  ['泵厂家资料','输料泵 ZQX-725 故障及维护手册']
 ]);
 const q='18壳输料泵 ZQX-725';
 assert.equal(graph(q)[0].title,'泵厂家资料');
 assert.equal(lookup(q).sources[0].title,'泵厂家资料');
 assert(lookup('18壳输料泵维护手册').sources.some(x=>x.title==='泵厂家资料'));
});
test('多案泵对比先给每案一条原始工况，翻页后仍可核对不同版本',async t=>{
 const rows=[12,18].flatMap(n=>[1,2].map(v=>[
  stem.replace('(18)','('+n+')')+'规模计算表-'+v,
  '进料泵扬程。'+'工艺描述。'.repeat(460)+'\nA67 输料泵 | B67 泵甲 | C67 38 | D67 '+(n+v)+' | E67 11'
 ]));
 const {graph,lookup}=await fixture(t,rows);
 for(const read of [graph,(q,n,o)=>lookup(q,n,o).sources]){
  const q='12壳、18壳进料泵扬程比较',first=read(q,2,0),all=read(q,4,0);
  assert.equal(new Set(first.map(h=>h.title.match(/\(\d+\)/)[0])).size,2);
  assert.deepEqual([...first,...read(q,2,2)],all);
  assert.equal(new Set(all.map(h=>h.title)).size,4);
  for(const h of all)assert.match(h.quote??h.native.text,/D67 \d+/);
 }
});
