import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawn,execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {KnowledgeStore,knowledgeFile,hashKnowledgeFile} from '../server/knowledge-store.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const args=Object.fromEntries(process.argv.slice(2).reduce((rows,value,index,values)=>index%2?rows:[...rows,[value.replace(/^--/,''),values[index+1]]],[]));
if(!args.data||!args.python||!args.binary)throw Error('需要 --data --python --binary');
// Fail once for a missing runtime BEFORE claiming pages. Otherwise opening the
// admin library could turn an entire archive's pending pages into failed jobs.
try{fs.accessSync(args.binary,fs.constants.X_OK);execFileSync(args.python,['-c','import pypdfium2; from PIL import Image'],{timeout:15000,stdio:'ignore'});}
catch{throw Error('LOCAL_OCR_RUNTIME_UNAVAILABLE：请配置可执行的 OCR 程序和包含 pypdfium2、Pillow 的 Python；未领取或修改页面任务。');}
const store=new KnowledgeStore({dataDir:args.data}),verified=new Map();const concurrency=Number(args.concurrency||2);if(![1,2,3,4].includes(concurrency))throw Error('并发范围无效');
function execute(argv){return new Promise((resolve,reject)=>{
 const child=spawn(args.python,argv,{shell:false,stdio:['ignore','ignore','pipe']});let tail='';const timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('LOCAL_OCR_TIMEOUT'));},240000);
 child.stderr.on('data',b=>{tail=(tail+b).slice(-800);});child.on('error',()=>{clearTimeout(timer);reject(Error('LOCAL_OCR_UNAVAILABLE'));});child.on('exit',code=>{clearTimeout(timer);code?reject(Error('LOCAL_OCR_FAILED '+tail)):resolve();});
});}
async function worker(){
 while(true){const task=store.claimOCR(args.hash);if(!task)return;let temp;
  try{
   const relative=task.locations.find(p=>{try{knowledgeFile(store.dataDir,p);return true;}catch{return false;}});if(!relative)throw Error('OCR_ORIGINAL_MISSING');
   const file=knowledgeFile(store.dataDir,relative),stat=fs.statSync(file),signature=stat.size+':'+stat.mtimeMs;
   if(verified.get(file)!==signature){if(await hashKnowledgeFile(file)!==task.blob_sha256)throw Error('OCR_ORIGINAL_CHANGED');verified.set(file,signature);}
   temp=fs.mkdtempSync(path.join(os.tmpdir(),'zhouzhi-ocr-result-'));const output=path.join(temp,'result.json');
   await execute([path.join(here,'knowledge_ocr.py'),file,output,'--kind',task.kind,'--ordinal',String(task.ordinal),'--binary',args.binary,'--part',task.sourcePart||'']);
   const current=fs.statSync(file);if(current.size+':'+current.mtimeMs!==signature)throw Error('OCR_ORIGINAL_CHANGED');
   if(fs.statSync(output).size>32*1024*1024)throw Error('OCR_RESULT_TOO_LARGE');store.completeOCR(task,JSON.parse(fs.readFileSync(output,'utf8')));
  }catch(error){store.failOCR(task,error);console.error(JSON.stringify({job:task.id,error:error.message}));}
  finally{if(temp)fs.rmSync(temp,{recursive:true,force:true});}
  console.log(JSON.stringify(store.ocrStatus()));
 }
}
try{console.log(JSON.stringify(store.queueOCR(args.hash)));await Promise.all(Array.from({length:concurrency},worker));const status=store.ocrStatus();
 const unfinished=store.db.prepare("SELECT count(*) n FROM ocr_jobs WHERE (? IS NULL OR blob_sha256=?) AND status IN ('pending','running','failed')").get(args.hash||null,args.hash||null).n;
 console.log(JSON.stringify({complete:unfinished===0,scope:args.hash?'selected-document':'all',unfinished,...status}));if(unfinished)process.exitCode=2;}
finally{store.close();}
