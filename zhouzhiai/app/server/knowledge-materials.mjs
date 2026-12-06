import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import multer from 'multer';
import {getDocumentProxy,extractText} from 'unpdf';
import {KnowledgeStore,KNOWLEDGE_PARSER_VERSION} from './knowledge-store.mjs';
import {indexDocument,graphSearch,reviewEdge} from './knowledge-graph.mjs';
import {scheduleMaterialOCR} from './knowledge-upload-ocr.mjs';
import {readKnowledgePage} from './knowledge-page.mjs';
import {knowledgeAvailable} from './knowledge-reference.mjs';
import {knowledgeAllowed} from './member-permissions.mjs';
const parse=promisify(execFile);
const categories=['工艺研发准则','实操案例','规模计算表','供应商手册','其他工艺资料'];
const digest=b=>createHash('sha256').update(b).digest('hex');
async function extract(file,bytes){
  if(path.extname(file).toLowerCase()==='.pdf'){
    const pdf=await getDocumentProxy(new Uint8Array(bytes));
    try{
      if(pdf.numPages>2500)throw Error('页数过多');
      const {text}=await extractText(pdf,{mergePages:false});
      const units=text.map((value,i)=>({ordinal:i+1,kind:'page',label:'第'+(i+1)+'页',text:value,status:value.trim().length>=12?'text':'needs_ocr'}));
      return {units,status:units.every(u=>u.status==='text')?'text_ready':units.some(u=>u.status==='text')?'partial':'needs_ocr'};
    }finally{if(typeof pdf.destroy==='function')await pdf.destroy();else await pdf.loadingTask?.destroy();}
  }
  const result=file+'.json';
  try{
    await parse(process.env.ZHOUZHI_PYTHON||'python3',[fileURLToPath(new URL('../scripts/knowledge_extract.py',import.meta.url)),file,result],{timeout:180000,maxBuffer:65536});
    if((await fs.stat(result)).size>128*1024*1024)throw Error('解析结果过大');
    return JSON.parse(await fs.readFile(result,'utf8'));
  }finally{await fs.rm(result,{force:true});}
}
export async function addMaterial(dataDir,name,category,bytes){
  if(typeof name!=='string'||name.length>180||/[\\/\x00-\x1f]/.test(name)||!name.trim()||!categories.includes(category)||!bytes?.length||bytes.length>40*1024*1024||! /\.(pdf|docx|xlsx|pptx)$/i.test(name))throw Error('请选择资料类别和有效的 PDF、Word、Excel 或 PowerPoint 文件（最大 40 MB）');
  const store=new KnowledgeStore({dataDir}), hash=digest(bytes);
  const relative=path.join('knowledge','uploads',randomUUID()), dir=path.join(dataDir,relative), key=category+'/'+name.normalize('NFC');
  const slug='coil-engineering',file=path.join(dir,'原始资料',key);
  let committed=false;
  try{
    const current=()=>store.db.prepare(`SELECT d.current_version_id versionId,v.revision,v.blob_sha256 hash,e.status FROM documents d JOIN collections c ON c.id=d.collection_id
      JOIN document_versions v ON v.id=d.current_version_id JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=? WHERE c.slug=? AND d.source_relative_path=?`).get(KNOWLEDGE_PARSER_VERSION,slug,key);
    if(current()?.hash===hash)return {...current(),unchanged:true};
    await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
    await fs.writeFile(file,bytes,{flag:'wx',mode:0o600});
    const result=await extract(file,bytes);
    const manifest={version:1,fileCount:1,source:{reportedFileCount:1},archive:{sha256:hash},files:[{relativePath:key,sha256:hash,bytes:bytes.length}]};
    await fs.writeFile(path.join(dir,'资料来源与校验清单.json'),JSON.stringify(manifest),{mode:0o600});
    await store.importSnapshot({snapshotRelativePath:relative,slug,name:'卷式压力膜工程资料',afterImport:()=>{
      const doc=current();
      if(['pending','failed','running'].includes(doc.status)){
        const task=store.claim({blobHash:hash,retryFailed:true});
        if(!task)throw Error('同一资料正在解析，请稍后重试');
        store.complete(task,result);
      }
      indexDocument(store,doc.versionId);
    }});
    committed=true;
    return {...current(),unchanged:false};
  }finally{store.close();if(!committed)await fs.rm(dir,{recursive:true,force:true});}
}
export function installKnowledgeMaterials(app,{dataDir,isAdmin}){
  const requireAdmin=(_req,res,next)=>isAdmin()?next():res.status(403).json({error:'仅管理员可维护资料'});
  const files=multer({storage:multer.memoryStorage(),limits:{files:1,fields:2,parts:4,fileSize:40*1024*1024,fieldSize:2048}});
  app.get('/api/knowledge/page',(req,res)=>{
    if(!knowledgeAllowed())return res.sendStatus(403);
    try{res.json(readKnowledgePage(dataDir,String(req.query.version),Number(req.query.ordinal),Number(req.query.offset||0)));}
    catch{res.status(404).json({error:'原页不可读取，资料版本可能已更新'});}
  });
  app.get('/api/knowledge/graph',(req,res)=>{
    if(!knowledgeAllowed())return res.sendStatus(403);
    if(typeof req.query.q!=='string'||!req.query.q.trim()||req.query.q.length>240)return res.status(400).json({error:'请输入简短查询词'});
    if(!knowledgeAvailable(dataDir))return res.json({passages:[]});
    const store=new KnowledgeStore({dataDir,readOnly:true});
    try{res.json({passages:graphSearch(store.db,req.query.q)});}finally{store.close();}
  });
  app.get('/api/knowledge/admin/materials',requireAdmin,(_req,res)=>{
    if(!knowledgeAvailable(dataDir))return res.json({documents:[],categories});
    const store=new KnowledgeStore({dataDir,readOnly:true});
    try{
      const hasGraph=store.db.prepare("SELECT 1 FROM sqlite_master WHERE name='coil_passages'").get();
      const documents=store.db.prepare(`SELECT d.title,d.category,v.id versionId,v.revision,e.status,v.blob_sha256 hash,c.slug,
        (SELECT COUNT(*) FROM ocr_jobs j WHERE j.blob_sha256=v.blob_sha256 AND j.status IN ('pending','running')) ocrPending,
        (SELECT COUNT(*) FROM ocr_jobs j WHERE j.blob_sha256=v.blob_sha256 AND j.status='failed') ocrFailed,
        ${hasGraph?'(SELECT COUNT(*) FROM coil_passages p WHERE p.version=v.id)':'0'} passages FROM documents d
        JOIN collections c ON c.id=d.collection_id JOIN document_versions v ON v.id=d.current_version_id JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=? ORDER BY d.updated_at DESC,d.title`).all(KNOWLEDGE_PARSER_VERSION);
      for(const doc of documents)if(doc.ocrPending&&doc.slug==='coil-engineering')scheduleMaterialOCR(dataDir,doc.versionId,doc.hash);
      res.json({documents:documents.map(({hash,slug,...entry})=>entry),categories});
    }finally{store.close();}
  });
  app.post('/api/knowledge/admin/materials',requireAdmin,(req,res)=>files.single('file')(req,res,async err=>{
    if(err||!req.file)return res.status(400).json({error:'请选择单个文件，大小不超过 40 MB'});
    try{
      const doc=await addMaterial(dataDir,req.body.name,req.body.category,req.file.buffer);
      if(['needs_ocr','partial'].includes(doc.status))scheduleMaterialOCR(dataDir,doc.versionId,doc.hash);
      res.status(201).json(doc);
    }
    catch{res.status(422).json({error:'资料未入库，请检查文件格式、文件内容和存储空间后重试'});}
  }));
  app.post('/api/knowledge/admin/materials/index',requireAdmin,(req,res)=>{
    const store=new KnowledgeStore({dataDir});
    try{
      if(!store.db.prepare('SELECT id FROM documents WHERE current_version_id=?').get(String(req.body.versionId)))return res.sendStatus(404);
      store.transaction(()=>indexDocument(store,req.body.versionId));
      const {hash}=store.db.prepare('SELECT blob_sha256 hash FROM document_versions WHERE id=?').get(req.body.versionId);
      store.db.prepare("UPDATE ocr_jobs SET status='pending' WHERE blob_sha256=? AND status='failed'").run(hash);
      scheduleMaterialOCR(dataDir,req.body.versionId,hash);res.json({ok:true});
    }finally{store.close();}
  });
  app.post('/api/knowledge/admin/graph',requireAdmin,(req,res)=>{
    const store=new KnowledgeStore({dataDir});
    try{reviewEdge(store,req.body);res.json({ok:true});}catch{res.status(400).json({error:'请重新选择当前版本的原文及关系'});}finally{store.close();}
  });
}
