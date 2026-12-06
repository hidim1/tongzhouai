// Backend-only library. No HTTP routes, assistant context, embeddings or search index.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync,backup as sqliteBackup} from 'node:sqlite';
export const KNOWLEDGE_PARSER_VERSION='supplier-text-v1';
const now=()=>new Date().toISOString();
const hash=value=>createHash('sha256').update(value).digest('hex');
const json=value=>JSON.stringify(value??{});
const identifier=(prefix,value)=>prefix+'-'+hash(value).slice(0,32);
const validRelative=value=>typeof value==='string'&&value.length>0&&!value.includes('\\')&&!value.includes('\0')&&!path.isAbsolute(value)&&!value.split('/').some(p=>!p||p==='.'||p==='..');
export function knowledgeFile(dataDir,relative){
 if(!validRelative(relative))throw Error('资料路径无效');
 let current=dataDir;
 if(!fs.statSync(dataDir).isDirectory()||fs.lstatSync(dataDir).isSymbolicLink())throw Error('资料目录无效');
 for(const piece of relative.split('/')){current=path.join(current,piece);if(fs.lstatSync(current).isSymbolicLink())throw Error('资料路径不允许软链接');}
 if(!fs.statSync(current).isFile())throw Error('资料文件不存在');
 return current;
}
export async function hashKnowledgeFile(file){
 const h=createHash('sha256');for await(const bytes of fs.createReadStream(file))h.update(bytes);return h.digest('hex');
}
const schema=`
CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL) STRICT;
CREATE TABLE collections(id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope='organization'), exposure TEXT NOT NULL CHECK(exposure='backend_only'), source_url TEXT NOT NULL, current_import_id TEXT REFERENCES imports(id) DEFERRABLE INITIALLY DEFERRED, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
CREATE TABLE imports(id TEXT PRIMARY KEY, collection_id TEXT NOT NULL REFERENCES collections(id), manifest_sha256 TEXT NOT NULL, snapshot_path TEXT NOT NULL, archive_sha256 TEXT NOT NULL, expected_files INTEGER NOT NULL CHECK(expected_files>=0), source_json TEXT NOT NULL CHECK(json_valid(source_json)), imported_at TEXT NOT NULL, UNIQUE(collection_id,manifest_sha256)) STRICT;
CREATE TABLE blobs(sha256 TEXT PRIMARY KEY CHECK(length(sha256)=64), bytes INTEGER NOT NULL CHECK(bytes>=0), extension TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
CREATE TABLE blob_locations(id TEXT PRIMARY KEY, blob_sha256 TEXT NOT NULL REFERENCES blobs(sha256), data_relative_path TEXT NOT NULL UNIQUE, verified_at TEXT NOT NULL) STRICT;
CREATE TABLE documents(id TEXT PRIMARY KEY, collection_id TEXT NOT NULL REFERENCES collections(id), source_relative_path TEXT NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL, supplier_folder TEXT, folders_json TEXT NOT NULL CHECK(json_valid(folders_json)), extension TEXT NOT NULL, current_version_id TEXT REFERENCES document_versions(id) DEFERRABLE INITIALLY DEFERRED, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(collection_id,source_relative_path)) STRICT;
CREATE TABLE document_versions(id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id), revision INTEGER NOT NULL CHECK(revision>0), blob_sha256 TEXT NOT NULL REFERENCES blobs(sha256), first_location_id TEXT NOT NULL REFERENCES blob_locations(id), source_modified_at TEXT, recorded_at TEXT NOT NULL, UNIQUE(document_id,revision)) STRICT;
CREATE TABLE import_items(import_id TEXT NOT NULL REFERENCES imports(id), document_id TEXT NOT NULL REFERENCES documents(id), version_id TEXT NOT NULL REFERENCES document_versions(id), location_id TEXT NOT NULL REFERENCES blob_locations(id), PRIMARY KEY(import_id,document_id)) STRICT;
CREATE TABLE extractions(id TEXT PRIMARY KEY, blob_sha256 TEXT NOT NULL REFERENCES blobs(sha256), parser_version TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','running','text_ready','partial','needs_ocr','media_only','failed')), attempts INTEGER NOT NULL DEFAULT 0, lease_token TEXT, lease_until TEXT, next_retry_at TEXT, text_characters INTEGER NOT NULL DEFAULT 0, unit_count INTEGER NOT NULL DEFAULT 0, notes_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(notes_json)), metadata_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata_json)), completed_at TEXT, last_error TEXT, UNIQUE(blob_sha256,parser_version)) STRICT;
CREATE TABLE extraction_attempts(id TEXT PRIMARY KEY, extraction_id TEXT NOT NULL REFERENCES extractions(id), lease_token TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT, outcome TEXT NOT NULL CHECK(outcome IN ('running','completed','failed','interrupted')), error TEXT) STRICT;
CREATE TABLE content_units(id TEXT PRIMARY KEY, extraction_id TEXT NOT NULL REFERENCES extractions(id), ordinal INTEGER NOT NULL CHECK(ordinal>0), kind TEXT NOT NULL CHECK(kind IN ('page','slide','sheet','document','image','media')), label TEXT NOT NULL, text TEXT NOT NULL, text_sha256 TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('text','needs_ocr','media_only')), structured_json TEXT NOT NULL CHECK(json_valid(structured_json)), UNIQUE(extraction_id,ordinal)) STRICT;
CREATE TABLE processing_issues(id TEXT PRIMARY KEY, extraction_id TEXT NOT NULL REFERENCES extractions(id), unit_ordinal INTEGER, code TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
CREATE INDEX version_document ON document_versions(document_id,revision);
CREATE INDEX location_blob ON blob_locations(blob_sha256);
CREATE INDEX extraction_queue ON extractions(status,parser_version,next_retry_at);
CREATE INDEX unit_source ON content_units(extraction_id,ordinal);
CREATE INDEX import_collection ON imports(collection_id,imported_at);
`;
export class KnowledgeStore{
 constructor({dataDir,readOnly=false}){
  this.dataDir=path.resolve(dataDir);this.readOnly=readOnly;
  if(!fs.existsSync(this.dataDir)||!fs.statSync(this.dataDir).isDirectory()||fs.lstatSync(this.dataDir).isSymbolicLink())throw Error('外盘数据目录未就绪，不在其他目录创建数据库');
  const dir=path.join(this.dataDir,'knowledge');
  if(!fs.existsSync(dir)&&!readOnly)fs.mkdirSync(dir,{mode:0o700});
  if(!fs.existsSync(dir)||fs.lstatSync(dir).isSymbolicLink())throw Error('知识数据目录无效');
  this.file=path.join(dir,'knowledge.sqlite3');
  if(fs.existsSync(this.file)&&fs.lstatSync(this.file).isSymbolicLink())throw Error('数据库路径无效');
  this.db=new DatabaseSync(this.file,{readOnly});this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=10000;');
  if(!readOnly){
   this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
   const version=this.db.prepare('PRAGMA user_version').get().user_version;
   if(version===0)this.transaction(()=>{this.db.exec(schema);this.db.prepare('INSERT INTO schema_migrations VALUES(1,?)').run(now());this.db.exec('PRAGMA user_version=1;');});
   else if(version!==1&&version!==2)throw Error('知识数据库版本不匹配');
   if(this.db.prepare('PRAGMA user_version').get().user_version<2)this.transaction(()=>{
    this.db.exec(`CREATE TABLE ocr_jobs(id TEXT PRIMARY KEY, blob_sha256 TEXT NOT NULL REFERENCES blobs(sha256), source_unit_id TEXT REFERENCES content_units(id) ON DELETE SET NULL, kind TEXT NOT NULL CHECK(kind IN ('page','image','slide')), ordinal INTEGER NOT NULL CHECK(ordinal>0), engine_version TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','running','completed','failed')), attempts INTEGER NOT NULL DEFAULT 0, lease_token TEXT, lease_until TEXT, last_error TEXT, created_at TEXT NOT NULL, completed_at TEXT, UNIQUE(blob_sha256,kind,ordinal,engine_version)) STRICT;
    CREATE TABLE ocr_results(job_id TEXT PRIMARY KEY REFERENCES ocr_jobs(id), text TEXT NOT NULL, text_sha256 TEXT NOT NULL, lines_json TEXT NOT NULL CHECK(json_valid(lines_json)), blank_candidate INTEGER NOT NULL CHECK(blank_candidate IN (0,1)), review_required INTEGER NOT NULL CHECK(review_required IN (0,1)), metadata_json TEXT NOT NULL CHECK(json_valid(metadata_json)), created_at TEXT NOT NULL) STRICT;
    CREATE INDEX ocr_queue ON ocr_jobs(status,lease_until);`);
    this.db.prepare('INSERT INTO schema_migrations VALUES(2,?)').run(now());this.db.exec('PRAGMA user_version=2');
   });
   fs.chmodSync(this.file,0o600);
  }else if(![1,2].includes(this.db.prepare('PRAGMA user_version').get().user_version))throw Error('知识数据库版本不匹配');
 }
 transaction(fn){if(this.db.isTransaction)return fn();this.db.exec('BEGIN IMMEDIATE');try{const value=fn();this.db.exec('COMMIT');return value;}catch(error){this.db.exec('ROLLBACK');throw error;}}
 async importSnapshot({snapshotRelativePath,slug='supplier-manuals',name='供应商说明书资料库',afterImport}){
  if(!/^[a-z][a-z0-9-]{0,63}$/.test(slug)||!validRelative(snapshotRelativePath))throw Error('资料集合无效');
  const manifestFile=knowledgeFile(this.dataDir,snapshotRelativePath+'/资料来源与校验清单.json');
  const bytes=fs.readFileSync(manifestFile),manifest=JSON.parse(bytes);
  if(manifest.version!==1||!Array.isArray(manifest.files)||manifest.fileCount!==manifest.files.length||manifest.fileCount!==manifest.source?.reportedFileCount||!/^([a-f0-9]{64})$/.test(manifest.archive?.sha256))throw Error('资料清单数量或版本无法核对');
  const collectionId=identifier('collection',slug),manifestHash=hash(bytes),seen=new Set(),prepared=[];
  // Verify every file before any import rows are committed. Never trust a supplied hash alone.
  for(const f of manifest.files){
   if(!validRelative(f.relativePath)||seen.has(f.relativePath.normalize('NFC'))||!/^[a-f0-9]{64}$/.test(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<0)throw Error('资料清单包含无效项目');
   seen.add(f.relativePath.normalize('NFC'));
   const relative=snapshotRelativePath+'/原始资料/'+f.relativePath,file=knowledgeFile(this.dataDir,relative);
   if(fs.statSync(file).size!==f.bytes||await hashKnowledgeFile(file)!==f.sha256)throw Error('原件校验失败：'+f.relativePath);
   prepared.push({...f,location:relative});
  }
  return this.transaction(()=>{
   const prior=this.db.prepare('SELECT * FROM imports WHERE collection_id=? AND manifest_sha256=?').get(collectionId,manifestHash);
   if(prior)return {importId:prior.id,collectionId,files:prepared.length,unchanged:true};
   const timestamp=now(),importId='import-'+randomUUID();
   this.db.prepare("INSERT INTO collections VALUES(?,?,?,'organization','backend_only',?,NULL,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,source_url=excluded.source_url,updated_at=excluded.updated_at").run(collectionId,slug,name,manifest.source.folderUrl||'',timestamp,timestamp);
   this.db.prepare('INSERT INTO imports VALUES(?,?,?,?,?,?,?,?)').run(importId,collectionId,manifestHash,snapshotRelativePath,manifest.archive.sha256,prepared.length,json(manifest.source),timestamp);
   for(const f of prepared){
    const parts=f.relativePath.split('/'),extension=path.extname(f.relativePath).toLowerCase(),documentId=identifier('document',collectionId+'\0'+f.relativePath.normalize('NFC')),locationId=identifier('location',f.location),category=parts.length>1?parts[0]:'供应商名录',supplier=parts.length>2?parts[1]:null,title=path.basename(f.relativePath,path.extname(f.relativePath));
    this.db.prepare('INSERT INTO blobs VALUES(?,?,?,?) ON CONFLICT(sha256) DO NOTHING').run(f.sha256,f.bytes,extension,timestamp);
    const blob=this.db.prepare('SELECT bytes FROM blobs WHERE sha256=?').get(f.sha256);if(blob.bytes!==f.bytes)throw Error('原件长度不匹配');
    const location=this.db.prepare('SELECT blob_sha256 FROM blob_locations WHERE data_relative_path=?').get(f.location);
    if(location&&location.blob_sha256!==f.sha256)throw Error('原件路径已被其他版本占用，请保留新快照');
    this.db.prepare('INSERT INTO blob_locations VALUES(?,?,?,?) ON CONFLICT(data_relative_path) DO UPDATE SET verified_at=excluded.verified_at').run(locationId,f.sha256,f.location,timestamp);
    this.db.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?,?,?,NULL,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at').run(documentId,collectionId,f.relativePath,title,category,supplier,json(parts.slice(0,-1)),extension,timestamp,timestamp);
    let version=this.db.prepare('SELECT v.* FROM documents d JOIN document_versions v ON v.id=d.current_version_id WHERE d.id=?').get(documentId);
    if(!version||version.blob_sha256!==f.sha256){
     const id='version-'+randomUUID(),revision=(version?.revision||0)+1;
     this.db.prepare('INSERT INTO document_versions VALUES(?,?,?,?,?,?,?)').run(id,documentId,revision,f.sha256,locationId,f.sourceModifiedAt||null,timestamp);
     this.db.prepare('UPDATE documents SET current_version_id=? WHERE id=?').run(id,documentId);version={id};
    }
    this.db.prepare('INSERT INTO import_items VALUES(?,?,?,?)').run(importId,documentId,version.id,locationId);
    this.db.prepare("INSERT INTO extractions(id,blob_sha256,parser_version,status) VALUES(?,?,?,'pending') ON CONFLICT(blob_sha256,parser_version) DO NOTHING").run('extraction-'+randomUUID(),f.sha256,KNOWLEDGE_PARSER_VERSION);
   }
   this.db.prepare('UPDATE collections SET current_import_id=?,updated_at=? WHERE id=?').run(importId,timestamp,collectionId);
   afterImport?.(collectionId);
   return {importId,collectionId,files:prepared.length,unchanged:false};
  });
 }
 claim({leaseMs=300000,parserVersion=KNOWLEDGE_PARSER_VERSION,retryFailed=false,blobHash=null}={}){
  return this.transaction(()=>{
   const timestamp=now();
   const selected=this.db.prepare("SELECT e.*,b.extension FROM extractions e JOIN blobs b ON b.sha256=e.blob_sha256 WHERE e.parser_version=? AND (? IS NULL OR e.blob_sha256=?) AND (e.status='pending' OR (e.status='running' AND e.lease_until<?) OR (?=1 AND e.status='failed' AND e.attempts<3)) AND EXISTS(SELECT 1 FROM blob_locations l WHERE l.blob_sha256=e.blob_sha256) ORDER BY e.rowid LIMIT 1").get(parserVersion,blobHash,blobHash,timestamp,retryFailed?1:0);
   if(!selected)return null;
   if(selected.status==='running')this.db.prepare("UPDATE extraction_attempts SET outcome='interrupted',finished_at=? WHERE extraction_id=? AND outcome='running'").run(timestamp,selected.id);
   const token=randomUUID(),attemptId='attempt-'+randomUUID();
   this.db.prepare("UPDATE extractions SET status='running',lease_token=?,lease_until=?,attempts=attempts+1,last_error=NULL WHERE id=?").run(token,new Date(Date.now()+leaseMs).toISOString(),selected.id);
   this.db.prepare("INSERT INTO extraction_attempts VALUES(?,?,?,?,NULL,'running',NULL)").run(attemptId,selected.id,token,timestamp);
   const locations=this.db.prepare('SELECT data_relative_path FROM blob_locations WHERE blob_sha256=? ORDER BY verified_at DESC').all(selected.blob_sha256).map(l=>l.data_relative_path);
   return {...selected,token,attemptId,locations};
  });
 }
 complete(task,result){
  const states=new Set(['text_ready','partial','needs_ocr','media_only']);
  if(!states.has(result.status)||!Array.isArray(result.units)||result.units.length>20000||result.units.some((u,i)=>u.ordinal!==i+1||!['page','slide','sheet','document','image','media'].includes(u.kind)||!['text','needs_ocr','media_only'].includes(u.status)||typeof u.text!=='string'||u.text.length>4*1024*1024))throw Error('提取结果无效');
  return this.transaction(()=>{
   const active=this.db.prepare("SELECT id FROM extractions WHERE id=? AND status='running' AND lease_token=?").get(task.id,task.token);if(!active)throw Error('资料处理租约已失效');
   this.db.prepare('DELETE FROM content_units WHERE extraction_id=?').run(task.id);this.db.prepare('DELETE FROM processing_issues WHERE extraction_id=?').run(task.id);
   for(const u of result.units)this.db.prepare('INSERT INTO content_units VALUES(?,?,?,?,?,?,?,?,?)').run('unit-'+randomUUID(),task.id,u.ordinal,u.kind,u.label||'',u.text,hash(u.text),u.status,json(u.structured));
   for(const issue of result.issues||[])this.db.prepare('INSERT INTO processing_issues VALUES(?,?,?,?,?,?)').run('issue-'+randomUUID(),task.id,issue.ordinal??null,issue.code,String(issue.detail),now());
   this.db.prepare('UPDATE extractions SET status=?,lease_token=NULL,lease_until=NULL,text_characters=?,unit_count=?,notes_json=?,metadata_json=?,completed_at=?,last_error=NULL WHERE id=?').run(result.status,result.units.reduce((n,u)=>n+u.text.length,0),result.units.length,json(result.notes||[]),json(result.metadata||{}),now(),task.id);
   this.db.prepare("UPDATE extraction_attempts SET outcome='completed',finished_at=? WHERE id=? AND lease_token=?").run(now(),task.attemptId,task.token);
  });
 }
 fail(task,error){
  return this.transaction(()=>{
   const message=String(error?.message||error).slice(0,1000),result=this.db.prepare("UPDATE extractions SET status='failed',lease_token=NULL,lease_until=NULL,last_error=? WHERE id=? AND status='running' AND lease_token=?").run(message,task.id,task.token);
   if(result.changes)this.db.prepare("UPDATE extraction_attempts SET outcome='failed',finished_at=?,error=? WHERE id=?").run(now(),message,task.attemptId);
  });
 }
 units({collectionId,versionId,offset=0,limit=50}){
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>200)throw Error('读取范围无效');
  const rows=this.db.prepare('SELECT u.* FROM document_versions v JOIN documents d ON d.id=v.document_id JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=? JOIN content_units u ON u.extraction_id=e.id WHERE d.collection_id=? AND v.id=? ORDER BY u.ordinal LIMIT ? OFFSET ?').all(KNOWLEDGE_PARSER_VERSION,collectionId,versionId,limit,offset);
  if(this.db.prepare('PRAGMA user_version').get().user_version<2)return rows;
  return rows.map(u=>({...u,ocr:this.db.prepare("SELECT j.status,r.text,r.text_sha256,r.lines_json,r.review_required,r.blank_candidate FROM ocr_jobs j LEFT JOIN ocr_results r ON r.job_id=j.id WHERE j.source_unit_id=? AND j.engine_version='mac-text-v1'").get(u.id)||null}));
 }
 queueOCR(blobHash=null){return this.transaction(()=>{
  const rows=this.db.prepare("SELECT u.id,e.blob_sha256,u.kind,u.ordinal FROM content_units u JOIN extractions e ON e.id=u.extraction_id WHERE e.parser_version=? AND (? IS NULL OR e.blob_sha256=?) AND u.status='needs_ocr' AND u.kind IN ('page','image','slide','sheet')").all(KNOWLEDGE_PARSER_VERSION,blobHash,blobHash);let created=0;
  for(const u of rows){if(u.kind==='sheet')u.kind='image';const id=identifier('ocr',json([u.blob_sha256,u.kind,u.ordinal,'mac-text-v1']));created+=this.db.prepare("INSERT INTO ocr_jobs VALUES(?,?,?,?,?,'mac-text-v1','pending',0,NULL,NULL,NULL,?,NULL) ON CONFLICT(blob_sha256,kind,ordinal,engine_version) DO UPDATE SET source_unit_id=excluded.source_unit_id").run(id,u.blob_sha256,u.id,u.kind,u.ordinal,now()).changes;}
  return {eligible:rows.length,registered:created};
 });}
 claimOCR(blobHash=null){return this.transaction(()=>{
  const row=this.db.prepare("SELECT * FROM ocr_jobs WHERE (? IS NULL OR blob_sha256=?) AND (status='pending' OR (status='running' AND lease_until<?)) ORDER BY rowid LIMIT 1").get(blobHash,blobHash,now());if(!row)return null;
  const token=randomUUID();this.db.prepare("UPDATE ocr_jobs SET status='running',attempts=attempts+1,lease_token=?,lease_until=?,last_error=NULL WHERE id=?").run(token,new Date(Date.now()+600000).toISOString(),row.id);
  const source=this.db.prepare('SELECT kind,structured_json FROM content_units WHERE id=?').get(row.source_unit_id);
  return {...row,token,sourcePart:source?JSON.parse(source.structured_json).part||'':'',sourceUnitKind:source?.kind||row.kind,locations:this.db.prepare('SELECT data_relative_path FROM blob_locations WHERE blob_sha256=? ORDER BY verified_at DESC').all(row.blob_sha256).map(l=>l.data_relative_path)};
 });}
 completeOCR(task,result){
  if(typeof result.text!=='string'||result.text.length>4*1024*1024||!Array.isArray(result.lines)||result.lines.length>50000||typeof result.reviewRequired!=='boolean'||typeof result.blankCandidate!=='boolean')throw Error('文字识别结果无效');
  return this.transaction(()=>{
   if(!this.db.prepare("SELECT id FROM ocr_jobs WHERE id=? AND status='running' AND lease_token=?").get(task.id,task.token))throw Error('文字识别任务租约已失效');
   this.db.prepare('INSERT INTO ocr_results VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(job_id) DO UPDATE SET text=excluded.text,text_sha256=excluded.text_sha256,lines_json=excluded.lines_json,blank_candidate=excluded.blank_candidate,review_required=excluded.review_required,metadata_json=excluded.metadata_json,created_at=excluded.created_at').run(task.id,result.text,hash(result.text),json(result.lines),result.blankCandidate?1:0,result.reviewRequired?1:0,json(result.metadata||{}),now());
   this.db.prepare("UPDATE ocr_jobs SET status='completed',lease_token=NULL,lease_until=NULL,last_error=NULL,completed_at=? WHERE id=?").run(now(),task.id);
  });
 }
 failOCR(task,error){this.db.prepare("UPDATE ocr_jobs SET status='failed',lease_token=NULL,lease_until=NULL,last_error=? WHERE id=? AND status='running' AND lease_token=?").run(String(error.message||error).slice(0,1000),task.id,task.token);}
 ocrStatus(){
  if(this.db.prepare('PRAGMA user_version').get().user_version<2)return {total:0,completed:0,running:0,pending:0,failed:0,reviewRequired:0};
  const rows=Object.fromEntries(this.db.prepare("SELECT status,count(*) n FROM ocr_jobs WHERE engine_version='mac-text-v1' GROUP BY status").all().map(r=>[r.status,r.n]));
  return {total:Object.values(rows).reduce((a,b)=>a+b,0),completed:rows.completed||0,running:rows.running||0,pending:rows.pending||0,failed:rows.failed||0,reviewRequired:this.db.prepare('SELECT count(*) n FROM ocr_results WHERE review_required=1').get().n};
 }
 status(){
  return {schemaVersion:this.db.prepare('PRAGMA user_version').get().user_version,ocr:this.ocrStatus(),exposure:'backend_only',assistantConnected:false,searchIndexCreated:false,collections:this.db.prepare('SELECT id,slug,name,current_import_id FROM collections').all(),documents:this.db.prepare('SELECT count(*) n FROM documents').get().n,versions:this.db.prepare('SELECT count(*) n FROM document_versions').get().n,blobs:this.db.prepare('SELECT count(*) n FROM blobs').get().n,sourceBytes:this.db.prepare('SELECT coalesce(sum(bytes),0) n FROM blobs').get().n,statuses:this.db.prepare('SELECT status,count(*) count FROM extractions WHERE parser_version=? GROUP BY status').all(KNOWLEDGE_PARSER_VERSION),units:this.db.prepare('SELECT count(*) n FROM content_units').get().n,textCharacters:this.db.prepare('SELECT coalesce(sum(text_characters),0) n FROM extractions WHERE parser_version=?').get(KNOWLEDGE_PARSER_VERSION).n,issues:this.db.prepare('SELECT code,count(*) count FROM processing_issues GROUP BY code').all()};
 }
 integrity(){const result=this.db.prepare('PRAGMA integrity_check').all(),foreign=this.db.prepare('PRAGMA foreign_key_check').all();return {ok:result.length===1&&result[0].integrity_check==='ok'&&!foreign.length,foreignKeyErrors:foreign.length};}
 async backup(target){
  if(path.resolve(target)===this.file||fs.existsSync(target))throw Error('备份目标已存在');
  await sqliteBackup(this.db,target);fs.chmodSync(target,0o600);return target;
 }
 close(){if(!this.readOnly)this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');this.db.close();}
}
