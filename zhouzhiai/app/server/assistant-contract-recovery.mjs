import {taskContract,methodConstrainedEdit} from './assistant-task-contract.mjs';
import {taskFailure} from './assistant-recovery.mjs';

// Explicit retry only: old decisions may predate the derived-PDF distinction.
// Never reinterpret a completed effect, accepted guidance or later attachment.
export function refreshDerivedPdfContract(job,session,{explicitResume=false}={}){
 const old=job.taskContract,cp=job.checkpoint;
 if(!explicitResume||job.interactionMode!=='work'||old?.version!==1||old.reason!=='explicit_file_request'||old.authorizationSource!=='current_message'||!old.deliveryAuthorized||old.derivedContent||old.formats?.length!==1||old.formats[0]!=='pdf')return false;
 const oldEdit=old.mode==='edit'&&old.editOnly&&old.sourceSelectionRequired&&!old.sourceFileIds?.length;
 const oldConversion=old.mode==='convert'&&old.pdfConversion&&!old.editOnly;
 if(!oldEdit&&!oldConversion)return false;
 const recorded=Array.isArray(job.attachmentIdsAtSubmission)?job.attachmentIdsAtSubmission:job.fileIds;
 const current=new Set(job.fileIds||[]),ids=[...new Set((recorded||[]).filter(id=>typeof id==='string'&&current.has(id)))];
 const files=(session.files||[]).filter(f=>ids.includes(f.id));
 const candidate=taskContract(job.message,[],{attachments:files.map(({id,name})=>({id,name}))});
 if(!candidate.derivedContent||!candidate.deliveryAuthorized||candidate.mode!=='create'||candidate.editOnly||candidate.formats.length!==1||candidate.formats[0]!=='pdf')return false;
 if(!ids.length||files.length!==ids.length)throw taskFailure('TASK_SOURCE_UNAVAILABLE','原任务的提交资料暂不可读取，不能改用后来上传的资料。请恢复原资料，或重新发送任务并确认原件。');
 if((old.sourceFileIds||[]).some(id=>!ids.includes(id)))throw taskFailure('TASK_INVALID_INPUT','原任务的资料范围需要重新确认，已保留记录。请重新发送完整要求并确认原件。');
 const reads=new Set(['zhouzhi_list_files','zhouzhi_read_file','zhouzhi_read_draft','zhouzhi_inspect_template','zhouzhi_read_template_text','zhouzhi_read_chart','zhouzhi_structure','zhouzhi_view_page','zhouzhi_view_image','zhouzhi_history','zhouzhi_versions','zhouzhi_search_files','zhouzhi_find_relevant','zhouzhi_semantic_find','zhouzhi_read_web_source','zhouzhi_research_evidence','zhouzhi_calculate','zhouzhi_table_stats','zhouzhi_pivot_table','zhouzhi_compare_tables','zhouzhi_reconcile_tables','zhouzhi_knowledge','zhouzhi_memory_semantic','zhouzhi_skills','zhouzhi_skill_resource','zhouzhi_task_plan','zhouzhi_document_design']);
 if(!cp||(job.guidance||[]).length||(job.files||[]).length||(job.answerUpdates||[]).length||job.answer||job.deliveryStarted||cp.stage==='delivery'||cp.result||cp.deliveryEvidence||cp.clarification||cp.clarificationAnswered||(cp.intermediateOutputs||[]).length||Object.keys(cp.contentChecks||{}).length||cp.nativePdfSources||cp.nativeEditSources||cp.literalTextSources||cp.directPdfDelivery||(cp.toolReceipts||[]).some(r=>!reads.has(r.tool))||(session.messages||[]).some(m=>m.role==='assistant'&&m.jobId===job.id))throw taskFailure('TASK_INVALID_INPUT','原任务已有补充、成果或执行记录，已保留处理结果。请重新发送完整要求，并确认要处理的原件。');
 const hashes=new Map();
 for(const snapshot of [cp.contractRecoverySourceSnapshot,cp.audit?.snapshot])for(const f of snapshot?.files||[])if(ids.includes(f.id)&&/^[a-f0-9]{64}$/.test(f.sha256||'')&&!hashes.has(f.id))hashes.set(f.id,{id:f.id,sha256:f.sha256});
 for(const receipt of cp.toolReceipts||[]){if(receipt.failed||hashes.has(receipt.fileId)||!ids.includes(receipt.fileId)||!['zhouzhi_inspect_template','zhouzhi_read_chart','zhouzhi_read_template_text'].includes(receipt.tool))continue;try{const value=JSON.parse(receipt.summary);if(/^[a-f0-9]{64}$/.test(value.fingerprint))hashes.set(receipt.fileId,{id:receipt.fileId,sha256:value.fingerprint});}catch{}}
 if(ids.some(id=>!hashes.has(id)&&(cp.readCoverage?.[id]||cp.pageCoverage?.[id]||(cp.toolReceipts||[]).some(r=>r.fileId===id&&!r.failed))))throw taskFailure('TASK_INVALID_INPUT','原任务的读取记录无法确认资料版本，已保留记录。请确认原件后重新发送任务。');
 const history=cp.contractRecoveryHistory??=[];
 history.push({version:2,kind:'derived_pdf',at:new Date().toISOString(),previousContract:structuredClone(old),sourceSnapshot:ids,previousDraft:cp.analysisDraft,previousPlan:cp.workPlan,previousAudit:cp.audit,previousRecovery:cp.recovery});if(history.length>3)history.shift();
 cp.contractRecoverySourceSnapshot={files:[...hashes.values()]};
 for(const key of ['analysisDraft','pendingRepair','audit','unfinished','recovery','workPlan','skills','sourceSelection','resumeInstructions','nextFileIndex'])delete cp[key];
 cp.stage='analysis';cp.repairRounds=0;cp.repairHistory=[];
 job.taskContract=candidate;job.deliveryFormats=[...candidate.formats];job.editOnly=false;job.fileIds=ids;job.priorOutputIds=[];job.deliveryStarted=false;job.needsInput=false;delete job.analysisMode;
 return true;
}

// Only refresh one known false exclusion after an explicit user resume. History,
// later uploads and stored assistant suggestions cannot add new authorization.
export function refreshMethodEditContract(job,session,{explicitResume=false}={}){
 const old=job.taskContract,cp=job.checkpoint;
 if(!explicitResume||job.interactionMode==='chat'||old?.reason!=='delivery_excluded'||old.deliveryAuthorized||(old.formats||[]).length||!methodConstrainedEdit(job.message))return false;
 const recorded=Array.isArray(job.attachmentIdsAtSubmission)?job.attachmentIdsAtSubmission:job.fileIds;
 const current=new Set(job.fileIds||[]),ids=[...new Set((recorded||[]).filter(id=>typeof id==='string'&&current.has(id)))];
 const files=(session.files||[]).filter(f=>ids.includes(f.id));
 const candidate=taskContract(job.message,[],{attachments:files.map(({id,name})=>({id,name}))});
 if(!candidate.deliveryAuthorized||candidate.mode!=='edit'||!candidate.editOnly)return false;
 if(!ids.length||files.length!==ids.length)throw taskFailure('TASK_SOURCE_UNAVAILABLE','原任务的提交资料暂不可读取，不能改用后来上传的资料。请恢复原资料，或重新发送任务并确认原件。');
 const readOnly=new Set(['zhouzhi_list_files','zhouzhi_read_file','zhouzhi_read_draft','zhouzhi_inspect_template','zhouzhi_read_template_text','zhouzhi_read_chart','zhouzhi_structure','zhouzhi_view_page','zhouzhi_view_image','zhouzhi_history','zhouzhi_versions','zhouzhi_search_files','zhouzhi_find_relevant','zhouzhi_semantic_find','zhouzhi_read_web_source','zhouzhi_research_evidence','zhouzhi_calculate','zhouzhi_table_stats','zhouzhi_pivot_table','zhouzhi_compare_tables','zhouzhi_reconcile_tables','zhouzhi_knowledge','zhouzhi_memory_semantic','zhouzhi_skills','zhouzhi_skill_resource','zhouzhi_task_plan']);
 if(!cp||(job.guidance||[]).length||(job.files||[]).length||(job.answerUpdates||[]).length||job.deliveryStarted||cp.stage==='delivery'||cp.result||cp.deliveryEvidence||cp.clarification||(cp.toolReceipts||[]).some(r=>!r.failed&&!readOnly.has(r.tool)))throw taskFailure('TASK_INVALID_INPUT','原任务已有补充要求或成果，已保留处理结果。请重新发送完整要求，并确认要处理的原件。');
 const history=cp.contractRecoveryHistory??=[];
 history.push({version:1,at:new Date().toISOString(),previousContract:structuredClone(old),sourceSnapshot:ids,selectedSources:candidate.sourceFileIds||[],previousDraft:cp.analysisDraft,previousPlan:cp.workPlan,previousAudit:cp.audit,previousRecovery:cp.recovery});if(history.length>3)history.shift();
 // Preserve the original byte guard even though the old decision/draft is stale.
 const priorHashes=new Map((cp.audit?.snapshot?.files||[]).filter(f=>ids.includes(f.id)&&typeof f.sha256==='string').map(f=>[f.id,f]));
 for(const receipt of cp.toolReceipts||[]){if(receipt.failed||priorHashes.has(receipt.fileId)||!ids.includes(receipt.fileId)||!['zhouzhi_inspect_template','zhouzhi_read_chart','zhouzhi_read_template_text'].includes(receipt.tool))continue;try{const value=JSON.parse(receipt.summary);if(/^[a-f0-9]{64}$/.test(value.fingerprint))priorHashes.set(receipt.fileId,{id:receipt.fileId,sha256:value.fingerprint});}catch{}}
 cp.contractRecoverySourceSnapshot={files:[...priorHashes.values()]};
 for(const key of ['analysisDraft','result','pendingRepair','audit','unfinished','recovery','workPlan','skills','sourceSelection'])delete cp[key];
 cp.stage='analysis';cp.repairRounds=0;cp.repairHistory=[];
 job.taskContract=candidate;job.deliveryFormats=[...candidate.formats];job.editOnly=candidate.editOnly;
 job.fileIds=candidate.sourceFileIds?.length?[...candidate.sourceFileIds]:ids;
 job.priorOutputIds=[];job.deliveryStarted=false;job.needsInput=false;delete job.analysisMode;
 return true;
}
