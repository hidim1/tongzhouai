// Explicit operator CLI. Import/extract/backup only; never mounts routes or starts an AI task.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {KnowledgeStore,knowledgeFile,hashKnowledgeFile} from '../server/knowledge-store.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
function parseArgs(argv){
 const [command,...args]=argv,options={};
 for(let i=0;i<args.length;i+=2){if(!args[i].startsWith('--')||args[i+1]===undefined)throw Error('参数须为 --名称 值');options[args[i].slice(2)]=args[i+1];}
 if(!['import','extract','status','verify','backup'].includes(command)||!options.data)throw Error('用法：knowledge-backend.mjs import|extract|status|verify|backup --data 外盘数据目录');
 return {command,options};
}
function run(binary,args,timeout=360000){return new Promise((resolve,reject)=>{
 const p=spawn(binary,args,{stdio:['ignore','ignore','pipe'],shell:false});let stderr='',done=false;
 const finish=e=>{if(done)return;done=true;clearTimeout(timer);e?reject(e):resolve();};
 const timer=setTimeout(()=>{p.kill('SIGKILL');finish(Error('LOCAL_EXTRACTION_TIMEOUT'));},timeout);
 p.stderr.on('data',b=>{stderr=(stderr+b).slice(-2000);});p.on('error',()=>finish(Error('LOCAL_EXTRACTOR_UNAVAILABLE')));p.on('exit',code=>finish(code?Error('LOCAL_EXTRACTION_FAILED: '+stderr.replace(/\n/g,' ').slice(-500)):null));
 });}
export async function extractPending(store,{python=process.env.ZHOUZHI_PYTHON||'python3',concurrency=2,onProgress=()=>{},blobHashes=null,retryFailed=false}={}){
 if(!Number.isSafeInteger(concurrency)||concurrency<1||concurrency>4)throw Error('解析并发须为1至4');
 if(blobHashes!==null&&(!Array.isArray(blobHashes)||blobHashes.some(h=>! /^[a-f0-9]{64}$/.test(h))))throw Error('解析资料范围无效');
 const queue=blobHashes===null?null:[...new Set(blobHashes)];
 let completed=0,failed=0;
 async function worker(){
  while(true){
   if(queue&&!queue.length)return;
   const task=store.claim({leaseMs:600000,...(queue?{blobHash:queue.shift(),retryFailed}:{})});
   if(!task){if(queue)continue;return;}
   try{
    let file;
    for(const relative of task.locations){try{file=knowledgeFile(store.dataDir,relative);break;}catch{}}
    if(!file)throw Error('SOURCE_FILE_UNAVAILABLE');
    if(await hashKnowledgeFile(file)!==task.blob_sha256)throw Error('SOURCE_HASH_CHANGED');
    let result;
    if(task.extension==='.doc'){
     const {extractDocument}=await import('../server/documents.mjs'),parsed=await extractDocument(file),text=parsed.text||'';
     result={status:text.trim().length>=12?'text_ready':'needs_ocr',units:[{ordinal:1,kind:'document',label:'正文',text,status:text.trim().length>=12?'text':'needs_ocr',structured:{}}],notes:[parsed.parseNote||'旧版DOC仅提取正文；未执行宏或识别内嵌图片。'],issues:text.trim().length>=12?[]:[{ordinal:1,code:'TEXT_LAYER_LOW_OR_ABSENT',detail:'旧版DOC正文为空或较少，待确认。'}]};
    }else{
     const temp=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-knowledge-result-')),output=path.join(temp,'result.json');
     try{await run(python,[path.join(here,'knowledge_extract.py'),file,output]);if(fs.statSync(output).size>256*1024*1024)throw Error('EXTRACTION_RESULT_TOO_LARGE');result=JSON.parse(fs.readFileSync(output,'utf8'));}
     finally{fs.rmSync(temp,{recursive:true,force:true});}
    }
    store.complete(task,result);completed++;onProgress({completed,failed,status:result.status});
   }catch(error){store.fail(task,error);failed++;onProgress({completed,failed,status:'failed',error:String(error.message).slice(0,1000)});}
  }
 }
 await Promise.all(Array.from({length:concurrency},worker));return {completed,failed};
}
async function main(){
 const {command,options}=parseArgs(process.argv.slice(2));
 const store=new KnowledgeStore({dataDir:options.data,readOnly:['status','verify'].includes(command)});
 try{
  if(command==='import')console.log(JSON.stringify(await store.importSnapshot({snapshotRelativePath:options.snapshot})));
  if(command==='extract'){const summary=await extractPending(store,{python:options.python,concurrency:Number(options.concurrency||2),onProgress:p=>console.log(JSON.stringify(p))});console.log(JSON.stringify(summary));if(summary.failed)process.exitCode=2;}
  if(command==='status')console.log(JSON.stringify(store.status()));
  if(command==='verify'){
   const integrity=store.integrity();if(!integrity.ok)throw Error('DATABASE_INTEGRITY_FAILED');
   const locations=store.db.prepare('SELECT * FROM blob_locations').all();let checked=0;
   for(const l of locations){if(await hashKnowledgeFile(knowledgeFile(store.dataDir,l.data_relative_path))!==l.blob_sha256)throw Error('SOURCE_HASH_CHANGED');checked++;}
   console.log(JSON.stringify({integrity,sourceLocationsVerified:checked}));
  }
  if(command==='backup'){
   const dir=path.join(store.dataDir,'knowledge/backups');if(!fs.existsSync(dir))fs.mkdirSync(dir,{mode:0o700});if(fs.lstatSync(dir).isSymbolicLink())throw Error('备份目录无效');
   const file=path.join(dir,'knowledge-'+Date.now()+'.sqlite3');await store.backup(file);console.log(JSON.stringify({backup:file,bytes:fs.statSync(file).size,sha256:await hashKnowledgeFile(file)}));
  }
 }finally{store.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(JSON.stringify({error:e.message}));process.exitCode=1;});
