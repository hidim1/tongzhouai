import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {exportWordPdf,verifyWordPdf,pdfContentVersion} from './assistant-pdf.mjs';
import {taskFailure} from './assistant-recovery.mjs';
import {isNativeEdit} from './assistant-native-edit.mjs';
import {assertEditSource} from './assistant-source-scope.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const changed=()=>taskFailure('TASK_SOURCE_CHANGED','原件或已导出的文件发生变化，不能复用旧核对结果；请确认资料后发送新任务');
function fileHash(file){try{if(!fs.lstatSync(file).isFile())throw changed();return hash(fs.readFileSync(file));}catch{throw changed();}}
export const editedWordPdfAuthorized=job=>job.editOnly===true&&job.taskContract?.mode==='edit'&&['docx','pdf'].every(f=>(job.deliveryFormats||[]).includes(f));
// An edit+PDF request authorizes conversion of the verified edited result,
// never conversion of the unedited input or a read-only reference instead.
export function assertEditedWordPdfSource(job,source,files){
 if(!editedWordPdfAuthorized(job))throw taskFailure('TASK_UNAUTHORIZED','本轮没有编辑后Word导出PDF的授权');
 assertEditSource(job,source);
 const proof=job.checkpoint?.contentChecks?.[source.id],parent=files.find(f=>f.id===source.parentId);
 if(!isNativeEdit(job,source)||!job.files.some(f=>f.id===source.id&&f.path===source.path&&f.parentId===source.parentId)||!proof?.nativeEditVerified||!proof.allPagesReviewed||proof.format!=='docx'||proof.artifactId!==source.id||proof.sourceId!==source.parentId||!parent||job.checkpoint?.nativeEditSources?.[parent.id]?.sha256!==proof.sourceSha256)throw changed();
 if(fileHash(source.path)!==proof.outputSha256||fileHash(parent.path)!==proof.sourceSha256)throw changed();
}
export const isNativePdf=(job,file)=>!!file.parentId&&file.id===job.id+'-pdf-'+hash(file.parentId).slice(0,20);
export function assertNativePdfSnapshot(job,snapshot,files=job.files||[]){
 const native=files.filter(f=>isNativePdf(job,f));if(!native.length)return;
 const actual=new Map((snapshot?.files||[]).map(f=>[f.id,f.sha256]));
 for(const file of native){
  const proof=job.checkpoint.contentChecks?.[file.id],source=job.checkpoint.nativePdfSources?.[file.parentId];
  if(!proof?.contentVerified||!proof.allPagesReviewed||proof.format!=='pdf'||proof.artifactId!==file.id||!proof.sourceSha256||!proof.outputSha256||source?.sha256!==proof.sourceSha256||actual.get(file.parentId)!==proof.sourceSha256||actual.get(file.id)!==proof.outputSha256)throw changed();
  if(proof.pdfContentVersion!==pdfContentVersion)throw taskFailure('TASK_PDF_RECHECK_REQUIRED','已有PDF尚未完成包含注释的内容核对。请重新发送保留原件导出PDF的要求后继续。');
 }
}
// A successful receipt must bind both real files. An in-memory output ID alone
// is not evidence that a PDF still exists or matches its original Word source.
export async function exportNativePdf({job,source,title,dataDir,askAI,cancelled,save,convert=exportWordPdf}){
 const cp=job.checkpoint,sourceSha256=fileHash(source.path),sources=cp.nativePdfSources??={};
 if(sources[source.id]&&sources[source.id].sha256!==sourceSha256)throw changed();
 const id=job.id+'-pdf-'+hash(source.id).slice(0,20),prior=job.files.find(f=>f.id===id),check=cp.contentChecks?.[id];
 if(prior){
  if(!check?.contentVerified||!check.allPagesReviewed||check.sourceSha256!==sourceSha256||!check.outputSha256||fileHash(prior.path)!==check.outputSha256)throw changed();
  if(check.pdfContentVersion!==pdfContentVersion){
   const guidance=hash(JSON.stringify(job.guidance||[])),fresh=await verifyWordPdf(source.path,prior.path,{cancelled});
   if(fileHash(source.path)!==sourceSha256||fileHash(prior.path)!==check.outputSha256)throw changed();
   if(guidance!==hash(JSON.stringify(job.guidance||[])))throw taskFailure('TASK_AUDIT_CHANGED','核对期间收到新的要求，请继续按最新要求核对');
   Object.assign(check,fresh,{verifiedAt:new Date().toISOString()});save();
  }
  return {id:prior.id,name:prior.name,alreadyCreated:true,validated:true};
 }
 sources[source.id]={sha256:sourceSha256};save();
 const guidance=hash(JSON.stringify(job.guidance||[]));
 if(cancelled())throw Error('已停止任务');
 const out=path.join(dataDir,'preview','outputs');fs.mkdirSync(out,{recursive:true});const target=path.join(out,id+'.pdf');
 const verified=await convert(source.path,target,path.join(dataDir,'preview','pdf-build',id),{askAI,id:job.id,cancelled});
 if(cancelled())throw Error('已停止任务');
 if(guidance!==hash(JSON.stringify(job.guidance||[])))throw taskFailure('TASK_AUDIT_CHANGED','导出期间收到新的要求，已停止旧版本交付，请继续按最新要求处理');
 if(fileHash(source.path)!==sourceSha256)throw changed();
 if(!verified?.contentVerified||verified.pdfContentVersion!==pdfContentVersion||!verified.allPagesReviewed||verified.format!=='pdf')throw Error('PDF尚未完成真实内容与页面核对');
 const outputSha256=fileHash(target),name=String(title||source.name).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/\.(docx|pdf)$/i,'').slice(0,80)+'.pdf';
 job.files.push({id,name,path:target,url:'/api/preview/outputs/'+id,mediaType:'application/pdf',parentId:source.id,version:1,createdAt:new Date().toISOString()});
 (cp.contentChecks??={})[id]={...verified,sourceSha256,outputSha256,artifactId:id,verifiedAt:new Date().toISOString()};save();
 return {id,name,...verified,sourceUnchanged:true,validated:true};
}
