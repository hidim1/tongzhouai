import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {userInfo} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {KnowledgeStore} from './knowledge-store.mjs';
import {indexDocument} from './knowledge-graph.mjs';
const exec=promisify(execFile),pending=new Map();
let queue=Promise.resolve();
export function scheduleMaterialOCR(dataDir,versionId,hash){
 const key=dataDir+'|'+versionId;
 if(pending.has(key))return;
 const worker=async()=>{
  const store=new KnowledgeStore({dataDir});
  try{
   store.queueOCR(hash);
   const count=store.db.prepare("SELECT COUNT(*) n FROM ocr_jobs WHERE blob_sha256=? AND status IN ('pending','running')").get(hash).n;
   if(count){
    await exec(process.execPath,[fileURLToPath(new URL('../scripts/knowledge-ocr.mjs',import.meta.url)),'--data',dataDir,'--hash',hash,'--python',process.env.ZHOUZHI_PYTHON||'python3',
      '--binary',process.env.ZHOUZHI_OCR_BIN||path.join(userInfo().homedir,'Library/Application Support/ZhouzhiServer/runtime/knowledge-ocr-v1/knowledge-ocr'),'--concurrency','2'],{maxBuffer:8*1024*1024});
   }
  }finally{
   try{store.transaction(()=>indexDocument(store,versionId));}finally{store.close();pending.delete(key);}
  }
 };
 pending.set(key,true);queue=queue.then(worker).catch(err=>console.error('资料文字识别未全部完成',err.code||'OCR_FAILED'));
}
