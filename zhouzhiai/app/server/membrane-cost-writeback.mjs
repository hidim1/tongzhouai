import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';
import {projectDir,getProject,save as saveWorkspace} from './store.mjs';
import {normalizeStepOne,engineeringKey} from '../shared/membrane-step-one.mjs';
import {fingerprint} from './membrane-bom-evidence.mjs';
import {confirmedListHash,planConfirmedCost,writeConfirmedCost} from './membrane-confirmed-cost.mjs';
import {publicError} from './member-policy.mjs';
const active=new Map();
export async function stopCostWriteback(id){const run=active.get(id);if(run){run.controller.abort();await run.cancelAI(id);}}
export const publicCostWriteback=j=>({id:j.id,type:j.type,status:j.status,phase:j.phase,error:j.error,versionId:j.versionId,document:j.document,operations:j.operations||[]});
export function costWritebackVersion(j,db){const v=db.versions.find(v=>v.id===j.versionId&&v.projectId===j.projectId);return{...publicCostWriteback(j),...(j.status==='completed'?{version:v}: {})};}
const signature=(p,v)=>fingerprint(Buffer.from(JSON.stringify([p.stepOne?.revision||0,engineeringKey(normalizeStepOne(p.stepOne?.draft||{})),confirmedListHash(v)])));

export function startCostWriteback({p,audit,version,prior,db,save,askAI,cancelAI,validateSources}){
 const source=p.stepOneFiles?.exports?.find(d=>d.id===audit.linkedProjectSources?.scaleDocumentId&&d.kind==='scale');if(!source)throw Error('请沿用步骤一的规模计算书，再确认使用清单');
 const bytes=fs.readFileSync(source.path);if(fingerprint(bytes)!==audit.sources.scale.sha256)throw Error('规模计算书来源已变化，请重新核对');
 const listHash=confirmedListHash(version),accepted=version.bomAudit.costWriteback,previous=p.stepOneFiles.exports.find(d=>d.id===accepted?.documentId);
 if(accepted?.listHash===listHash&&previous&&fs.existsSync(previous.path)&&fingerprint(fs.readFileSync(previous.path))===previous.sha256)return{...version,duplicate:true,scaleDocument:{id:previous.id,name:'规模计算表.xlsx',url:`/api/preview/projects/${p.id}/step-one/documents/${previous.id}/download`}};
 const snapshot=signature(p,version),inputKey=fingerprint(Buffer.from(JSON.stringify([audit.id,version.bomAudit.viewId,snapshot,source.sha256]))),existing=db.jobs.find(j=>j.type==='cost-writeback'&&j.projectId===p.id&&j.inputKey===inputKey&&j.status==='running');if(existing)return costWritebackVersion(existing,db);
 const id='cost-writeback-'+randomUUID(),folder=path.join(projectDir(p.id),'cost-writebacks',id);fs.mkdirSync(folder,{recursive:true,mode:0o700});fs.writeFileSync(path.join(folder,'source.xlsx'),bytes,{mode:0o400});
 const j={id,type:'cost-writeback',projectId:p.id,auditId:audit.id,versionId:version.id,inputKey,status:'running',phase:'正在将确认清单回填成本核算表',createdAt:new Date().toISOString(),operations:[],files:[]};if(!prior)db.versions.push(version);db.jobs.push(j);save();
 const controller=new AbortController();active.set(id,{controller,cancelAI});const frozen=structuredClone(version),started=Date.now(),check=()=>{if(controller.signal.aborted||j.status!=='running')throw Error('清单回填已停止');const current=getProject(p.id);if(signature(current,version)!==snapshot)throw Object.assign(Error('项目或清单已在其他页面更新，请重新确认使用清单'),{status:409});validateSources();};
 const record=r=>{j.operations.push({...r,at:new Date().toISOString()});fs.appendFileSync(path.join(folder,'receipts.jsonl'),JSON.stringify(j.operations.at(-1))+'\n',{mode:0o600});save();};
 void(async()=>{let outputFile;try{
  const plan=await planConfirmedCost({id,version:frozen,askAI,onReceipt:record,beforeRetry:check,cancelled:()=>controller.signal.aborted});check();
  const at=new Date().toISOString(),written=await writeConfirmedCost(bytes,frozen,{rows:plan.rows,at});check();
  const current=getProject(p.id);if(fingerprint(fs.readFileSync(source.path))!==source.sha256)throw Error('原规模计算书已发生变化，未采用旧文件');
  const documentId='step-export-'+randomUUID(),out=path.join(projectDir(p.id),'step-one','exports');fs.mkdirSync(out,{recursive:true});outputFile=path.join(out,documentId+'.xlsx');fs.writeFileSync(outputFile,written.bytes,{flag:'wx',mode:0o600});
  const root=source.costWriteback?.rootScaleSha256||source.sha256,entry={...source,id:documentId,path:outputFile,name:'规模计算表.xlsx',sha256:fingerprint(written.bytes),size:written.bytes.length,version:current.stepOneFiles.exports.filter(d=>d.kind==='scale').length+1,createdAt:at,costWriteback:{jobId:id,auditId:audit.id,viewId:version.bomAudit.viewId,versionId:version.id,revision:version.revision||0,listHash,sourceDocumentId:source.id,sourceScaleSha256:source.sha256,rootScaleSha256:root}};
  const oldAcceptance=version.bomAudit.quantityAcceptance,oldWriteback=version.bomAudit.costWriteback,oldActive=current.stepOneFiles.activeScaleDocumentId,oldNode=current.stepOneFiles.activeNodeId;
  current.stepOneFiles.exports.push(entry);current.stepOneFiles.activeScaleDocumentId=entry.id;current.stepOneFiles.activeNodeId=entry.nodeId;
  version.bomAudit.quantityAcceptance={at,revision:version.revision||0};version.bomAudit.costWriteback={documentId:entry.id,jobId:id,listHash,revision:version.revision||0,at};
  try{saveWorkspace();save();}catch(e){current.stepOneFiles.exports=current.stepOneFiles.exports.filter(d=>d.id!==entry.id);current.stepOneFiles.activeScaleDocumentId=oldActive;current.stepOneFiles.activeNodeId=oldNode;version.bomAudit.quantityAcceptance=oldAcceptance;version.bomAudit.costWriteback=oldWriteback;saveWorkspace();throw e;}
  j.document={id:entry.id,name:entry.name,size:entry.size,sha256:entry.sha256,url:`/api/preview/projects/${p.id}/step-one/documents/${entry.id}/download`};record({operation:'write_confirmed_cost_sheet',rows:written.rows,listHash,sourceScaleSha256:source.sha256,sha256:entry.sha256,onlyCostWorksheetChanged:true});j.status='completed';j.phase='已使用清单并回填规模计算书成本核算表';
 }catch(e){if(outputFile&&!j.document)fs.rmSync(outputFile,{force:true});if(j.status==='running'){j.status='failed';j.error=publicError(e.message);j.phase='成本表未完成回填，已保留原文件和清单';}}
 finally{active.delete(id);j.elapsedMs=Date.now()-started;j.completedAt=new Date().toISOString();save();}})();
 return publicCostWriteback(j);
}
