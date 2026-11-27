import {containsInternal} from './member-policy.mjs';
const labels={
 method:'正在查找并验证处理方法',analysis:'正在整理任务与资料',translation:'正在处理译文与文档内容',revision:'正在修订文档内容',chat:'正在整理回答',repair:'正在补齐并复核内容',audit:'正在核对任务要求',delivery:'正在制作并检查成果文件',
 read:'正在读取资料',structure:'正在检查文档结构',page:'正在查看文件页面',search:'正在定位资料内容',web:'正在查阅公开资料',evidence:'正在核对资料依据',
 calculate:'正在计算与核对数据',table:'正在整理和核对表格',edit:'正在修改并校验文档',design:'正在安排文档版式',image:'正在生成或修改图片',ocr:'正在识别页面文字',knowledge:'正在查阅知识库',history:'正在回看相关对话',prepare:'正在准备资料处理',clarify:'正在整理需要确认的问题',plan:'正在安排处理步骤',memory:'正在处理已授权的记忆',update:'正在整理阶段性结果',
};
const codes={zhouzhi_discover_skill:'method',zhouzhi_convert_text:'delivery',zhouzhi_read_chart:'read',zhouzhi_read_template_text:'read',zhouzhi_read_file:'read',zhouzhi_read_draft:'read',zhouzhi_list_files:'read',zhouzhi_versions:'read',zhouzhi_inspect_template:'structure',zhouzhi_structure:'structure',zhouzhi_view_page:'page',zhouzhi_view_image:'page',zhouzhi_search_files:'search',zhouzhi_find_relevant:'search',zhouzhi_semantic_find:'search',zhouzhi_read_web_source:'web',zhouzhi_research_evidence:'evidence',zhouzhi_calculate:'calculate',zhouzhi_table_stats:'table',zhouzhi_pivot_table:'table',zhouzhi_compare_tables:'table',zhouzhi_compare_keys:'table',zhouzhi_reconcile_tables:'table',zhouzhi_export_pdf:'delivery',zhouzhi_edit_file:'edit',zhouzhi_edit_template:'edit',zhouzhi_edit_workbook:'edit',zhouzhi_document_design:'design',zhouzhi_generate_image:'image',zhouzhi_ocr_file:'ocr',zhouzhi_knowledge:'knowledge',zhouzhi_history:'history',zhouzhi_skills:'prepare',zhouzhi_skill_resource:'prepare',zhouzhi_clarify:'clarify',zhouzhi_task_plan:'plan',zhouzhi_project_memory:'memory',zhouzhi_preference:'memory',zhouzhi_memory_semantic:'memory',zhouzhi_share_answer:'update'};
export const toolActivityCode=name=>codes[name];
export function stageActivityCode(stage){return stage==='chat-response'?'chat':stage==='draft-audit-loop'?'audit':stage.startsWith('file-delivery:')?'delivery':stage.includes('repair')?'repair':stage==='analysis'?'analysis':null;}
export function startActivity(job,code,{fileName,page}={}){
 if(!labels[code]||job.status!=='running')return null;
 const cp=job.checkpoint??={},items=cp.activities??=[];
 const item={id:String(cp.activitySequence=(cp.activitySequence||0)+1),code,status:'running',startedAt:new Date().toISOString(),...(fileName?{fileName}:{}),...(Number.isSafeInteger(page)&&page>0?{page}:{})};
 items.push(item);while(items.length>80){const terminal=items.findIndex(a=>a.status!=='running');items.splice(terminal<0?0:terminal,1);}return item;
}
export function recordPhaseActivity(job,phase){
 const cp=job.checkpoint??={},code=phase==='正在检索公开资料'?'web':phase==='正在核对检索资料并整理答复'?'evidence':null;
 const previous=cp.activities?.find(a=>a.id===cp.nativeActivityId);
 if(previous?.status==='running'&&previous.code===code)return;
 if(previous)finishActivity(job,previous);delete cp.nativeActivityId;
 if(code){const next=startActivity(job,code);if(next)cp.nativeActivityId=next.id;}
}
export function finishActivity(job,item,status='completed'){
 if(!item||item.status!=='running')return;
 item.status=job.status==='cancelled'?'cancelled':job.status==='waiting_user'?'paused':status;item.completedAt=new Date().toISOString();
}
export function closeAttemptActivities(job){
 for(const item of job.checkpoint?.activities||[])if(item.status==='running')finishActivity(job,item,'cancelled');
 if(job.checkpoint)delete job.checkpoint.nativeActivityId;
}
export function publicTaskActivity(job){
 const known=new Set(['running','completed','failed','cancelled','paused']);
 const all=(job.checkpoint?.activities||[]).filter(a=>labels[a.code]&&known.has(a.status)&&/^\d+$/.test(String(a.id)));
 const active=job.status==='running'?all.filter(a=>a.status==='running').slice(-24):[],remaining=Math.max(0,24-active.length),selected=new Set([...active,...(remaining?all.filter(a=>!active.includes(a)).slice(-remaining):[])]);
 const time=value=>Number.isFinite(Date.parse(value))?new Date(value).toISOString():undefined;
 return all.filter(a=>selected.has(a)).map(a=>{
  let label=labels[a.code];
  const name=typeof a.fileName==='string'?a.fileName:'';
  if(name&&name.length<=120&&!/[\x00-\x1f/\\]/.test(name)&&!containsInternal(name)&&!name.includes('://'))label+='：'+name;
  if(Number.isSafeInteger(a.page)&&a.page>0)label+=' · 第'+a.page+'页';
  const status=a.status==='running'&&job.status!=='running'?(job.status==='completed'?'completed':job.status==='cancelled'?'cancelled':job.status==='waiting_user'?'paused':'failed'):a.status;
  return {id:a.id,label,status,startedAt:time(a.startedAt),...(time(a.completedAt)?{completedAt:time(a.completedAt)}:{})};
 });
}
