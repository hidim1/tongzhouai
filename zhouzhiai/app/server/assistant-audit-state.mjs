import {requiredInputVersion} from './assistant-required-input.mjs';
import {createHash} from 'node:crypto';
import {redact} from './provider.mjs';
import {sourcePageCitationVersion} from './assistant-source-pages.mjs';
import {imageReferenceChoiceEvidence} from './assistant-source-choice.mjs';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function auditRequirements(job,draft,workflows){
 const cp=job.checkpoint,plan=cp.workPlan;
 const steps=plan.steps.map(({status:_,verification:_v,...requirement})=>requirement);
 return hash({request:job.message,contract:job.taskContract,formats:job.deliveryFormats,editOnly:!!job.editOnly,scope:job.fileIds,prior:job.priorOutputIds,guidance:job.guidance||[],imageReferenceSelection:imageReferenceChoiceEvidence(job),conversationFacts:cp.conversationFacts,plan:{...plan,steps},draft,workflows,outputs:(job.files||[]).map(({id,name,parentId,version,changes})=>({id,name,parentId,version,changes}))});
}
export function auditFingerprint(job,draft,workflows,snapshot,fileBuildPolicy=job.checkpoint?.fileBuildPolicy??null){
 const cp=job.checkpoint;
 const evidence=[...new Set((cp.toolReceipts||[]).filter(r=>!r.nativeReuseVerified&&!['zhouzhi_task_plan','zhouzhi_skills','zhouzhi_skill_resource'].includes(r.tool)).map(r=>JSON.stringify([r.tool,!!r.failed,r.arguments,r.summary,r.error])))].sort();
 const outputIds=new Set((job.files||[]).map(f=>f.id)),contentChecks=Object.values(cp.contentChecks||{}).filter(c=>outputIds.has(c.artifactId)).map(({artifactId,format,contentVerified,nativeEditVerified,verificationKind,sourceId,sourceSha256,outputSha256,recalculated,allPagesReviewed,pageCount,pdfContentVersion,verificationScope,embeddedObjectFidelity,checkedNoteParagraphs,checkedEquations})=>({artifactId,format,contentVerified,nativeEditVerified,verificationKind,sourceId,sourceSha256,outputSha256,recalculated,allPagesReviewed,pageCount,pdfContentVersion,verificationScope,embeddedObjectFidelity,checkedNoteParagraphs,checkedEquations})).sort((a,b)=>String(a.artifactId).localeCompare(String(b.artifactId)));
 return hash({requiredInputVersion,sourcePageCitationVersion,fileBuildPolicy,requirements:auditRequirements(job,draft,workflows),snapshot,evidence,contentChecks,readCoverage:cp.readCoverage,nativeTextCoverage:cp.nativeTextCoverage,pageCoverage:cp.pageCoverage,claims:cp.researchClaims,sources:job.searchReferences,webSources:Object.entries(cp.webSources||{}).map(([url,s])=>({url,fingerprint:s.fingerprint,textVersion:s.textVersion}))});
}
export function changedAuditFiles(before,after){
 const prior=new Map((before?.files||[]).map(f=>[f.id,f.sha256]));
 return (after?.files||[]).filter(f=>prior.has(f.id)&&typeof prior.get(f.id)==='string'&&prior.get(f.id)!==f.sha256).map(f=>f.id);
}
// Bounded private diagnostics only. Never used to authorize delivery or to
// construct a later prompt; the current validated verdict remains authoritative.
export function recordTaskAudit(job,{draft,stage='before_file_build',verdict,reviewerVerdict,durationMs,errorCode,inputMetrics}){
 const cp=job.checkpoint,history=cp.auditHistory??=[],safe=value=>redact(String(value||'')).slice(0,900);
 const checks=(verdict?.checks||[]).slice(0,21).map(check=>{
  const original=reviewerVerdict?.checks.find(c=>c.id===check.id);
  return {id:safe(check.id).slice(0,48),status:check.status,reason:safe(check.reason),...(original&&(original.status!==check.status||original.reason!==check.reason)?{reviewerStatus:original.status,reviewerReason:safe(original.reason)}:{})};
 });
 const metrics=Object.fromEntries(['summaryCharacters','toolDefinitionsCharacters','toolCount','retainedShortReads','retainedImages'].filter(k=>Number.isSafeInteger(inputMetrics?.[k])&&inputMetrics[k]>=0&&inputMetrics[k]<=2000000).map(k=>[k,inputMetrics[k]]));
 cp.auditSequence=(cp.auditSequence||0)+1;
 history.push({sequence:cp.auditSequence,at:new Date().toISOString(),stage:['before_response_delivery','before_final_delivery'].includes(stage)?stage:'before_file_build',round:cp.repairRounds||0,draftFingerprint:hash(draft),durationMs:Math.max(0,Math.round(durationMs||0)),...(Object.keys(metrics).length?{inputMetrics:metrics}:{}),...(errorCode?{errorCode:/^[A-Z][A-Z0-9_]{1,63}$/.test(errorCode)?errorCode:'TASK_AUDIT_UNAVAILABLE'}:{ready:!!verdict.ready,reviewerReady:!!reviewerVerdict?.ready,checks})});
 if(history.length>8)history.splice(0,history.length-8);
}
