import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {taskFailure} from './assistant-recovery.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const changed=()=>taskFailure('TASK_SOURCE_CHANGED','原件或编辑成果缺少有效核对记录或已经变化，已停止交付；请确认资料后发送新任务');
function fileHash(file){try{if(!fs.lstatSync(file).isFile())throw changed();return hash(fs.readFileSync(file));}catch{throw changed();}}
export const nativeEditId=(job,args,kind)=>job.id+'-'+kind+'-'+hash(JSON.stringify(args)).slice(0,20);
export const isNativeEdit=(job,file)=>!!file.parentId&&['edit','structure'].some(kind=>file.id?.startsWith(job.id+'-'+kind+'-'));

export async function recalculateNativeWorkbook(evidence,recalculate){
 const result=await recalculate();
 if(result?.recalculated!==true)throw Error('工作簿重算尚未完成，暂未交付');
 return{...evidence,recalculated:true,recalculationNeeded:false};
}

// This proof covers a constrained native operation and the real reviewed bytes,
// not a claim that arbitrary translated language or business facts are correct.
export async function runNativeEdit({job,source,args,kind,dataDir,cancelled,save,build,review,readOutput}){
 const cp=job.checkpoint,id=nativeEditId(job,args,kind),format=path.extname(source.path).slice(1).toLowerCase(),sourceSha256=fileHash(source.path),sources=cp.nativeEditSources??={};
 if(cp.nativeSourceSnapshots?.[source.id]&&cp.nativeSourceSnapshots[source.id].sha256!==sourceSha256)throw changed();
 if(isNativeEdit(job,source)&&(!cp.contentChecks?.[source.id]?.nativeEditVerified||cp.contentChecks[source.id].outputSha256!==sourceSha256))throw changed();
 if(sources[source.id]&&sources[source.id].sha256!==sourceSha256)throw changed();
 const prior=job.files.find(f=>f.id===id),proof=cp.contentChecks?.[id];
 if(prior){
  if(!proof?.nativeEditVerified||proof.sourceId!==source.id||proof.sourceSha256!==sourceSha256||proof.format!==format||!proof.outputSha256||!['md','txt'].includes(format)&&!proof.allPagesReviewed||fileHash(prior.path)!==proof.outputSha256)throw changed();
  return {id:prior.id,name:prior.name,alreadyCreated:true,validated:true,verificationKind:proof.verificationKind,...(proof.recalculated===true?{recalculated:true,recalculationNeeded:false}:format==='xlsx'?{recalculationNeeded:true,recalculationEvidence:'missing',recoverySourceId:source.id,recoveryNote:'这是旧版已保留成果，没有当前可核查的软件重算记录，公式缓存不能代替本轮重算。若本轮要求实际重算，可在同一获准来源和完全相同的修改范围内使用不同title另存修订版，重新调用真实编辑、软件重算及逐页检查；原件和旧稿必须保留。不能重复同参期待补出证据，也不能自行扩大修改或宣称已经重算。'}:{})};
 }
 sources[source.id]={sha256:sourceSha256};save();if(cancelled())throw Error('已停止任务');
 const guidance=hash(JSON.stringify(job.guidance||[])),out=path.join(dataDir,'preview','outputs');fs.mkdirSync(out,{recursive:true});
 const name=String(args.title||source.name).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/\.(docx|xlsx|pptx|md|txt)$/i,'').slice(0,80)+'.'+format;
 const target=path.join(out,id+'.'+format),buildDir=path.join(dataDir,'preview','native-edits',id),evidence=await build(target,buildDir);
 if(cancelled())throw Error('已停止任务');
 const outputSha256=fileHash(target),reviewed=await review(target,buildDir);
 if(cancelled())throw Error('已停止任务');
 if(!['md','txt'].includes(format)&&!reviewed?.allPagesReviewed)throw Error('编辑成果尚未完成真实页面核对');
 await readOutput(target,name);
 if(fileHash(source.path)!==sourceSha256||fileHash(target)!==outputSha256)throw changed();
 if(guidance!==hash(JSON.stringify(job.guidance||[])))throw taskFailure('TASK_AUDIT_CHANGED','编辑期间收到新的要求，已停止旧版本交付，请继续按最新要求处理');
 if(cancelled())throw Error('已停止任务');
 const verificationKind=['md','txt'].includes(format)?'native_text_operations':'native_operations_and_render';
 const file={id,name,path:target,url:'/api/preview/outputs/'+id,parentId:source.id,version:(source.version||1)+1,createdAt:new Date().toISOString(),changes:evidence.changed};
 (cp.contentChecks??={})[id]={artifactId:id,format,nativeEditVerified:true,verificationKind,sourceId:source.id,sourceSha256,outputSha256,...(format==='xlsx'&&evidence.recalculated===true&&evidence.recalculationNeeded===false?{recalculated:true}:{}),...(reviewed?{allPagesReviewed:reviewed.allPagesReviewed,pageCount:reviewed.pageCount}:{}),verifiedAt:new Date().toISOString()};
 job.files.push(file);save();return {id,name,...evidence,validated:true,version:file.version,verificationKind};
}

export function assertNativeEditSnapshot(job,snapshot,files=job.files||[]){
 const consumed=new Set(Object.keys(job.checkpoint.nativeEditSources||{})),native=[...new Map([...files,...[...(job.files||[]),...(job.checkpoint.intermediateOutputs||[])].filter(f=>consumed.has(f.id))].filter(f=>isNativeEdit(job,f)).map(f=>[f.id,f])).values()];if(!native.length)return;
 const actual=new Map((snapshot?.files||[]).map(f=>[f.id,f.sha256]));
 for(const file of native){
  const c=job.checkpoint.contentChecks?.[file.id];
  if(!c?.nativeEditVerified||c.sourceId!==file.parentId||!c.sourceSha256||!c.outputSha256||actual.get(file.id)!==c.outputSha256||actual.get(c.sourceId)!==c.sourceSha256||!['md','txt'].includes(c.format)&&!c.allPagesReviewed)throw changed();
 }
 for(const [id,source] of Object.entries(job.checkpoint.nativeEditSources||{}))if(actual.get(id)!==source.sha256)throw changed();
}
