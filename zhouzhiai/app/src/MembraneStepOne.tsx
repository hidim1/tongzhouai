import {StepOneDocuments} from './StepOneDocuments';
import {useEffect,useRef,useState} from 'react';
import form from './membrane-step-one-form.html?raw';
import {mountStepOne} from './membrane-step-one-controller.mjs';
import {normalizeStepOne,engineeringKey} from '../shared/membrane-step-one.mjs';
import './membrane-step-one.css';

export function MembraneStepOne({onScope,multi,aggregate,setSingle,project,running,busy,perform,onEditingChange,projectFiles,onProjectFilesChanged,onBusyChange,onDocumentNodeChange,onRevisionChange,onSourceReadyChange,onRunState,brief}:any){
 const [fileBusy,setFileBusy]=useState(false);const sourceBusyRef=useRef(onBusyChange);sourceBusyRef.current=onBusyChange;useEffect(()=>{sourceBusyRef.current?.(fileBusy);},[fileBusy]);useEffect(()=>()=>sourceBusyRef.current?.(false),[]);
 const root=useRef<HTMLDivElement>(null),latest=useRef({running,busy,perform,onEditingChange,onRevisionChange,onProjectFilesChanged,onSourceReadyChange});latest.current={running,busy,perform,onEditingChange,onRevisionChange,onProjectFilesChanged,onSourceReadyChange};
 const [reload,setReload]=useState(0),[error,setError]=useState(''),[formReady,setFormReady]=useState(false),[documentNodes,setDocumentNodes]=useState<any[]>([]);
 // Invalidate a prepared workbook immediately, including the debounce before autosave.
 const [designEdit,setDesignEdit]=useState(0);
 const documentBridge=useRef<any>(null);
 const currentDraft=useRef<any>(null),retry=useRef<()=>void>(()=>{});
 useEffect(()=>{
  const el=root.current!;el.dataset.membraneProjectId=project.id;let alive=true,controller:ReturnType<typeof mountStepOne>|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  let displayedKey='',savedKey='',revision=0,confirmedKey:string|null=null,blocked=false,confirming=false,dirty=false,pending=0,latestDraft:any=null,chain=Promise.resolve();
  setError('');setFormReady(false);setDocumentNodes([]);documentBridge.current=null;latest.current.onEditingChange(true);latest.current.onSourceReadyChange?.([]);el.textContent='正在读取项目参数…';
  const hint=(text:string)=>{if(alive){const h=el.querySelector('.m-save-hint');if(h)h.textContent=text;}};
  const updateDocumentNodes=(draft:any)=>{onScope({id:project.id,bridge:documentBridge,change:engineeringKey(normalizeStepOne(draft)),pressureOption:["卷式纳滤","卷式反渗透"].includes(draft.processRoutes?.nodes?.[0]?.type)&&Number(draft.processRoutes?.nodes?.[0]?.values?.F14)>0,wide:["陶瓷超滤","管式膜","中空超滤","DTRO"].includes(draft.processRoutes?.nodes?.[0]?.type)||(["卷式纳滤","卷式反渗透"].includes(draft.processRoutes?.nodes?.[0]?.type)&&Number(draft.processRoutes?.nodes?.[0]?.values?.F14)>40)||Number(draft.values?.F5)>1||Number(draft.processRoutes?.nodes?.[0]?.values?.deviceCount)>1||!!draft.processRoutes?.network||/研发标准号 |提资进料罐 |输料泵后补水/.test((draft.processRoutes?.nodes?.[0]?.values?.processRequirement||"")+" "+(draft.values?.B31||""))});const next=(draft.processRoutes?.nodes||[]).slice(0,Number(draft.values?.F5)||0).map(({id,type}:any)=>({id,type}));setDocumentNodes(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);};
  const changed=(draft:any)=>{
   const key=engineeringKey(normalizeStepOne(draft));
   if(key!==displayedKey){displayedKey=key;setDesignEdit(v=>v+1);}
   updateDocumentNodes(draft);latestDraft=draft;currentDraft.current=draft;dirty=true;latest.current.onSourceReadyChange?.([]);latest.current.onEditingChange(key!==confirmedKey);
  };
  const send=async(method:string,draft:any)=>{
   if(blocked)throw Error('请先处理项目更新冲突');
   const r=await fetch(`/api/preview/projects/${encodeURIComponent(project.id)}/step-one${method==='POST'?'/confirm':''}`,{method,headers:{'Content-Type':'application/json','X-Tongzhou-Client':'workspace'},body:JSON.stringify({expectedRevision:revision,draft})});
   const body=await r.json();if(!r.ok){if(r.status===409)blocked=true;throw Error(body.error||'项目参数保存失败');}revision=body.revision;savedKey=engineeringKey(normalizeStepOne(body.draft));latest.current.onSourceReadyChange?.(body.sourceBackfillNodeIds||[]);latest.current.onRevisionChange?.(revision);void latest.current.onProjectFilesChanged().catch(()=>{});return body;
  };
  const save=()=>{
   if(blocked||!latestDraft)return chain;
   const draft=structuredClone(latestDraft);dirty=false;hint('正在保存至本项目…');
   pending++;const task=chain.then(()=>send('PUT',draft)).finally(()=>{pending--;});chain=task.then(()=>{hint('已保存至本项目');if(alive)setError('');},e=>{dirty=true;hint('尚未保存，请保留本页内容');if(alive){setError(e.message);latest.current.onEditingChange(true);}});return task;
  };
  retry.current=()=>{if(!blocked)void save().catch(()=>{});};
  const beforeUnload=(e:BeforeUnloadEvent)=>{if(dirty||pending||blocked||confirming){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',beforeUnload);
  void fetch(`/api/preview/projects/${encodeURIComponent(project.id)}/step-one`).then(async r=>{const body=await r.json();if(!r.ok)throw Error(body.error||'项目参数读取失败');return body;}).then(data=>{
   if(!alive)return;revision=data.revision;savedKey=engineeringKey(normalizeStepOne(data.draft));latest.current.onRevisionChange?.(revision);confirmedKey=data.confirmed?engineeringKey(normalizeStepOne(data.draft)):null;
   el.innerHTML='<fieldset class="m-native-fieldset">'+form+'</fieldset>';
   controller=mountStepOne(el,{initial:data.draft,onDraft(draft){if(confirming||!alive)return;changed(draft);hint('修改待保存…');if(timer)clearTimeout(timer);timer=setTimeout(()=>void save().catch(()=>{}),450);},async onConfirm(draft){
    if(blocked)throw Error('请先处理项目更新冲突');if(confirming||latest.current.running||latest.current.busy)throw Error('任务执行中，请稍后确认步骤一');
    if(timer)clearTimeout(timer);confirming=true;changed(draft);el.querySelector('fieldset')!.disabled=true;
    try{await chain;if(blocked)throw Error('本项目已在其他页面更新，请重新读取');const result=await send('POST',draft);dirty=false;confirmedKey=engineeringKey(normalizeStepOne(result.draft));hint('已保存并确认本步');setError('');latest.current.onEditingChange(false);await latest.current.perform(async()=>{});}
    catch(e:any){dirty=true;setError(e.message);latest.current.onEditingChange(true);throw e;}
    finally{confirming=false;if(alive)el.querySelector('fieldset')!.disabled=latest.current.running||latest.current.busy;}
   }});
   documentBridge.current={canReload:(r:number)=>!dirty&&!pending&&!blocked&&r>revision,snapshot:()=>controller!.snapshot(),async flush(includeDisplayed=false){if(timer)clearTimeout(timer);await chain;if(includeDisplayed){const displayed=controller!.snapshot();if(engineeringKey(normalizeStepOne(displayed))!==savedKey)changed(displayed);}if(blocked)throw Error('请先处理项目更新冲突');if(dirty)await save();return revision;}};setFormReady(true);
   latestDraft=controller.snapshot();displayedKey=engineeringKey(normalizeStepOne(latestDraft));updateDocumentNodes(latestDraft);currentDraft.current=latestDraft;latest.current.onSourceReadyChange?.(data.sourceBackfillNodeIds||[]);latest.current.onEditingChange(!data.confirmed);
   el.querySelector('fieldset')!.disabled=latest.current.running||latest.current.busy;hint(data.confirmed?'已确认 · 修改后须重新确认':'项目草稿自动保存；确认后用于下一步');
  }).catch(e=>{if(alive){setError(e.message);el.textContent='项目参数未能读取，请重新读取后填写。';}});
  return()=>{alive=false;if(timer)clearTimeout(timer);if(dirty&&!blocked&&latestDraft)void save().catch(()=>{});controller?.destroy();window.removeEventListener('beforeunload',beforeUnload);};
 },[project.id,reload]);
 useEffect(()=>{const f=root.current?.querySelector('fieldset');if(f)f.disabled=running||busy||fileBusy;},[running,busy,fileBusy]);
 const downloadDraft=()=>{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify({projectId:project.id,draft:currentDraft.current},null,2)],{type:'application/json'}));a.href=url;a.download='步骤一-未保存草稿.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <section className="mw-section"><div className="mw-section-title"><span className="mw-number">1</span><div><h2>规模与配置</h2><p>填写本项目工艺路线与独立参数，确认后进入部件与数量核对。</p></div></div>{error&&<div className="zh-inline-error" role="alert">{error} <button className="zh-link" onClick={downloadDraft}>导出当前草稿</button> <button className="zh-link" onClick={()=>retry.current()}>重试保存</button> <button className="zh-link" onClick={()=>{if(window.confirm('重新读取将替换本页未保存内容。请先导出需要保留的草稿。'))setReload(x=>x+1);}}>重新读取</button></div>}<StepOneDocuments multi={multi} aggregate={aggregate} setSingle={setSingle} designEdit={designEdit} brief={brief} onRunState={(r:any)=>{onRunState?.(r);if(r?.savedRevision&&documentBridge.current?.canReload(r.savedRevision))setReload(x=>x+1);}} documentNodes={documentNodes} onNodeChange={onDocumentNodeChange} projectFiles={projectFiles} onProjectFilesChanged={onProjectFilesChanged} key={project.id} projectId={project.id} bridge={documentBridge} onBusyChange={setFileBusy} disabled={!formReady||busy||running} allowBidDownload={formReady&&!busy} onApplied={()=>setReload(x=>x+1)}/><div id="membrane-step-one" ref={root}/></section>;
}
