import {useEffect,useRef,useState,type ReactNode} from 'react';
import {api} from './api';
import {currentDrawingFiles,projectEvidenceOutdated,prepareProjectDocuments} from './project-step-documents.mjs';
export function FlowDraft({projectId,running,projectFiles,onProjectFilesChanged,actions,onBusyChange,documentNodeId,sourceEditing=false,sourceRevision}:{sourceEditing?:boolean,sourceRevision?:number|null,documentNodeId?:string|null,projectId:string,running:boolean,projectFiles:any,onProjectFilesChanged:()=>Promise<void>,actions:ReactNode,onBusyChange?:(busy:boolean)=>void}){
 const [,setHistory]=useState<any[]>([]),[selected,setSelected]=useState(''),[record,setRecord]=useState<any>(null),[error,setError]=useState(''),[sending,setSending]=useState(false);
 const changedRef=useRef(onProjectFilesChanged),busyRef=useRef(onBusyChange);changedRef.current=onProjectFilesChanged;busyRef.current=onBusyChange;
 const [engineeringInputs,setEngineeringInputs]=useState<Record<string,string>>({});
 const generation=useRef(0),base=`/preview/projects/${projectId}/flow-drafts`;
 useEffect(()=>{const n=++generation.current;setRecord(null);setSelected('');setHistory([]);setEngineeringInputs({});setError('');void api<any[]>(base).then(h=>{if(n===generation.current){setHistory(h);setSelected(h.at(-1)?.id||'');setEngineeringInputs(h.at(-1)?.engineeringInputs||{});}}).catch(e=>{if(n===generation.current)setError(e.message);});return()=>{generation.current++;};},[base]);
 useEffect(()=>{if(!selected)return;const n=generation.current;let stopped=false,timer:ReturnType<typeof setTimeout>;const poll=async()=>{try{const r=await api<any>(base+'/'+selected);if(stopped||generation.current!==n)return;setRecord(r);setHistory(h=>h.map(x=>x.id===r.id?r:x));if(r.status==='running')timer=setTimeout(poll,2000);else if(r.status==='completed')void changedRef.current().catch(e=>{if(!stopped&&generation.current===n)setError(e.message);});}catch(e){if(!stopped&&generation.current===n)setError((e as Error).message);}};void poll();return()=>{stopped=true;clearTimeout(timer);};},[base,selected]);
 const active=sending||record?.status==='running';useEffect(()=>{busyRef.current?.(active);},[active]);useEffect(()=>()=>busyRef.current?.(false),[]);
 const start=async()=>{const n=generation.current;setSending(true);setError('');try{const current:any=await api('/preview/projects/'+projectId+'/process-drawing');if(generation.current!==n)return;if(current.uploaded)throw Error('本项目已上传工艺流程图，请直接核对部件与数量');const docs=await prepareProjectDocuments(api,projectId,{both:true,nodeId:documentNodeId});if(generation.current!==n)return;const r:any=await api(base,{primary:'scale',proposalDocumentId:docs.proposal.id,scaleDocumentId:docs.scale.id,engineeringInputs});if(generation.current!==n)return;const detail=r.id===selected?await api<any>(base+'/'+r.id):r;if(generation.current!==n)return;setRecord(detail);setHistory(h=>[...h.filter(x=>x.id!==r.id),detail]);setSelected(r.id);await changedRef.current();}catch(e){if(generation.current===n)setError((e as Error).message);}finally{if(generation.current===n)setSending(false);}};
 const stop=async()=>{try{const r=await api<any>(base+'/'+selected+'/cancel',{});setRecord(r);}catch(e){setError((e as Error).message);}};
 const outdated=projectEvidenceOutdated({sources:record?.sources,nodeId:record?.result?.projectEquipment?.nodeId,currentNodeId:documentNodeId,linked:true,projectFiles,editing:sourceEditing,sourceRevision});
 // Follow the server's current drawing without interrupting a manually started job.
 const currentId=projectFiles?.uploaded?null:projectFiles?.drawing?.flowDraftId;
 const localReady=record?.id===currentId&&record?.status==='completed';
 const [linked,setLinked]=useState<any>(null),[linkError,setLinkError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{
  let live=true;
  setLinked(null);setLinkError('');
  if(currentId&&!localReady)void api<any>(base+'/'+encodeURIComponent(currentId)).then(r=>{
   if(live)setLinked(r);
  }).catch(e=>{if(live)setLinkError(e.message);});
  return()=>{live=false;};
 },[base,currentId,localReady,retry]);
 const downloadable=currentDrawingFiles(localReady?record:linked,projectFiles,documentNodeId,sourceEditing,sourceRevision);
 return <div className="flow-draft">
  <div className="zh-result-actions mw-main-actions">{actions}<button className="zh-secondary" disabled={!projectFiles||!documentNodeId||sourceEditing||active||running||projectFiles.uploaded} onClick={()=>void start()}>生成工艺流程图</button>{record?.status==='running'&&<button className="zh-secondary" onClick={()=>void stop()}>停止绘图</button>}{downloadable?.map((f:any)=><a key={f.url} className="zh-secondary" href={f.url} download={f.name}>下载工艺流程图（{f.name.split('.').at(-1)?.toUpperCase()}）</a>)}</div>
  {linkError&&<p role="alert" className="zh-inline-error">图纸下载信息读取失败。{linkError} <button className="zh-link" onClick={()=>setRetry(x=>x+1)}>重新读取图纸</button></p>}
  {(error||record?.error)&&<p role="alert" className="zh-inline-error">{error||record.error}</p>}
  {!error&&!record?.error&&record?.status==='needs-input'&&outdated&&<p className="mw-hint">上次绘图核对基于旧版参数。确认当前步骤一后，可重新生成工艺流程图。</p>}
  {!error&&!record?.error&&record?.status==='needs-input'&&!outdated&&<p role="alert" className="zh-inline-error">{record.phase||'本轮尚未生成流程图，请核对绘图条件。'}</p>}
  {record?.status==='running'&&<p role="status" className="mw-hint">正在生成工艺流程图…{record.phase&&` ${record.phase}`}</p>}
 </div>;
}
