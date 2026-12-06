import React,{useState,useEffect} from 'react';
import {KnowledgeSourcePage} from './KnowledgeSourcePage';
type Edge={subject:string;predicate:string;object:string};
type Passage={id:number;versionId:string;ordinal:number;offset:number;title:string;revision:number;location:string;ocr:boolean;quote:string;concepts:string[];relations:Edge[]};
type Material={title:string;category:string;versionId:string;revision:number;status:string;ocrPending:number;ocrFailed:number;passages:number};
const headers={'X-Tongzhou-Client':'workspace'};
async function request(path:string,init?:RequestInit){
 const res=await fetch('/api/knowledge/'+path,init);
 if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||'请求未完成，请重试');
 return res.json();
}
function jsonPost(value:unknown){return {method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(value)};}
const failure=(e:unknown)=>e instanceof Error?e.message:'请求未完成';
function Evidence({row,admin,onRefresh,onConcept}:{row:Passage;admin:boolean;onConcept:(name:string)=>void;onRefresh:()=>Promise<void>}){
 const [from,setFrom]=useState(row.concepts[0]),[to,setTo]=useState(row.concepts[1]),[verb,setVerb]=useState('选型依据'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function save(edge:Edge,remove=false){setBusy(true);setError('');try{await request('admin/graph',jsonPost({id:row.id,...edge,remove}));await onRefresh();}catch(e){setError(failure(e));}finally{setBusy(false);}}
 return <article className="kl-finding"><strong>{row.title}</strong> · 版本 {row.revision} · {row.location}{row.ocr?' · 识别文字待复核':''}
 <div className="kl-concepts" aria-label="原文提及的概念">{row.concepts.map(name=><button key={name} onClick={()=>onConcept(name)}>{name}</button>)}</div><blockquote>{row.quote}</blockquote><KnowledgeSourcePage versionId={row.versionId} ordinal={row.ordinal} offset={row.offset}/>
 {row.relations.map(edge=><p key={JSON.stringify(edge)}>{edge.subject} → {edge.predicate} → {edge.object} {admin&&<button disabled={busy} onClick={()=>void save(edge,true)}>撤销关系</button>}</p>)}
 {admin&&row.concepts.length>1&&<details><summary>核对原文并登记关系</summary><div className="kl-ai-actions">
 <select aria-label="起点" value={from} onChange={e=>setFrom(e.target.value)}>{row.concepts.map(x=><option key={x}>{x}</option>)}</select>
 <select aria-label="关系" value={verb} onChange={e=>setVerb(e.target.value)}>{['选型依据','影响','连接','包含','测量'].map(x=><option key={x}>{x}</option>)}</select>
 <select aria-label="终点" value={to} onChange={e=>setTo(e.target.value)}>{row.concepts.map(x=><option key={x}>{x}</option>)}</select>
 <button disabled={busy||from===to} onClick={()=>void save({subject:from,predicate:verb,object:to})}>确认关系</button></div></details>}
 {error&&<p role="alert">{error}</p>}</article>;
}
export function KnowledgeGraph({admin=false}:{admin?:boolean}){
 const [query,setQuery]=useState(''),[rows,setRows]=useState<Passage[]>([]),[searched,setSearched]=useState(false),[active,setActive]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function search(q:string){setBusy(true);setError('');try{const data=await request('graph?q='+encodeURIComponent(q));setRows(data.passages);setActive(q);setSearched(true);}catch(e){setError(failure(e));}finally{setBusy(false);}}
 return <div className="kl-preparation kl-ai"><h2>{admin?'关系核对':'卷式膜知识图谱'}</h2>
 <form className="kl-ai-actions" onSubmit={e=>{e.preventDefault();void search(query.trim());}}><input value={query} maxLength={240} aria-label="查找部件或参数" placeholder="例如：膜芯、压力变送器、扬程" onChange={e=>setQuery(e.target.value)}/><button disabled={busy||!query.trim()}>查找依据</button></form>
 {error&&<p role="alert">{error}</p>}{searched&&!rows.length&&<p>暂未找到相关原文。</p>}
 {rows.map(row=><Evidence key={row.id} row={row} admin={admin} onConcept={q=>{setQuery(q);void search(q);}} onRefresh={()=>search(active)}/>)}</div>;
}
export function KnowledgeMaterials(){
 const [docs,setDocs]=useState<Material[]>([]),[categories,setCategories]=useState<string[]>([]),[category,setCategory]=useState('工艺研发准则'),[selected,setSelected]=useState(''),[file,setFile]=useState<File|null>(null),[message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const pendingOCR=docs.some(d=>d.ocrPending>0);
 const input=React.useRef<HTMLInputElement>(null);
 async function refresh(){const d=await request('admin/materials');setDocs(d.documents);setCategories(d.categories);}
 useEffect(()=>{void refresh().catch(e=>setError(failure(e)));},[]);
 useEffect(()=>{if(!pendingOCR)return;const timer=setInterval(()=>void refresh().catch(e=>setError(failure(e))),5000);return()=>clearInterval(timer);},[pendingOCR]);
 async function perform(upload:boolean){setBusy(true);setError('');setMessage('');try{
 if(upload&&file){const form=new FormData();form.append('category',category);form.append('name',file.name);form.append('file',file);
 const out=await request('admin/materials',{method:'POST',headers,body:form});setMessage((out.unchanged?'已存在相同版本':'已入库')+' · 版本 '+out.revision+(out.status==='needs_ocr'?' · 等待文字识别':out.status==='partial'?' · 部分页面待识别':''));setFile(null);if(input.current)input.current.value='';}
 else{await request('admin/materials/index',jsonPost({versionId:selected}));setMessage('已核对当前版本的图谱索引');}
 await refresh();}catch(e){setError(failure(e));}finally{setBusy(false);}}
 return <div className="kl-preparation kl-ai"><h2>添加资料</h2><p>添加至组织共享知识库。同类别、同名文件按版本保存。</p>
 <div className="kl-ai-actions"><select aria-label="资料类别" value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(x=><option key={x}>{x}</option>)}</select>
 <input aria-label="资料文件" ref={input} type="file" accept=".pdf,.docx,.xlsx,.pptx" onChange={e=>setFile(e.target.files?.[0]||null)}/>
 <button disabled={busy||!file} onClick={()=>void perform(true)}>添加到知识库</button></div>
 {!!docs.length&&<details><summary>已入库资料（{docs.length}）</summary><div className="kl-ai-actions"><select aria-label="入库资料" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">选择资料</option>{docs.map(d=><option key={d.versionId} value={d.versionId}>{d.title} · 版本 {d.revision} · {d.passages} 段关联原文{d.ocrPending?' · 识别中':''}{d.ocrFailed?' · 识别失败，可重试':''}</option>)}</select><button disabled={busy||!selected} onClick={()=>void perform(false)}>更新图谱索引</button></div></details>}
 {busy&&<p role="status">正在处理资料…</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}</div>;
}
