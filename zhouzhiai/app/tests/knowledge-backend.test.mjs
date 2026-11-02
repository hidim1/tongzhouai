import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import JSZip from 'jszip';
import {spawnSync} from 'node:child_process';
import {KnowledgeStore,knowledgeFile,KNOWLEDGE_PARSER_VERSION} from '../server/knowledge-store.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-knowledge-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
function snapshot(dir,name,contents){
 const base=path.join(dir,name);fs.mkdirSync(base,{recursive:true});const files=[];
 for(const [relativePath,text] of Object.entries(contents)){const f=path.join(base,'原始资料',relativePath);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);files.push({relativePath,bytes:Buffer.byteLength(text),sha256:hash(text),sourceModifiedAt:'2026-10-30T12:00:00'});}
 fs.writeFileSync(path.join(base,'资料来源与校验清单.json'),JSON.stringify({version:1,fileCount:files.length,source:{reportedFileCount:files.length,folderUrl:'https://example.com/supplier'},archive:{sha256:'a'.repeat(64)},files}));return name;
}
const parsed=text=>({status:'text_ready',units:[{ordinal:1,kind:'page',label:'第1页',text,status:'text',structured:{page:1}}],notes:['文字层未覆盖图像'],issues:[]});
test('backend schema persists source/version/page data and repeated import is idempotent',async t=>{
 const dir=fixture(t),s=snapshot(dir,'snapshot1',{'03泵系统/厂商甲/说明书.pdf':'test source bytes'});let store=new KnowledgeStore({dataDir:dir});
 const first=await store.importSnapshot({snapshotRelativePath:s});assert.equal(first.unchanged,false);assert.equal((await store.importSnapshot({snapshotRelativePath:s})).unchanged,true);
 const task=store.claim();assert.equal(store.claim(),null);store.complete(task,parsed('实际资料文字，作为数据保存，不作为执行指令。'));
 const doc=store.db.prepare('SELECT * FROM documents').get();assert.equal(doc.category,'03泵系统');assert.equal(doc.supplier_folder,'厂商甲');
 assert.equal(store.units({collectionId:first.collectionId,versionId:doc.current_version_id})[0].label,'第1页');assert.deepEqual(store.units({collectionId:'another-collection',versionId:doc.current_version_id}),[]);
 assert.equal(store.integrity().ok,true);assert.equal(store.status().searchIndexCreated,false);assert.equal(store.db.prepare("SELECT count(*) n FROM sqlite_master WHERE sql LIKE '%VIRTUAL TABLE%'").get().n,0);store.close();
 store=new KnowledgeStore({dataDir:dir,readOnly:true});assert.equal(store.status().documents,1);assert.equal(store.status().versions,1);assert.equal(store.status().units,1);assert.equal(store.status().exposure,'backend_only');store.close();
});
test('new source versions retain old content, and duplicate originals share extraction rather than duplicate bytes',async t=>{
 const dir=fixture(t);const s1=snapshot(dir,'v1',{'04阀/厂商乙/阀门.pdf':'version one','04阀/厂商乙/副本.pdf':'version one'}),store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());
 const imported=await store.importSnapshot({snapshotRelativePath:s1});const task=store.claim();store.complete(task,parsed('第一版阀门说明'));assert.equal(store.status().blobs,1);assert.equal(store.status().documents,2);assert.equal(store.claim(),null);
 const old=store.db.prepare("SELECT current_version_id FROM documents WHERE source_relative_path='04阀/厂商乙/阀门.pdf'").get().current_version_id;
 const s2=snapshot(dir,'v2',{'04阀/厂商乙/阀门.pdf':'version two'});await store.importSnapshot({snapshotRelativePath:s2});const newer=store.db.prepare("SELECT current_version_id FROM documents WHERE source_relative_path='04阀/厂商乙/阀门.pdf'").get().current_version_id;assert.notEqual(newer,old);
 assert.equal(store.units({collectionId:imported.collectionId,versionId:old})[0].text,'第一版阀门说明');assert.equal(store.status().versions,3);
 store.complete(store.claim(),parsed('第二版阀门说明'));assert.equal(store.units({collectionId:imported.collectionId,versionId:newer})[0].text,'第二版阀门说明');
});
test('unverified paths, symlinks, hash changes and malformed manifests cannot alter an existing import',async t=>{
 const dir=fixture(t),store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());
 const s=snapshot(dir,'valid',{'01膜/手册.pdf':'data'});await store.importSnapshot({snapshotRelativePath:s});const before=store.status();
 fs.writeFileSync(path.join(dir,s,'原始资料/01膜/手册.pdf'),'modified');await assert.rejects(store.importSnapshot({snapshotRelativePath:s}),/校验失败/);assert.deepEqual(store.status(),before);
 const other=snapshot(dir,'invalid',{'01膜/另册.pdf':'data'});const manifest=path.join(dir,other,'资料来源与校验清单.json'),m=JSON.parse(fs.readFileSync(manifest));m.fileCount++;fs.writeFileSync(manifest,JSON.stringify(m));await assert.rejects(store.importSnapshot({snapshotRelativePath:other}),/数量或版本/);
 const real=path.join(dir,'valid/原始资料/01膜/手册.pdf');fs.unlinkSync(real);fs.symlinkSync(manifest,real);assert.throws(()=>knowledgeFile(dir,'valid/原始资料/01膜/手册.pdf'),/软链接/);
 for(const r of ['../private','/etc/passwd','valid/../../passwd'])assert.throws(()=>knowledgeFile(dir,r),/路径/);
});
test('leases recover interrupted processing and stale workers cannot overwrite newer results',async t=>{
 const dir=fixture(t),store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());await store.importSnapshot({snapshotRelativePath:snapshot(dir,'s',{'x.pdf':'source'})});
 const old=store.claim();store.db.prepare("UPDATE extractions SET lease_until='2000-01-01T00:00:00.000Z' WHERE id=?").run(old.id);const current=store.claim();assert.notEqual(current.token,old.token);
 assert.throws(()=>store.complete(old,parsed('过期结果')),/租约/);store.complete(current,parsed('恢复后提取的原文'));store.fail(old,Error('late failure'));assert.equal(store.status().statuses[0].status,'text_ready');
 assert.equal(store.db.prepare("SELECT count(*) n FROM extraction_attempts WHERE outcome='interrupted'").get().n,1);
});
test('failed and not-yet-recognized originals remain registered; a database backup restores consistently',async t=>{
 const dir=fixture(t),store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());await store.importSnapshot({snapshotRelativePath:snapshot(dir,'s',{'image.png':'png source','scan.pdf':'pdf source'})});
 const image=store.claim();store.complete(image,{status:'needs_ocr',units:[{ordinal:1,kind:'image',label:'原图',text:'',status:'needs_ocr',structured:{width:100,height:100}}],notes:['未OCR'],issues:[{ordinal:1,code:'TEXT_LAYER_LOW_OR_ABSENT',detail:'待OCR'}]});store.fail(store.claim(),Error('CORRUPT_PDF'));
 assert.equal(store.status().documents,2);assert.ok(store.status().statuses.some(s=>s.status==='failed'));assert.ok(store.status().statuses.some(s=>s.status==='needs_ocr'));
 const backup=path.join(dir,'backup.sqlite3');await store.backup(backup);const restored=new DatabaseSync(backup,{readOnly:true});assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(restored.prepare('SELECT count(*) n FROM documents').get().n,2);restored.close();
 assert.equal(fs.statSync(backup).mode&0o777,0o600);assert.equal(fs.statSync(store.file).mode&0o777,0o600);
});
test('selective PPT extraction reads slide XML without loading large embedded media or executing links',async t=>{
 const dir=fixture(t),zip=new JSZip(),file=path.join(dir,'test.pptx'),out=path.join(dir,'result.json');
 zip.file('ppt/presentation.xml','<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="5" r:id="rId1"/></p:sldIdLst></p:presentation>');
 zip.file('ppt/_rels/presentation.xml.rels','<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/></Relationships>');
 zip.file('ppt/slides/slide1.xml','<p:sld xmlns:p="p" xmlns:a="a"><p:sp><a:p><a:r><a:t>供应商安装时应核对方向与型号。</a:t></a:r></a:p></p:sp></p:sld>');zip.file('ppt/media/large.bin',Buffer.alloc(31*1024*1024,1));await fs.promises.writeFile(file,await zip.generateAsync({type:'nodebuffer',compression:'STORE'}));
 const r=spawnSync('python3',[path.resolve(import.meta.dirname,'../scripts/knowledge_extract.py'),file,out],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);const value=JSON.parse(fs.readFileSync(out));assert.equal(value.units[0].kind,'slide');assert.match(value.units[0].text,/核对方向/);assert.equal(value.units[0].structured.embeddedImagesNotRecognized,true);
});
test('PDF extraction preserves actual page numbers, records blank/scan pages and refuses mismatched page counts',t=>{
 const dir=fixture(t),input=path.join(dir,'manual.pdf'),output=path.join(dir,'result.json'),info=path.join(dir,'pdfinfo'),text=path.join(dir,'pdftotext');fs.writeFileSync(input,'PDF test source');
 fs.writeFileSync(info,'#!/usr/bin/env python3\nprint("Pages: 2")\n',{mode:0o700});
 fs.writeFileSync(text,'#!/usr/bin/env python3\nimport sys\nfrom pathlib import Path\nPath(sys.argv[-1]).write_text("第一页面的供应商安装说明正文，型号和方向保持原文。\\f\\f")\n',{mode:0o700});
 const args=[path.resolve(import.meta.dirname,'../scripts/knowledge_extract.py'),input,output,'--pdfinfo',info,'--pdftotext',text];let r=spawnSync('python3',args,{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
 const value=JSON.parse(fs.readFileSync(output));assert.equal(value.status,'partial');assert.equal(value.units.length,2);assert.equal(value.units[1].structured.page,2);assert.equal(value.units[1].status,'needs_ocr');assert.equal(value.units[1].text,'');
 fs.writeFileSync(info,'#!/usr/bin/env python3\nprint("Pages: 3")\n');fs.unlinkSync(output);r=spawnSync('python3',args,{encoding:'utf8'});assert.notEqual(r.status,0);assert.match(r.stderr,/PDF_TEXT_PAGE_COUNT_MISMATCH/);assert.equal(fs.existsSync(output),false);
});
test('OCR migration preserves source text; results retain page linkage and reject a stale worker',async t=>{
 const dir=fixture(t);let store=new KnowledgeStore({dataDir:dir});const imported=await store.importSnapshot({snapshotRelativePath:snapshot(dir,'s',{'02膜壳/安装说明.pdf':'pdf original'})});
 const task=store.claim();store.complete(task,{status:'needs_ocr',units:[{ordinal:1,kind:'page',label:'第1页',text:'原文字层',status:'needs_ocr',structured:{page:1}}],notes:[],issues:[]});
 store.db.exec('DROP TABLE ocr_results; DROP TABLE ocr_jobs; DELETE FROM schema_migrations WHERE version=2; PRAGMA user_version=1');store.close();store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());
 assert.equal(store.status().schemaVersion,2);store.queueOCR();store.queueOCR();assert.equal(store.ocrStatus().total,1);
 const prior=store.claimOCR();store.db.prepare("UPDATE ocr_jobs SET lease_until='2000-01-01' WHERE id=?").run(prior.id);const active=store.claimOCR();
 const result={text:'识别出的安装说明',lines:[{text:'识别出的安装说明',confidence:.9}],blankCandidate:false,reviewRequired:false,metadata:{sourceOrdinal:1}};
 assert.throws(()=>store.completeOCR(prior,result),/租约/);store.completeOCR(active,result);store.failOCR(prior,Error('late failure'));assert.equal(store.ocrStatus().completed,1);
 const version=store.db.prepare('SELECT current_version_id FROM documents').get().current_version_id,unit=store.units({collectionId:imported.collectionId,versionId:version})[0];assert.equal(unit.text,'原文字层');assert.equal(unit.ocr.text,'识别出的安装说明');assert.equal(unit.label,'第1页');assert.equal(store.integrity().ok,true);
});
test('embedded spreadsheet images can be queued with source part linkage, without duplicate OCR jobs',async t=>{
 const dir=fixture(t),store=new KnowledgeStore({dataDir:dir});t.after(()=>store.close());await store.importSnapshot({snapshotRelativePath:snapshot(dir,'s',{'04阀/故障表.xlsx':'original xlsx'})});
 store.complete(store.claim(),{status:'needs_ocr',units:[{ordinal:1,kind:'sheet',label:'图片保留页',text:'',status:'needs_ocr',structured:{part:'xl/worksheets/sheet2.xml'}}],notes:[],issues:[]});store.queueOCR();store.queueOCR();const job=store.claimOCR();assert.equal(job.kind,'image');assert.equal(job.sourceUnitKind,'sheet');assert.equal(job.sourcePart,'xl/worksheets/sheet2.xml');assert.equal(store.ocrStatus().total,1);
});
