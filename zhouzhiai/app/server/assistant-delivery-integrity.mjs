import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {taskFailure} from './assistant-recovery.mjs';
const office=new Set(['docx','pdf','xlsx','pptx']);
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
const planHash=plan=>createHash('sha256').update(JSON.stringify(canonical(plan))).digest('hex');
async function digest(file,cancelled){
 if(cancelled())throw taskFailure('TASK_CANCELLED','已停止任务');
 try{if(!file?.path||!fs.lstatSync(file.path).isFile())throw Error('not regular');const sha=createHash('sha256');for await(const bytes of fs.createReadStream(file.path)){if(cancelled())throw taskFailure('TASK_CANCELLED','已停止任务');sha.update(bytes);}return sha.digest('hex');}
 catch(error){if(error.code==='TASK_CANCELLED')throw error;throw taskFailure('TASK_SOURCE_UNAVAILABLE','已保存的成果暂时无法读取，已停止续做并保留任务。请恢复原文件后继续。');}
}
// Only bind a newly returned, already-validated Office artifact. Never create a
// missing historical fingerprint from whatever bytes happen to exist on resume.
export async function bindDeliveryArtifact(job,file,index,plan,cancelled=()=>false){
 if(!office.has(plan?.format))return;
 if(!file?.id||path.extname(file.name||'').slice(1).toLowerCase()!==plan.format)throw taskFailure('TASK_DELIVERY_UNVERIFIED','新成果的身份或格式不符合交付要求，已停止交付。');
 const sha256=await digest(file,cancelled);(job.checkpoint.deliveryArtifacts??={})[index]={version:1,id:file.id,name:file.name,path:path.resolve(file.path),sha256,planSha256:planHash(plan)};
}
export async function assertDeliveryArtifacts(job,planned,cancelled=()=>false){
 const count=job.checkpoint?.nextFileIndex||0;
 if(!Number.isSafeInteger(count)||count<0||count>planned.length)throw taskFailure('TASK_DELIVERY_UNVERIFIED','已有交付记录与本轮规划不一致，已保留文件，请重新确认任务。');
 for(let index=0;index<count;index++){
  const plan=planned[index];if(!office.has(plan?.format))continue;
  const receipt=job.checkpoint.deliveryArtifacts?.[index];
  if(receipt?.version!==1||!receipt.id||!/^[a-f0-9]{64}$/.test(receipt.sha256||'')||receipt.planSha256!==planHash(plan))throw taskFailure('TASK_DELIVERY_UNVERIFIED','已有成果缺少匹配的版本核对记录，不能直接续做。文件已保留，请确认成果后发送新任务。');
  const files=(job.files||[]).filter(f=>f.id===receipt.id),file=files[0];
  if(files.length!==1||file.name!==receipt.name||!file.path||path.resolve(file.path)!==receipt.path)throw taskFailure('TASK_SOURCE_CHANGED','已有成果的身份发生变化，已停止续做。请确认原文件后发送新任务。');
  if(await digest(file,cancelled)!==receipt.sha256)throw taskFailure('TASK_SOURCE_CHANGED','已保存的成果在核对后发生变化，已停止续做。请确认原文件后发送新任务。');
 }
}
