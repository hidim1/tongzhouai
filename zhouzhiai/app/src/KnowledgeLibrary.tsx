import React,{useEffect,useState} from 'react';
import {BookOpen,CheckCircle2,FileText,ScanText,Clock3,RefreshCw,Sparkles} from 'lucide-react';
import './knowledge-library.css';
import {KnowledgeGraph,KnowledgeMaterials} from './KnowledgeGraph';
import {KnowledgeDiagnosis} from './KnowledgeDiagnosis';
type Summary={available:boolean;documents:number;ocr:{total:number;completed:number;pending:number;running:number;failed:number;reviewRequired:number}};
type Source={sourceId:string;title:string;revision:number;label:string;ordinal:number;ocrNeedsReview:boolean};
type Review={id:string;steps?:string[];status:string;startedAt:string;totalDocuments:number;sampledDocuments:{id:string;title:string;revision:number}[];evidence:Source[];error?:string;result:null|{tips?:{sourceId:string;quote:string}[];summary:string;findings:{sourceId:string;observation:string;suggestion:string}[];missingKnowledge:string[]}};
function KnowledgeAI({available,connected}:{available:boolean;connected:boolean}){
 const [data,setData]=useState<{publishedTips?:{text:string}[];documents:{id:string;title:string;category:string}[];reviews:Review[]}|null>(null),[documentId,setDocumentId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;const controller=new AbortController();const refresh=async()=>{try{const r=await fetch('/api/knowledge/admin/ai',{signal:controller.signal});if(!r.ok)throw Error();const v=await r.json();if(active)setData(v);}catch{if(active&&!controller.signal.aborted)setError('暂时无法读取资料分析状态。');}};if(available)void refresh();const timer=setInterval(()=>{if(available)void refresh();},5000);return()=>{active=false;controller.abort();clearInterval(timer);};},[available]);
 const current=data?.reviews[0],running=current?.status==='running';
 async function publishTip(index:number,publish:boolean){try{const r=await fetch('/api/knowledge/admin/tips',{method:'POST',headers:{'Content-Type':'application/json','X-Tongzhou-Client':'workspace'},body:JSON.stringify({reviewId:current?.id,index,publish})});if(!r.ok)throw Error();const next=await fetch('/api/knowledge/admin/ai');if(next.ok)setData(await next.json());}catch{setError('小知识发布未完成，请稍后重试。');}}
 async function stop(){try{const r=await fetch('/api/knowledge/admin/ai/stop',{method:'POST',headers:{'X-Tongzhou-Client':'workspace'}});if(!r.ok)throw Error();}catch{setError('暂时无法停止分析，请稍后重试。');}}
 async function run(){setBusy(true);setError('');try{const r=await fetch('/api/knowledge/admin/ai',{method:'POST',headers:{'Content-Type':'application/json','X-Tongzhou-Client':'workspace'},body:JSON.stringify({documentId})});if(!r.ok)throw Error((await r.json()).error||'分析暂未完成，请重试。');const v=await r.json();setData(d=>d?{...d,reviews:[v.review,...d.reviews]}:d);}catch(e){setError(e instanceof Error?e.message:'分析暂未完成，请重试。');}finally{setBusy(false);}}
 return <div className="kl-preparation kl-ai"><div className="kl-preparation-heading"><Sparkles size={20}/><h2>AI 资料分析</h2>{connected&&<span className="kl-connected">AI 已连接</span>}</div><p>选择一份资料，或轮换抽检入库资料。分析保留来源与页码，原文和识别结果不变。</p><div className="kl-ai-actions"><label htmlFor="kl-document">抽检范围</label><select id="kl-document" value={documentId} onChange={e=>setDocumentId(e.target.value)} disabled={busy||running}><option value="">入库资料抽样（每次最多 8 份）</option>{data?.documents.map(d=><option key={d.id} value={d.id}>{d.category} · {d.title}</option>)}</select><button type="button" onClick={()=>void run()} disabled={!available||!data||busy||running}>{busy||running?<RefreshCw size={16} className="zh-spin"/>:<Sparkles size={16}/>} {running?'思考中…':'AI 分析资料'}</button></div><p className="kl-note">智能体从抽检片段入手，遇到识别疑点时可回读同版手册。结果是抽检建议，不代表全库已核实，也不会自动消除待复核项。</p>
 {running&&<button className="kl-stop" onClick={()=>void stop()}>停止分析</button>}
 {error&&<p className="kl-error" role="alert">{error}</p>}{current&&<div className="kl-review" role="status"><h3>{running?'思考中…':current.status==='completed'?'最近一次分析':current.status==='cancelled'?'已停止分析':'分析未完成'}</h3><p className="kl-note">{new Date(current.startedAt).toLocaleString('zh-CN')} · 本次选取 {current.sampledDocuments.length} 份资料、{current.evidence.length} 个片段</p>{!!current.steps?.length&&<details><summary>取证记录（{current.steps.length}）</summary><ol>{current.steps.map((s,i)=><li key={i}>{s}</li>)}</ol></details>}{current.error&&<p>{current.error}</p>}{current.result&&<><p className="kl-result">{current.result.summary}</p>{!!current.result.tips?.length&&<><h4>桌面待机小知识</h4><p className="kl-note">核对适用范围后再发布；只展示原文摘句，可随时停用。</p>{current.result.tips.map((tip,index)=>{const enabled=!!data?.publishedTips?.some(t=>t.text===tip.quote);return <article className="kl-finding" key={index}><p>{tip.quote}</p><small>来源：{current.evidence.find(e=>e.sourceId===tip.sourceId)?.title}</small><div><button className="kl-stop" onClick={()=>void publishTip(index,!enabled)}>{enabled?'停用这条':'发布到待机气泡'}</button></div></article>;})}</>}{current.result.findings.map((f,i)=>{const source=current.evidence.find(e=>e.sourceId===f.sourceId);return <article className="kl-finding" key={i}><p>{f.observation}</p><p className="kl-note">建议：{f.suggestion}</p>{source&&<small>依据：{source.title} · 版本 {source.revision} · {source.label}{source.ocrNeedsReview?' · 识别文字待复核':''}</small>}</article>;})}{current.result.missingKnowledge.length>0&&<><h4>建议补充的知识</h4><ul>{current.result.missingKnowledge.map((s,i)=><li key={i}>{s}</li>)}</ul></>}</>}</div>}
 <div className="kl-future"><BookOpen size={20}/><div><h3>问答与智能体共用知识</h3><p>部件故障诊断结合入库资料与公开技术原文，区分手册依据和 AI 推测；资料抽检继续保留原文和识别疑点。</p></div></div></div>;
}
type Project={id:string;name:string};
export function KnowledgeLibrary({admin=false,aiConnected=false,projects=[]}:{admin?:boolean;aiConnected?:boolean;projects?:Project[]}){
 const [view,setView]=useState<'front'|'manage'>('front');
 const manage=admin&&view==='manage';
 return <section className="kl-page" aria-labelledby="kl-title"><div className="kl-heading"><div className="kl-heading-icon"><BookOpen size={25}/></div><h1 id="kl-title">膜设备知识库</h1></div>
 {admin&&<nav aria-label="知识库视图" className="kl-view-switch"><button aria-pressed={!manage} onClick={()=>setView('front')}>知识问答</button><button aria-pressed={manage} onClick={()=>setView('manage')}>资料管理</button></nav>}
 {manage?<><KnowledgeMaterials/><KnowledgeGraph admin/><KnowledgeAdmin aiConnected={aiConnected}/></>:<><KnowledgeDiagnosis connected={aiConnected} projects={projects}/><KnowledgeGraph/></>}</section>;
}
function KnowledgeAdmin({aiConnected}:{aiConnected:boolean}){
 const [state,setState]=useState<Summary|null>(null),[error,setError]=useState(false);
 useEffect(()=>{
  let active=true;const controller=new AbortController();
  const refresh=async()=>{try{const r=await fetch('/api/knowledge/status',{signal:controller.signal});if(r.status===401){window.location.assign('/login');return;}if(!r.ok)throw Error('unavailable');const value=await r.json();if(active){setState(value);setError(false);}}catch(e){if(active&&!controller.signal.aborted)setError(true);}};
  void refresh();const timer=setInterval(()=>void refresh(),10000);return()=>{active=false;controller.abort();clearInterval(timer);};
 },[]);
 const processing=!!state&&(state.ocr.pending+state.ocr.running)>0;
 return <>
  {error&&<p className="kl-error" role="alert">暂时无法读取资料准备状态，请稍后重试。</p>}
  {!state&&!error?<p className="zh-muted" role="status">正在读取资料状态…</p>:<>
   <div className="kl-metrics"><article><FileText size={21}/><strong>{state?state.documents.toLocaleString():'—'}</strong><span>已收录资料</span></article><article><ScanText size={21}/><strong>{state?state.ocr.completed.toLocaleString():'—'}{state&&state.ocr.total>0&&<small> / {state.ocr.total.toLocaleString()}</small>}</strong><span>已处理识别任务</span></article><article><Clock3 size={21}/><strong>{state?state.ocr.reviewRequired.toLocaleString():'—'}</strong><span>识别疑点待复核</span></article></div>
   <div className="kl-preparation"><div className="kl-preparation-heading">{processing?<RefreshCw size={20} className="zh-spin"/>:<CheckCircle2 size={20}/>}<h2>{processing?'资料文字识别中':state?.available?'资料已入库':'资料正在准备'}</h2></div><p>保留原始资料、来源与版本，识别文字与原页对应保存。</p>{state?.ocr.total? <p className="kl-progress" role="status">{processing?'正在处理扫描页和图片，可稍后回来查看。':'本轮文字识别已处理完成，疑点保留供人工复核。'}{state.ocr.failed>0?' 部分识别任务需要重试。':''}</p>:null}
    <p className="kl-note">故障诊断会读取相关片段；手册、来源和识别结果保持原样。</p>
   </div>
   <KnowledgeAI available={!!state?.available} connected={aiConnected}/>
  </>}
 </>;
}
