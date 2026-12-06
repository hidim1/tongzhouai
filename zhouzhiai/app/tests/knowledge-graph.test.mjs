import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {Document,Packer,Paragraph} from 'docx';
import {addMaterial} from '../server/knowledge-materials.mjs';
import {knowledgeLookup} from '../server/knowledge-reference.mjs';
import {graphSearch,indexDocument,reviewEdge} from '../server/knowledge-graph.mjs';
import {KnowledgeStore} from '../server/knowledge-store.mjs';
import {readKnowledgePage} from '../server/knowledge-page.mjs';
import {memberRouteAllowed} from '../server/member-policy.mjs';
const doc=text=>Packer.toBuffer(new Document({sections:[{children:[new Paragraph(text)]}]}));
test('new upload, duplicate, revision and failed replacement preserve the current citable graph',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'coil-graph-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const name='工程核对.docx',category='实操案例',original=await doc('测试原文：根据工作压力核对压力计的测量范围。');
 const add=bytes=>addMaterial(dir,name,category,bytes);
 const a=await add(original);assert.equal(a.revision,1);assert.equal((await add(original)).unchanged,true);
 const store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());
 const rows=graphSearch(store.db,'压力表量程');assert.equal(rows.length,1);
 const p=rows[0];assert.match(p.quote,/压力计/);
 const e={id:p.id,subject:'压力表',predicate:'测量',object:'工作压力'};
 reviewEdge(store,e);assert.equal(graphSearch(store.db,'工作压力')[0].relations[0].subject,'压力表');
 assert.throws(()=>reviewEdge(store,{...e,object:'管径'}));
 await assert.rejects(add(Buffer.from('invalid package')));
 assert.equal(graphSearch(store.db,'量程')[0].versionId,a.versionId);
 const b=await add(await doc('测试新版本：膜芯和膜壳装芯数量必须一致。'));assert.equal(b.revision,2);
 assert.equal(graphSearch(store.db,'量程').length,0);assert.equal(graphSearch(store.db,'膜元件')[0].versionId,b.versionId);
 assert.throws(()=>reviewEdge(store,e));assert.throws(()=>readKnowledgePage(dir,a.versionId,1));
 assert.match(readKnowledgePage(dir,b.versionId,1).nativeText,/膜芯/);
});
test('型号优先定位材料明细，保持壳数范围、完整型号边界和原文偏移',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'model-search-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const name=n=>'SW8040-8N40N1-V1H4('+n+')-工艺材料清单.docx';
 const line='温度传感器 GDM2/231.8.50，压力表 YTHN-63，仪表规格与接口。';
 const prefix='温度和压力表的安装说明，按工程图纸检查。'.repeat(180);
 await addMaterial(dir,name(18),'实操案例',await doc(prefix+line));
 await addMaterial(dir,name(8),'实操案例',await doc(line+'另一工程'));
 await addMaterial(dir,'压力表安装手册.docx','实操案例',await doc('压力表 YTHN-630 安装和压力表量程。温度传感器 GDM2/231.8.500。'));
 const store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());
 for(const query of ['18壳 YTHN-63 压力表','18壳 GDM2 温度传感器','18壳 gdm2/231.8.50','YTHN-63 压力表安装']){
  const hits=graphSearch(store.db,query);
  assert(hits[0].quote.includes('YTHN-63，'),query);
  const sources=knowledgeLookup(dir,{query}).sources;
  assert(sources[0].native.text.includes('YTHN-63，'),query);
  if(query.startsWith('18')){
   assert(![...hits,...sources].some(x=>x.title.includes('(8)')));
   const excerpt=sources[0].native;assert(excerpt.offset>1800);
   assert.equal((prefix+line).slice(excerpt.offset,excerpt.offset+excerpt.text.length),excerpt.text);
  }
 }
 // A task about a process concept can still find its passage by an exact
 // instrument model even when only a different graph concept was indexed.
 await addMaterial(dir,'附件.docx','实操案例',await doc('膜壳连接图附件中有 ZZZ-900，安装按图核实。'));
 assert.match(graphSearch(store.db,'ZZZ-900 温度计')[0].quote,/ZZZ-900/);
});
test('精确壳数隔离不同工程，重新索引保留人工关系和原文编号',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'case-search-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const n of [5,8,18])await addMaterial(dir,'SW8040-8N40N1-V1H4('+n+')-规模计算书.docx','实操案例',await doc('膜壳与输料泵，工作压力和压力表，汽蚀余量 NPSH，案例 '+n));
 const store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());
 const [p]=graphSearch(store.db,'5壳 输料泵');
 assert.match(p.title,/H4\(5\)/);
 assert.equal(graphSearch(store.db,'5、8壳 输料泵').length,2);
 assert.equal(graphSearch(store.db,'12只膜壳 输料泵').length,0);
 assert.equal(knowledgeLookup(dir,{query:'5壳 输料泵'}).sources.length,1);
 reviewEdge(store,{id:p.id,subject:'压力表',predicate:'测量',object:'工作压力'});
 store.db.prepare('DELETE FROM coil_terms WHERE passage=? AND term=?').run(p.id,'汽蚀余量');
 store.db.prepare('UPDATE coil_passages SET concepts=? WHERE id=?').run(JSON.stringify(['压力表','工作压力']),p.id);
 indexDocument(store,p.versionId);indexDocument(store,p.versionId);
 const recovered=graphSearch(store.db,'5壳 NPSH')[0];
 assert.equal(recovered.id,p.id);assert.equal(recovered.relations.length,1);
});
test('only entitled users can read sources and all member writes to graph or materials are denied',()=>{
 for(const username of ['zhouzhics','test-member-other']){
  const user={username,role:'member'};
  for(const route of ['graph','page'])assert.equal(memberRouteAllowed({path:'/api/knowledge/'+route,method:'GET'},user),username==='zhouzhics');
  for(const route of ['admin/materials','admin/materials/index','admin/graph'])for(const method of ['GET','POST'])assert.equal(memberRouteAllowed({path:'/api/knowledge/'+route,method},user),false);
 }
});
