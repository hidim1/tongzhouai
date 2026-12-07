import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import JSZip from 'jszip';
import {importKnowledgeArchive} from '../scripts/knowledge-import-archive.mjs';
import {KnowledgeStore} from '../server/knowledge-store.mjs';
import {researchTools} from '../server/membrane-research-tools.mjs';

function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'knowledge-archive-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
async function workbook(value='标准品牌与流量依据'){
  const z=new JSZip();
  z.file('xl/workbook.xml','<workbook xmlns:r="r"><sheets><sheet name="标准核算" r:id="rId1"/></sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
  z.file('xl/worksheets/sheet1.xml',`<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${value}</t></is></c><c r="B1"><f>2*3</f><v>6</v></c></row></sheetData></worksheet>`);
  return z.generateAsync({type:'nodebuffer'});
}
async function archive(dir,files,name='input.zip'){
  const z=new JSZip();for(const [n,bytes] of Object.entries(files))z.file(n,bytes);
  const file=path.join(dir,name);fs.writeFileSync(file,await z.generateAsync({type:'nodebuffer'}));return file;
}

test('ZIP import preserves source bytes, formulas and Chinese names; rerun is idempotent and indexed',async t=>{
  const dir=fixture(t),bytes=await workbook(),zip=await archive(dir,{'研发设备资料/品牌统一表.xlsx':bytes});
  const result=await importKnowledgeArchive({archive:zip,dataDir:dir});
  assert.equal(result.files,1);assert.equal(result.statuses.text_ready,1);assert.equal(result.integrity.ok,true);
  const original=path.join(dir,result.snapshot,'原始资料/品牌统一表.xlsx');assert.deepEqual(fs.readFileSync(original),bytes);
  assert.equal(fs.statSync(original).mode&0o777,0o600);
  const second=await importKnowledgeArchive({archive:zip,dataDir:dir});assert.equal(second.unchanged,true);assert.equal(second.extraction.completed,0);
  const tools=researchTools(dir),catalog=tools.execute('membrane_reference_catalog',{offset:0});
  const doc=catalog.documents[0];assert.equal(doc.role,'company_standard');assert.equal(doc.units,1);
  const page=tools.execute('membrane_read_reference',{versionId:doc.versionId,ordinal:1,offset:0});
  assert.match(page.nativeText,/A1=标准品牌/);assert.deepEqual(page.formulaCells,[{address:'B1',formula:'2*3',cachedValue:'6',cachedValueOnly:true}]);
  assert(tools.execute('membrane_research',{query:'品牌'}).sources.length);
  const store=new KnowledgeStore({dataDir:dir});assert.equal(store.status().versions,1);store.close();
  assert.equal(fs.existsSync(path.join(dir,'procurement_price_book.json')),false);
});

test('updated archives retain versions; retries do not parse unrelated pending originals',async t=>{
  const dir=fixture(t),zip=await archive(dir,{'包/品牌统一表.xlsx':await workbook()});
  await importKnowledgeArchive({archive:zip,dataDir:dir});
  const store=new KnowledgeStore({dataDir:dir});
  store.db.exec("UPDATE extractions SET status='pending'");store.close();
  const newer=await archive(dir,{'包/品牌统一表.xlsx':await workbook('品牌与清洗泵新条件')},'new.zip');
  const result=await importKnowledgeArchive({archive:newer,dataDir:dir});assert.equal(result.extraction.completed,1);
  const check=new KnowledgeStore({dataDir:dir});assert.equal(check.status().versions,2);assert(check.status().statuses.some(s=>s.status==='pending'));check.close();
});

test('GB18030 legacy filenames decode without mangling',async t=>{
  const dir=fixture(t),source=path.join(dir,'source.xlsx');fs.writeFileSync(source,await workbook());
  const zip=path.join(dir,'legacy.zip');
  const p=spawnSync('python3',['-c',`import sys,zipfile
class GBInfo(zipfile.ZipInfo):
 def _encodeFilenameFlags(self): return self.filename.encode('gb18030'), self.flag_bits & ~0x800
with zipfile.ZipFile(sys.argv[1],'w') as z:
 z.writestr(GBInfo('研发设备资料/品牌统一表.xlsx'),open(sys.argv[2],'rb').read())
`,zip,source],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);
  const result=await importKnowledgeArchive({archive:zip,dataDir:dir});assert.equal(result.documents[0].title,'品牌统一表');
});

test('Unicode-path ZIP extra fields are compatible with legacy filename flags',async t=>{
  const dir=fixture(t),source=path.join(dir,'source.xlsx');fs.writeFileSync(source,await workbook());
  const zip=path.join(dir,'unicode-extra.zip');
  const p=spawnSync('python3',['-c',`import sys,zipfile,struct,zlib
name='研发设备资料/品牌统一表.xlsx'
raw=name.encode('gb18030')
class GBInfo(zipfile.ZipInfo):
 def _encodeFilenameFlags(self): return raw, self.flag_bits & ~0x800
i=GBInfo(name)
extra=b'\\x01'+struct.pack('<I',zlib.crc32(raw))+name.encode('utf-8')
i.extra=struct.pack('<HH',0x7075,len(extra))+extra
with zipfile.ZipFile(sys.argv[1],'w') as z:
 z.writestr(i,open(sys.argv[2],'rb').read())
`,zip,source],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);
  const result=await importKnowledgeArchive({archive:zip,dataDir:dir});assert.equal(result.documents[0].title,'品牌统一表');
});

test('unsafe archive paths, symlinks, colliding names and unsupported payloads are rejected before import',async t=>{
  const dir=fixture(t);
  for(const [i,entries] of [
    {'../escape.pdf':'bad'}, {'/absolute.pdf':'bad'}, {'包/../escape.pdf':'bad'},
    {'a.PDF':'one','A.pdf':'two'}, {'run.sh':'not executable'},
  ].entries()){
    const zip=await archive(dir,entries,'unsafe'+i+'.zip');
    await assert.rejects(importKnowledgeArchive({archive:zip,dataDir:dir}),/ARCHIVE_/);
  }
  const z=new JSZip();z.file('linked.pdf','../../outside',{unixPermissions:0o120777});const zip=path.join(dir,'link.zip');
  fs.writeFileSync(zip,await z.generateAsync({type:'nodebuffer',platform:'UNIX'}));
  await assert.rejects(importKnowledgeArchive({archive:zip,dataDir:dir}),/ARCHIVE_LINK/);
  assert.equal(fs.existsSync(path.join(dir,'knowledge/knowledge.sqlite3')),false);
});

test('corrupt originals stay registered with actionable failure, never silently marked ready',async t=>{
  const dir=fixture(t),zip=await archive(dir,{'原件/损坏.xlsx':'not a zip'});
  const result=await importKnowledgeArchive({archive:zip,dataDir:dir});
  assert.equal(result.statuses.failed,1);assert.equal(result.extraction.failed,1);assert.match(result.documents[0].error,/LOCAL_EXTRACTION_FAILED/);
  const cli=spawnSync(process.execPath,['scripts/knowledge-import-archive.mjs','--data',dir,'--archive',zip],{encoding:'utf8'});
  assert.equal(cli.status,2,cli.stderr);
  assert(fs.existsSync(path.join(dir,result.snapshot,'原始资料/损坏.xlsx')));
});

test('tampered retained originals are detected on idempotent import',async t=>{
  const dir=fixture(t),zip=await archive(dir,{'资料/品牌统一表.xlsx':await workbook()});
  const result=await importKnowledgeArchive({archive:zip,dataDir:dir});
  fs.writeFileSync(path.join(dir,result.snapshot,'原始资料/品牌统一表.xlsx'),'tampered');
  await assert.rejects(importKnowledgeArchive({archive:zip,dataDir:dir}),/原件校验失败/);
});

test('DWG extraction is a handle-linked text inventory, not topology or an installed-device count',t=>{
  const dir=fixture(t),binary=path.join(dir,'dwgread'),input=path.join(dir,'source.dwg'),out=path.join(dir,'out.json');
  fs.writeFileSync(input,'fixture');
  fs.writeFileSync(binary,`#!/usr/bin/env python3
import sys,json
from pathlib import Path
Path(sys.argv[sys.argv.index('-o')+1]).write_text(json.dumps({'OBJECTS':[{'entity':'MTEXT','handle':[0,2,123],'text':'泵\\\\P需核对流量、扬程及工况'},{'entity':'ATTDEF','handle':[0,2,124],'text_value':'模板属性不是实际设备数量'}]}))
`,{mode:0o700});
  const p=spawnSync('python3',['scripts/knowledge_extract.py',input,out],{encoding:'utf8',env:{...process.env,ZHOUZHI_DWGREAD_BIN:binary}});
  assert.equal(p.status,0,p.stderr);const parsed=JSON.parse(fs.readFileSync(out));
  assert.equal(parsed.status,'text_ready');assert.equal(parsed.units[0].kind,'document');
  assert.equal(parsed.units[0].structured.topologyVerified,false);assert.match(parsed.units[0].text,/#123/);
  assert.match(parsed.notes.join(),/连接关系和设备数量/);
});

test('OCR distinguishes a truly empty sheet from missing raster content or unread values',async t=>{
  const dir=fixture(t),file=path.join(dir,'empty.xlsx'),out=path.join(dir,'ocr.json');
  for(const [xml,blank] of [
    ['<worksheet><sheetData/><pageMargins/><headerFooter/></worksheet>',true],
    ['<worksheet><sheetData/><drawing/></worksheet>',false],
    ['<worksheet><sheetData><row><c><f>1+1</f></c></row></sheetData></worksheet>',false],
    ['<worksheet><sheetData/><headerFooter><oddHeader>标题</oddHeader></headerFooter></worksheet>',false],
  ]){
    const z=new JSZip();z.file('xl/worksheets/sheet1.xml',xml);fs.writeFileSync(file,await z.generateAsync({type:'nodebuffer'}));
    const r=spawnSync('python3',['scripts/knowledge_ocr.py',file,out,'--kind','image','--ordinal','1','--part','xl/worksheets/sheet1.xml','--binary',path.join(dir,'must-not-run')],{encoding:'utf8'});
    if(blank){assert.equal(r.status,0,r.stderr);const value=JSON.parse(fs.readFileSync(out));assert.equal(value.blankCandidate,true);assert.equal(value.metadata.emptyWorksheet,true);assert.equal(value.text,'');}
    else{assert.notEqual(r.status,0);assert.match(r.stderr,/OCR_SLIDE_HAS_NO_RASTER_IMAGE/);}
  }
});
