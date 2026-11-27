import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {taskFailure} from './assistant-recovery.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function copyImage(bytes,sha256,name,buildDir){
 fs.mkdirSync(buildDir,{recursive:true});const target=path.join(buildDir,sha256+(/\.png$/i.test(name)?'.png':'.jpg'));
 try{fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}
 assertAuditImages([{path:target,sourceSha256:sha256}]);return target;
}
export function assertAuditImages(images){
 for(const image of images){let matches=false;try{matches=fs.lstatSync(image.path).isFile()&&hash(fs.readFileSync(image.path))===image.sourceSha256;}catch{}
  if(!matches)throw taskFailure('TASK_SOURCE_CHANGED','图片核对副本发生变化，已停止交付');
 }
}
// Record only images actually being supplied to this analysis invocation.
// A document preview is not evidence that its complete original was read.
export function bindAnalysisImages({job,files,inputPaths,buildDir,cancelled}){
 const records=[],paths=[];
 for(const input of inputPaths.slice(0,3)){
  if(cancelled())throw taskFailure('TASK_CANCELLED','已停止任务');
  const file=files.find(f=>f.path===input&&/\.(?:png|jpe?g)$/i.test(f.name));
  if(!file){if(!files.some(f=>f.preview===input))throw Error('图片输入不属于当前任务资料');paths.push(input);continue;}
  let bytes;try{if(!fs.lstatSync(input).isFile())throw Error('not regular');if(fs.statSync(input).size>12*1024*1024)throw Error('oversize');bytes=fs.readFileSync(input);}catch{throw taskFailure('TASK_SOURCE_UNAVAILABLE','图片暂时无法读取或过大，请检查原件');}
  const sha256=hash(bytes),snapshots=job.checkpoint.imageSourceSnapshots??={};if(snapshots[file.id]&&snapshots[file.id]!==sha256)throw taskFailure('TASK_SOURCE_CHANGED','已读取的图片发生变化，已停止处理');
  snapshots[file.id]=sha256;records.push({id:file.id,sourceSha256:sha256});paths.push(copyImage(bytes,sha256,file.name,buildDir));
 }
 job.checkpoint.analysisImageSources=records;return paths;
}
// Actual images, not model descriptions or automatic approval. Never broaden
// the permitted file set, pre-read unseen images, or inherit unbound receipts.
export function auditImages({job,files,snapshot,buildDir,cancelled}){
 const byId=new Map(files.map(f=>[f.id,f])),hashes=new Map((snapshot?.files||[]).map(f=>[f.id,f.sha256])),seen=new Set(),out=[];let total=0;
 const initial=(job.checkpoint?.analysisImageSources||[]).map(meta=>({tool:'zhouzhi_view_image',arguments:{id:meta.id},summary:JSON.stringify(meta)}));
 for(const r of [...(job.checkpoint?.toolReceipts||[])].reverse().concat(initial)){
  if(r.tool!=='zhouzhi_view_image')continue;const id=r.arguments?.id;if(seen.has(id))continue;seen.add(id);
  const file=byId.get(id),sha256=hashes.get(id);let meta;try{meta=JSON.parse(r.summary);}catch{continue;}
  if(r.failed||!file?.path||!/\.(?:png|jpe?g)$/i.test(file.name)||!/^[a-f0-9]{64}$/.test(sha256||'')||meta?.id!==id||meta.sourceSha256!==sha256||job.checkpoint?.imageSourceSnapshots?.[id]!==sha256)continue;
  if(cancelled())throw taskFailure('TASK_CANCELLED','已停止任务');
  let bytes;try{if(!fs.lstatSync(file.path).isFile())throw Error('not regular');const size=fs.statSync(file.path).size;if(size>4*1024*1024||out.length>=2||total+size>4*1024*1024)continue;bytes=fs.readFileSync(file.path);}catch{throw taskFailure('TASK_SOURCE_UNAVAILABLE','图片暂时无法重新读取，已停止交付');}
  if(hash(bytes)!==sha256)throw taskFailure('TASK_SOURCE_CHANGED','已查看的图片发生变化，已停止交付');
  const target=copyImage(bytes,sha256,file.name,buildDir);
  total+=bytes.length;out.push({id,name:file.name,sourceSha256:sha256,path:target});
 }
 return out;
}
