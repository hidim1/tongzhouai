import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {assertAuditImages} from './assistant-audit-images.mjs';
import {taskFailure} from './assistant-recovery.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
// Only transient render records from this tools instance; never infer viewed
// pages from old job coverage, a path supplied by a model, or a prior task.
export function auditPages({job,files,snapshot,packets,buildDir,cancelled}){
 const allowed=new Map(files.map(f=>[f.id,f])),hashes=new Map((snapshot?.files||[]).map(f=>[f.id,f.sha256])),out=[],seen=new Set();let bytes=0;
 for(const receipt of [...(job.checkpoint?.toolReceipts||[])].reverse()){
  if(receipt.tool!=='zhouzhi_view_page'||receipt.failed)continue;
  const key=receipt.arguments?.id+':'+receipt.arguments?.page;if(seen.has(key))continue;seen.add(key);
  const p=packets.get(key),f=allowed.get(receipt.arguments?.id);if(!p||!f||p.id!==f.id||p.page!==receipt.arguments.page||p.sourceSha256!==hashes.get(f.id)||!Number.isSafeInteger(p.page)||p.page<1||p.page>p.totalPages)continue;
  if(cancelled())throw taskFailure('TASK_CANCELLED','已停止任务');
  if(hash(fs.readFileSync(f.path))!==p.sourceSha256)throw taskFailure('TASK_SOURCE_CHANGED','已查看页面的原文件发生变化，已停止交付');
  const stat=fs.lstatSync(p.path);if(!stat.isFile()||stat.isSymbolicLink())throw taskFailure('TASK_SOURCE_CHANGED','已查看页面副本发生变化，已停止交付');
  if(stat.size>2*1024*1024||out.length>=4||bytes+stat.size>4*1024*1024)continue;
  const image=fs.readFileSync(p.path);if(hash(image)!==p.imageSha256)throw taskFailure('TASK_SOURCE_CHANGED','已查看页面副本发生变化，已停止交付');
  fs.mkdirSync(buildDir,{recursive:true});const target=path.join(buildDir,p.imageSha256+'.png');try{fs.writeFileSync(target,image,{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;}
  const item={id:f.id,name:f.name,page:p.page,totalPages:p.totalPages,documentSha256:p.sourceSha256,sourceSha256:p.imageSha256,path:target};assertAuditImages([item]);out.push(item);bytes+=image.length;
 }
 return out;
}
