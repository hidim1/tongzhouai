import {createHash} from 'node:crypto';

const stable=(value,unordered=false)=>Array.isArray(value)?(unordered?value.map(v=>stable(v,true)).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))):value.map(v=>stable(v))):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k],unordered)])):value;
const nonProgressTools=new Set(['zhouzhi_task_plan','zhouzhi_skills','zhouzhi_skill_resource','zhouzhi_document_design','zhouzhi_share_answer','zhouzhi_list_files','zhouzhi_versions','zhouzhi_read_file','zhouzhi_read_template_text','zhouzhi_read_draft','zhouzhi_view_page','zhouzhi_view_image','zhouzhi_edit_file','zhouzhi_edit_template','zhouzhi_edit_workbook','zhouzhi_export_pdf','zhouzhi_convert_text','zhouzhi_generate_image']);
// Private facts for file-repair stopping, never a correctness/authorization
// verdict. Answer wording, names, plan rows and duplicate reads are not fixes.
export function fileRepairState(job,snapshot,draft){
 const cp=job.checkpoint,hashes=new Map((snapshot?.files||[]).map(f=>[f.id,f.sha256])),checks=cp.contentChecks||{};
 const artifacts=(job.files||[]).flatMap(f=>{
  const sha256=hashes.get(f.id);if(!sha256)return[];const c=checks[f.id]||{};
  return[{format:f.name?.split('.').at(-1)?.toLowerCase(),sha256,contentVerified:c.contentVerified,nativeEditVerified:c.nativeEditVerified,allPagesReviewed:c.allPagesReviewed,recalculated:c.recalculated,pdfContentVersion:c.pdfContentVersion,verificationScope:c.verificationScope}];
 });
 const facts=(cp.toolReceipts||[]).filter(r=>!r.failed&&!r.cached&&!r.nativeReuseVerified&&!nonProgressTools.has(r.tool)).map(r=>JSON.stringify([r.tool,r.arguments,r.summary]));
 const unique=values=>[...new Set(values.map(v=>JSON.stringify(stable(v))))].sort();
 return stable({version:1,artifacts:unique(artifacts),plans:job.editOnly?[]:draft.files||[],coverage:stable({text:cp.readCoverage,nativeText:cp.nativeTextCoverage,pages:cp.pageCoverage},true),webSources:unique(Object.values(cp.webSources||{}).map(s=>({url:s.url,fingerprint:s.fingerprint,textVersion:s.textVersion}))),research:unique((cp.researchClaims||[]).map(c=>({claim:c.claim,quote:c.quote,value:c.value,urls:stable(c.urls,true),supportedExcerpt:c.supportedExcerpt}))),facts:[...new Set(facts)].sort()});
}

// Bound repeated work, not total task duration. Never erase completed effects.
export function repairDecision(checkpoint,verdict,draft,{pendingFileDelivery=false,fileState}={}){
 const missing=verdict.checks.filter(c=>c.status==='missing');
 const evidence=[...new Set((checkpoint.toolReceipts||[]).filter(r=>!r.failed&&!r.cached&&r.tool!=='zhouzhi_task_plan').map(r=>JSON.stringify([r.tool,r.arguments,r.summary])))];
 // Rephrasing an inability to produce a required file is not a new result.
 // New executable plans or real tool evidence still count as substantive work.
 const progress=pendingFileDelivery?{files:[]}:draft;
 const signature=createHash('sha256').update(JSON.stringify(fileState?['file_repair_facts_v1',fileState]:[missing.map(c=>c.id).sort(),progress,evidence])).digest('hex');
 const history=checkpoint.repairHistory??=[];
 const repeated=history.filter(h=>h.signature===signature).length;
 const rounds=checkpoint.repairRounds||0;
 const result={signature,...(fileState?{progressKind:'artifact_and_evidence'}:{}),missing:missing.map(c=>c.id),round:rounds,continue:rounds<6&&repeated<2,
  reason:rounds>=6?'repair_limit':repeated>=2?'no_progress':'targeted_repair'};
 history.push({...result,at:new Date().toISOString()});if(history.length>20)history.shift();return result;
}

export function taskFailure(code,message,details={}){return Object.assign(new Error(message),details,{code});}
export function recoveryInfo(error){
 const message=String(error?.message||''),code=typeof error?.code==='string'?error.code:'TASK_EXECUTION_FAILED';
 const kinds={TASK_NEEDS_INPUT:'needs_input',TASK_CANCELLED:'cancelled',TASK_UNAUTHORIZED:'authorization',TASK_UNSUPPORTED:'unsupported',TASK_INVALID_INPUT:'unsupported',TASK_DELIVERY_UNVERIFIED:'unsupported',TASK_SOURCE_CHANGED:'unsupported',TASK_SOURCE_UNAVAILABLE:'recoverable',TASK_REPAIR_EXHAUSTED:'recoverable',TASK_NO_PROGRESS:'recoverable',AI_RECOVERY_FAILED:'recoverable',AI_EMPTY_RESPONSE:'recoverable',AI_FINALIZATION_TIMEOUT:'recoverable',AI_RESPONSE_IDLE:'recoverable'};
 if(kinds[code])return{kind:kinds[code],canResume:kinds[code]==='recoverable',code};
 // Compatibility for older tools without typed failures. Known runtime errors
 // above take precedence over wording and must never masquerade as user input.
 if(/停止|取消/.test(message))return{kind:'cancelled',canResume:false,code};
 if(/未授权|不属于|权限|密钥|凭据|密码|激活|billing|unauthorized|forbidden/i.test(message))return{kind:'authorization',canResume:false,code};
 if(/不支持|暂不|无法安全|格式无效|范围无效|版本已经变化/.test(message))return{kind:'unsupported',canResume:false,code};
 return{kind:'recoverable',canResume:true,code};
}
