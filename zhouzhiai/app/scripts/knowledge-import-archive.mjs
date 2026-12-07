// Explicit local operator action; never called by model tools or uploaded to Git.
import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {KnowledgeStore,KNOWLEDGE_PARSER_VERSION} from '../server/knowledge-store.mjs';
import {indexDocument} from '../server/knowledge-graph.mjs';
import {extractPending} from './knowledge-backend.mjs';
const exec=promisify(execFile);

export async function importKnowledgeArchive({archive,dataDir,python=process.env.ZHOUZHI_PYTHON||'python3',concurrency=2,onProgress=()=>{}}){
  if(!archive||!dataDir)throw Error('需要指定 ZIP 原件和已存在的数据目录');
  const {stdout}=await exec(python,[fileURLToPath(new URL('./knowledge_archive.py',import.meta.url)),
    '--archive',path.resolve(archive),'--data',path.resolve(dataDir)],{timeout:300000,maxBuffer:65536});
  const snapshot=JSON.parse(stdout).snapshot;
  const store=new KnowledgeStore({dataDir});
  try{
    const imported=await store.importSnapshot({snapshotRelativePath:snapshot,slug:'coil-engineering',name:'膜工程研发资料'});
    const versions=store.db.prepare(`SELECT v.id,v.blob_sha256 FROM import_items i JOIN document_versions v ON v.id=i.version_id WHERE i.import_id=?`).all(imported.importId);
    const extraction=await extractPending(store,{python,concurrency,onProgress,blobHashes:versions.map(v=>v.blob_sha256),retryFailed:true});
    store.transaction(()=>{for(const v of versions)indexDocument(store,v.id);});
    const documents=store.db.prepare(`SELECT d.title,d.extension,e.status,e.unit_count units,e.last_error error,
      (SELECT count(*) FROM ocr_jobs j WHERE j.blob_sha256=v.blob_sha256 AND j.status='completed') ocrCompleted,
      (SELECT count(*) FROM ocr_jobs j WHERE j.blob_sha256=v.blob_sha256 AND j.status IN ('pending','running')) ocrPending,
      (SELECT count(*) FROM ocr_jobs j WHERE j.blob_sha256=v.blob_sha256 AND j.status='failed') ocrFailed FROM import_items i
      JOIN documents d ON d.id=i.document_id JOIN document_versions v ON v.id=i.version_id
      JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=? WHERE i.import_id=? ORDER BY d.title`).all(KNOWLEDGE_PARSER_VERSION,imported.importId);
    const statuses={};for(const d of documents)statuses[d.status]=(statuses[d.status]||0)+1;
    const report={...imported,snapshot,extraction,statuses,documents,libraryOCR:store.ocrStatus(),
      integrity:store.integrity(),note:'文字提取与索引不等于工程审签。图像、扫描页和图纸连接关系需另行核验；历史报价未写入采购价库。'};
    const target=path.join(store.dataDir,snapshot,'导入报告.json');
    fs.writeFileSync(target,JSON.stringify(report,null,2),{mode:0o600});
    return report;
  }finally{store.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2),options={};
  try{
    for(let i=0;i<args.length;i+=2){
      if(!['--archive','--data','--python','--concurrency'].includes(args[i])||!args[i+1])throw Error('用法：node scripts/knowledge-import-archive.mjs --archive 资料.zip --data 已存在的数据目录 [--python Python路径] [--concurrency 2]');
      options[args[i].slice(2)]=args[i+1];
    }
    const report=await importKnowledgeArchive({archive:options.archive,dataDir:options.data,python:options.python,concurrency:Number(options.concurrency||2),onProgress:p=>console.log(JSON.stringify(p))});
    console.log(JSON.stringify(report));
    if(report.statuses.failed||report.statuses.pending||report.statuses.running||!report.integrity.ok)process.exitCode=2;
  }catch(error){console.error(JSON.stringify({error:error.message}));process.exitCode=1;}
}
