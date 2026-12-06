import {useEffect,useRef,useState} from 'react';
import {api} from './api';
type Run = {id:string;status:string;stage:string;revision:number;savedRevision?:number;nodeId:string;message:string;auditId?:string;issues?:string[];views?:{id:string;title:string}[]};
export function MembraneRunControls({projectId,nodeId,bridge,disabled,onState,brief}:any){
 const [run,setRun]=useState<Run|null>(null),[view,setView]=useState(''),[error,setError]=useState(''),[pollError,setPollError]=useState(''),[sending,setSending]=useState(false);
 const current=useRef<Run|null>(null),sync=useRef(onState),serial=useRef(0),alive=useRef(false);
 sync.current=onState;
 const base='/preview/projects/'+encodeURIComponent(projectId)+'/membrane-run';
 const accept=(value:Run|null)=>{
  setPollError('');const old=current.current;current.current=value;setRun(value);
  if(old?.id!==value?.id||old?.status!==value?.status||old?.stage!==value?.stage||old?.savedRevision!==value?.savedRevision)sync.current?.(value);
 };
 useEffect(()=>{
  alive.current=true;let live=true,timer:ReturnType<typeof setTimeout>;
  async function poll(){
   const order=serial.current;
   try{const next=await api<Run|null>(base);if(live&&order===serial.current)accept(next);}
   catch(e){if(live&&order===serial.current)setPollError('暂时无法刷新进度，正在重试。'+(e as Error).message);}
   if(live)timer=setTimeout(poll,current.current&&['running','checklist'].includes(current.current.status)?1500:6500);
  }
  void poll();return()=>{live=false;alive.current=false;clearTimeout(timer);};
 },[base]);
 const execute=async()=>{
  setSending(true);setError('');serial.current++;
  try{
   const revision=await bridge.current.flush(!run||['completed','stopped','input'].includes(run.status));
   const next=await api<Run>(base,{expectedRevision:revision,nodeId,runId:run?.id||null,viewId:view,acknowledge:run?.status==='conflict',brief:brief||''});
   if(alive.current){serial.current++;accept(next);setView('');}
  }catch(e){if(alive.current)setError((e as Error).message);}
  finally{if(alive.current)setSending(false);}
 };
 return <>
  <button className="zh-secondary" disabled={disabled||sending||!!pollError||!nodeId||run?.status==='running'||run?.status==='checklist'||run?.status==='view'&&!view} onClick={()=>void execute()}>{!run||run.status==='completed'||run.status==='stopped'?'运行全流程':run.status==='running'?'全流程执行中':run.status==='checklist'?'等待采用清单':run.status==='conflict'?'确认差异并继续':'继续全流程'}</button>
  {run&&['checklist','view','input','conflict','attention'].includes(run.status)&&<button className="zh-link" disabled={sending||!!pollError} onClick={async()=>{setSending(true);setError('');serial.current++;try{const value=await api<Run>(base+'/stop',{runId:run.id});if(alive.current){serial.current++;accept(value);}}catch(e){if(alive.current)setError((e as Error).message);}finally{if(alive.current)setSending(false);}}}>结束全流程</button>}
  {(run||error||pollError)&&<div className="mw-run-controls">
  {run&&<span role="status">{run.message}</span>}
  {run?.status==='view'&&<select aria-label="全流程采用的图纸视图" value={view} onChange={e=>setView(e.target.value)}><option value="">请选择图纸视图</option>{run.views?.map(v=><option key={v.id} value={v.id}>{v.title||v.id}</option>)}</select>}
  {!!run?.issues?.length&&<details><summary>查看待核对项（{run.issues.length}）</summary>{run.issues.map((s,i)=><p key={i}>{s}</p>)}</details>}
  {pollError&&<span role="status" className="zh-inline-error">{pollError}</span>}
  {error&&<span role="alert" className="zh-inline-error">{error}</span>}
  </div>}
 </>;
}
