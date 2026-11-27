import {useEffect,useRef,useState} from 'react';
import './assistant-material-library.css';

type Version={id:string,number:number,name:string,originalName:string,source:string,note:string,createdAt:string};
type Material={id:string,title:string,versions:Version[]};
type SearchResult={items:Material[],nextOffset:number|null};
type LibraryFile={id:string,name:string};

export function AssistantMaterialLibrary({files,request,onAttach,onSave,onClose}:{
 files:LibraryFile[];
 request:(url:string,body?:unknown,method?:string,signal?:AbortSignal)=>Promise<SearchResult>;
 onAttach:(assetId:string,versionId:string)=>Promise<void>;
 onSave:(fileId:string,assetId:string,title:string,source:string,note:string)=>Promise<void>;
 onClose:()=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null),searchController=useRef<AbortController|null>(null);
 const [query,setQuery]=useState(''),[currentQuery,setCurrentQuery]=useState(''),[items,setItems]=useState<Material[]>([]);
 const [nextOffset,setNextOffset]=useState<number|null>(null),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[fileId,setFileId]=useState('');
 const [assetId,setAssetId]=useState(''),[title,setTitle]=useState(''),[source,setSource]=useState(''),[note,setNote]=useState('');
 const supported=files.filter(file=>/\.(png|jpe?g|pdf|docx|xlsx|pptx|md|txt|csv)$/i.test(file.name));

 async function search(q:string,offset=0){
  searchController.current?.abort();
  const controller=new AbortController();searchController.current=controller;
  setBusy(true);setError('');
  try{
   const result=await request('/preview/materials?q='+encodeURIComponent(q)+'&offset='+offset,undefined,undefined,controller.signal);
   setItems(previous=>offset?[...previous,...result.items]:result.items);
   setCurrentQuery(q);setNextOffset(result.nextOffset);
   if(!offset)setAssetId('');
  }catch(error){if(!controller.signal.aborted)setError(error instanceof Error?error.message:'素材检索失败');}
  finally{if(!controller.signal.aborted)setBusy(false);}
 }
 useEffect(()=>{
  const node=dialog.current;
  node?.showModal();
  void search('');
  return ()=>{searchController.current?.abort();node?.close();};
 },[]);
 async function attach(asset:string,version:Version){
  setBusy(true);setError('');setNotice('');
  try{await onAttach(asset,version.id);onClose();}
  catch(error){setError(error instanceof Error?error.message:'添加素材失败');setBusy(false);}
 }
 async function save(){
  setBusy(true);setError('');setNotice('');
  try{
   await onSave(fileId,assetId,title,source,note);
   setFileId('');setTitle('');setSource('');setNote('');setNotice('已保存到我的素材库');
   setQuery('');await search('');
  }catch(error){setError(error instanceof Error?error.message:'保存素材失败');setBusy(false);}
 }
 return <dialog ref={dialog} className="zh-modal zh-material-library" aria-labelledby="zh-material-title" onCancel={e=>{e.preventDefault();onClose();}}>
  <header><h2 id="zh-material-title">我的素材库</h2><button type="button" className="zh-secondary" onClick={onClose}>关闭</button></header>
  <form className="zh-material-search" onSubmit={e=>{e.preventDefault();void search(query);}}>
   <input aria-label="搜索素材" autoFocus value={query} onChange={e=>setQuery(e.target.value)} maxLength={100} placeholder="搜索名称、来源、备注或版本"/>
   <button className="zh-secondary" disabled={busy}>搜索</button>
  </form>
  {error&&<p role="alert" className="zh-inline-error">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {!busy&&!items.length&&<p className="zh-muted">{currentQuery?'没有找到匹配的素材':'素材库为空'}</p>}
  <div className="zh-material-results">
   {items.map(asset=><details key={asset.id}><summary>{asset.title} <small>{asset.versions.length} 个版本</small></summary>
    {asset.versions.map(version=><div className="zh-material-version" key={version.id}>
     <div><strong>V{version.number} · {version.originalName}</strong><small>{version.source} · {new Date(version.createdAt).toLocaleDateString('zh-CN')}</small>{version.note&&<small>{version.note}</small>}</div>
     <div className="zh-material-actions"><a className="zh-link" href={'/api/preview/materials/'+asset.id+'/versions/'+version.id} download={version.name}>下载原件</a><button type="button" className="zh-secondary" aria-label={'添加 '+asset.title+' V'+version.number} title={version.name} disabled={busy} onClick={()=>void attach(asset.id,version)}>加入对话</button></div>
    </div>)}
   </details>)}
   {nextOffset!==null&&<button type="button" className="zh-secondary" disabled={busy} onClick={()=>void search(currentQuery,nextOffset)}>加载更多</button>}
  </div>
  {!!supported.length&&<form className="zh-material-save" onSubmit={e=>{e.preventDefault();void save();}}>
   <h3>保存会话资料</h3>
   <label>资料<select value={fileId} required onChange={e=>setFileId(e.target.value)}><option value="">请选择</option>{supported.map(file=><option key={file.id} value={file.id}>{file.name}</option>)}</select></label>
   <label>保存到<select value={assetId} onChange={e=>setAssetId(e.target.value)}><option value="">新素材</option>{items.map(asset=><option key={asset.id} value={asset.id}>{asset.title}（新增版本）</option>)}</select></label>
   {!assetId&&<label>素材名称<input value={title} maxLength={80} onChange={e=>setTitle(e.target.value)} placeholder="默认使用原文件名"/></label>}
   <label>来源<input value={source} maxLength={180} onChange={e=>setSource(e.target.value)}/></label>
   <label>版本备注<input value={note} maxLength={180} onChange={e=>setNote(e.target.value)}/></label>
   <button className="zh-primary" disabled={busy||!fileId}>保存</button>
  </form>}
 </dialog>;
}
