import {useEffect,useState} from 'react';
import {api} from './api';

type Clause={id:string;category:string;requirement:string;fileName:string;sourceLabel?:string;quote:string};
type Review={status:string;error?:string;review?:{clauses:Clause[];clarifications:string[];unreadPages?:string[]}};
export function TenderReview({project}:{project:{id:string;files:{id:string;status:string}[]}}){
 const [state,setState]=useState<Review|null>(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 const base='/preview/projects/'+encodeURIComponent(project.id)+'/tender-review';
 const files=JSON.stringify(project.files.map(f=>[f.id,f.status]));
 useEffect(()=>{
  let active=true,timer:ReturnType<typeof setTimeout>;
  setState(null);setError('');
  async function read(){
   try{
    const result=await api<Review|null>(base);
    if(!active)return;
    setState(result);
    if(result?.status==='running')timer=setTimeout(read,1800);
   }catch(e){if(active)setError((e as Error).message);}
  }
  if(files!=='[]')void read();
  return()=>{active=false;clearTimeout(timer);};
 },[base,files,attempt]);
 if(!project.files.length)return null;
 const retry=async()=>{
  setError('');
  try{const r=await api<Review>(base,{});setState(r);setAttempt(i=>i+1);}
  catch(e){setError((e as Error).message);}
 };
 if(state?.review)return <details className="mw-details"><summary>招标资料解读 · {state.review.clauses.length} 条要求</summary>
  {state.review.clauses.map(c=><p key={c.id}><b>{c.id} · {c.category}</b>　{c.requirement}<br/><small>{c.sourceLabel||c.fileName}　“{c.quote}”</small></p>)}
  {!!state.review.clarifications.length&&<p>以下为上传时的初审记录。采用清单后，最新结论见技术响应与偏差表。</p>}
  {state.review.clarifications.map((s,i)=><p key={i}>上传时初审 · {s}</p>)}
  {!!state.review.unreadPages?.length&&<button className="zh-link" onClick={()=>void retry()}>重新识别待核扫描页</button>}
 </details>;
 return <div className="mw-hint" role="status">{error||state?.error||(state?.status==='running'?'正在解读招标资料…':'尚无本版招标资料解读')}
  {state?.status!=='running'&&<button className="zh-link" onClick={()=>void retry()}>解读招标资料</button>}
 </div>;
}
