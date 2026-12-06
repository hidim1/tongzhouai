import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyExternal} from '../server/membrane-external-drawing.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {KnowledgeStore,KNOWLEDGE_PARSER_VERSION} from '../server/knowledge-store.mjs';
import {pairedPumpProof,readPumpRows} from '../server/membrane-drawing-pump-proof.mjs';

const lines=['C19 离心泵 | D19 P,12KW/380V | G19 1 | J19 S1PK5101 | K19 增压泵A',
 'C20 离心泵 | D20 P,22.5KW/380V | G20 1 | J20 S1PK5102 | K20 增压泵B'].join('\n');
const parse=text=>readPumpRows([{ordinal:1,text}]);
test('同一原表的两个独立位号和功率须唯一明确',()=>{
 assert.deepEqual(parse(lines).map(x=>[x.tag,x.kw]),[['S1PK5101',12],['S1PK5102',22.5]]);
 for(const text of [lines.replace('22.5','12'),lines.replace('5102','5101'),lines.replace('G19 1','G19 2'),lines.replace('J20','J19'),lines.replace('P,12KW','P,12KW,15KW'),lines.replace('J19','I19')])assert.equal(parse(text),null);
});
function demo(){
 const rows=[],parts=[],components=[],annotations=[];
 for(const {tag,kw} of parse(lines)){
  const fc=tag.replace('PK','FC');
  for(const t of [tag,fc]){
   rows.push({id:t,tags:[t],section:'增压模块',name:t===fc?'变频器':'增压泵',quantityMode:'count-parts',partIds:[t],spec:kw+' kW'});
   parts.push({id:t,tag:t,quantity:1});
  }
  components.push({id:tag,tags:[tag],position:{x:kw,y:5}},{id:fc,tags:[],connectionProof:{kind:'frequency-control',pumpTags:[tag],pumpId:tag,sourceRefs:['line']}});
  annotations.push({id:'note'+tag,position:{x:kw,y:0},text:'增压泵/'+kw+'kW'});
 }
 for(const name of ['膜壳','膜元件'])rows.push({name,id:name,tags:['S1FM6001'],partIds:[],spec:name==='膜壳'?'8040-4-600psi':'8040',referenceQuantity:name==='膜壳'?1:4,quantityMode:name==='膜壳'?'count-parts':'sum-cores'});
 const scale={rows,projectEquipment:{tagContext:{prefix:'S1'},parts,entries:rows.map(r=>({key:r.id,configuration:'design',quantity:r.referenceQuantity||1,quantityMode:r.quantityMode}))},caseSource:{review:{cores:4}},originalDrawingHash:'hash',pumpProof:{revision:'verified',drawingHash:'hash',pairs:parse(lines)}};
 const view={id:'main',frameRef:'F',title:'1支4芯8040膜壳 主机工艺流程图',components,annotations};
 const answer={rows:rows.map(r=>({rowId:r.id,certainty:'missing',sourceIds:[]}))};
 return {scale,view,answer,run:()=>verifyExternal(scale,view,answer)};
}
test('双增压泵按本图实体计数，独立接线才核变频器，保留复算依据',()=>{
 const f=demo(),r=f.run();
 assert.deepEqual(r.rows.slice(0,4).map(x=>x.quantity),[1,1,1,1]);
 assert.equal(r.mappingRepairs.filter(x=>x.pumpMatch).length,4);
 f.view.components[1].connectionProof.sourceRefs=[];
 assert.deepEqual(f.run().rows.slice(0,4).map(x=>x.quantity),[1,null,1,1]);
});
test('图纸或项目依据冲突、缺选型、无授权旁证时不按顺序或相邻文字猜测',()=>{
 for(const change of [f=>delete f.scale.pumpProof,f=>f.view.annotations[0].position.x=22.5,f=>delete f.view.components[0].position,f=>f.scale.originalDrawingHash='other',f=>f.scale.rows[0].spec='',f=>f.view.annotations[1].text='增压泵/40kW',f=>f.view.components[0].owner='客户',f=>f.scale.repeatedFrameTitles=[f.view.title],f=>f.view.title='2支4芯8040膜壳 主机工艺流程图',f=>Object.assign(f.answer.rows[0],{certainty:'direct',sourceIds:['S1PK5102']})]){
  const f=demo();change(f);assert.deepEqual(f.run().rows.slice(0,4).map(x=>x.quantity),[null,null,null,null]);
 }
});

test('仅从有权读取的同批次活动原件核实位号，索引缺失、版本不同或摘要不符时放弃',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paired-pumps-'));
 const store=new KnowledgeStore({dataDir:dir}),db=store.db,sha='a'.repeat(64),sheet='b'.repeat(64);
 const saved={ZHOUZHI_MEMBER_MODE:process.env.ZHOUZHI_MEMBER_MODE,ZHOUZHI_MEMBER_USERNAME:process.env.ZHOUZHI_MEMBER_USERNAME};
 t.after(()=>{
  for(const [k,v] of Object.entries(saved))if(v===undefined)delete process.env[k];else process.env[k]=v;
  store.close();fs.rmSync(dir,{recursive:true,force:true});
 });
 db.exec("INSERT INTO collections VALUES('c','test','test','organization','backend_only','',NULL,'',''); INSERT INTO imports VALUES('i','c','m','p','a',2,'{}',''); UPDATE collections SET current_import_id='i'");
 for(const [id,hash,file,ext] of [['d',sha,'图/机组-工艺流程图-20261111.dwg','dwg'],['m',sheet,'图/机组-工艺材料清单-20261111.xlsx','xlsx']]){
  db.prepare("INSERT INTO blobs VALUES(?,1,?,'')").run(hash,ext);
  db.prepare("INSERT INTO blob_locations VALUES(?,?,?,'')").run(id,hash,file);
  db.prepare("INSERT INTO documents VALUES(?,'c',?,'','','','[]',?,NULL,'','')").run(id,file,ext);
  db.prepare("INSERT INTO document_versions VALUES(?,?,1,?,?,NULL,'')").run(id,id,hash,id);
  db.prepare("UPDATE documents SET current_version_id=? WHERE id=?").run(id,id);
  db.prepare("INSERT INTO import_items VALUES('i',?,?,?)").run(id,id,id);
 }
 db.prepare("INSERT INTO extractions(id,blob_sha256,parser_version,status) VALUES('e',?,?,'pending')").run(sheet,KNOWLEDGE_PARSER_VERSION);
 const pairedText=lines+'\nC14 袋式过滤器 | F14 台 | G14 6 | I14 图纸确认 | J14 S1FB4101~S1FB4601 | K14 进料管路';
 store.complete(store.claim({blobHash:sheet}),{status:'text_ready',units:[{ordinal:1,kind:'sheet',text:pairedText,status:'text',structured:{}}]});
 const read=()=>pairedPumpProof(dir,sha);
 process.env.ZHOUZHI_MEMBER_MODE='1';process.env.ZHOUZHI_MEMBER_USERNAME='test-member-other';assert.equal(read(),null);
 process.env.ZHOUZHI_MEMBER_USERNAME='zhouzhics';assert.equal(read()?.pairs.length,2);assert.equal(read()?.filters[0].quantity,6);
 assert.equal(pairedPumpProof(dir,'c'.repeat(64)),null);
 for(const sql of ["UPDATE documents SET source_relative_path='图/机组-工艺材料清单-20261112.xlsx' WHERE id='m'","UPDATE collections SET current_import_id=NULL","DELETE FROM import_items WHERE document_id='m'","UPDATE content_units SET text=text||' '","UPDATE extractions SET unit_count=2"]){
  db.exec(sql);assert.equal(read(),null);
  if(sql.startsWith('UPDATE documents'))db.exec("UPDATE documents SET source_relative_path='图/机组-工艺材料清单-20261111.xlsx' WHERE id='m'");
  if(sql.startsWith('UPDATE collections'))db.exec("UPDATE collections SET current_import_id='i'");
  if(sql.startsWith('DELETE'))db.exec("INSERT INTO import_items VALUES('i','m','m','m')");
  if(sql.startsWith('UPDATE content_units'))db.prepare('UPDATE content_units SET text=?').run(pairedText);
 }
});
