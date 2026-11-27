import React from 'react';
import {AssistantFiles,type AssistantFile} from './AssistantFiles';

type Task = {id:string;status:string;phase?:string;error?:string;canResume?:boolean;files?:AssistantFile[]};
export function AssistantTaskStatus({job,busy,onCancel,onContinue,onPreview=()=>{}}:{job?:Task;busy:boolean;onCancel:(id:string)=>void;onContinue:(id:string)=>void;onPreview?:(file:AssistantFile)=>void}){
  if(!job)return null;
  const files=job.status!=='completed'&&!!job.files?.length?<section className="zh-partial-results" aria-label="已保留成果"><p>已保留以下成果，任务尚未全部完成。</p><AssistantFiles files={job.files} onPreview={onPreview}/></section>:null;
  if(job.status==='waiting_user')return <><div className="zh-task-question" role="status">
    <strong>等待你补充后继续</strong>
    <p>请回答上方问题，已完成的处理会保留；待发送消息暂不执行。</p>
    <button type="button" className="zh-link" disabled={busy} onClick={()=>onCancel(job.id)}>取消此任务</button>
  </div>{files}</>;
  if(job.status==='failed')return <><div className="zh-inline-error" role="alert">
    上次执行未成功：{job.error||'任务未完成，请稍后重试。'}
    {job.canResume&&<button type="button" className="zh-link" disabled={busy} onClick={()=>onContinue(job.id)}>继续处理</button>}
  </div>{files}</>;
  return job.status==='cancelled'?files:null;
}
