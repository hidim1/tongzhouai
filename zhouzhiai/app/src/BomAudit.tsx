import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import {checklistSections} from './bom-checklist-table.mjs';
import './bom-audit.css';
import {FlowDraft} from './FlowDraft';
import {prepareProjectDocuments} from './project-step-documents.mjs';
export function BomAudit({projectId,running,onAdopt,projectFiles,onProjectFilesChanged,onBusyChange}: {projectId:string,running:boolean,projectFiles:any,onProjectFilesChanged:()=>Promise<void>,onBusyChange?:(busy:boolean)=>void,onAdopt?:(auditId:string,viewId:string)=>Promise<void>}){
 const [,setHistory]=useState<any[]>([]),[selected,setSelected]=useState(''),[record,setRecord]=useState<any>(null),[error,setError]=useState(''),[sending,setSending]=useState(false);
 const [flowActive,setFlowActive]=useState(false),[adopting,setAdopting]=useState(false),[saving,setSaving]=useState(false);
 const recordRef=useRef<any>(null),saveTail=useRef<Promise<void>>(Promise.resolve());recordRef.current=record;
 const generation=useRef(0),mounted=useRef(true);useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{const n=++generation.current;setHistory([]);setSelected('');setRecord(null);setError('');void api<any[]>(`/preview/projects/${projectId}/bom-audits`).then(h=>{if(n===generation.current){setHistory(h);setSelected(h.at(-1)?.id||'');}}).catch(e=>{if(n===generation.current)setError(e.message);});return()=>{generation.current++};},[projectId]);
 useEffect(()=>{if(!selected)return;const n=generation.current;let stopped=false,timer:ReturnType<typeof setTimeout>;const poll=async()=>{try{const r=await api<any>(`/preview/projects/${projectId}/bom-audits/${selected}`);if(stopped||n!==generation.current)return;setRecord(r);setHistory(h=>h.map(x=>x.id===r.id?r:x));if(r.status==='running')timer=setTimeout(poll,2000);}catch(e){if(!stopped&&n===generation.current)setError((e as Error).message);}};void poll();return()=>{stopped=true;clearTimeout(timer);};},[projectId,selected]);
 const active=sending||adopting||saving||flowActive||record?.status==='running',result=record?.result;
 const actionBusyRef=useRef(onBusyChange);actionBusyRef.current=onBusyChange;useEffect(()=>{actionBusyRef.current?.(active);},[active]);useEffect(()=>()=>actionBusyRef.current?.(false),[]);
 const outdated=!!record?.sources&&!!projectFiles&&(projectFiles.uploaded&&record.sources.drawing.sha256!==projectFiles.drawing?.sha256||!!record.linkedProjectSources&&record.sources.scale.sha256!==projectFiles.scale?.sha256);
 const saveQuantity=(view:any,row:any,text:string)=>{
  const n=generation.current,id=selected;setSaving(true);setError('');
  const task=saveTail.current.catch(()=>{}).then(async()=>{if(n!==generation.current)throw Error('项目已切换，未保存数量');const quantity=text.trim()===''?null:Number(text);if(quantity!==null&&(!Number.isFinite(quantity)||quantity<0||quantity>1e9||Math.abs(quantity*10-Math.round(quantity*10))>1e-6))throw Error('数量须为非负数，最多一位小数');const current=recordRef.current;const next:any=await api(`/preview/projects/${projectId}/bom-audits/${id}/quantities`,{viewId:view.viewId,rowId:row.id,quantity,revision:current?.quantityVersions?.[view.viewId]?.revision||0},'PUT');if(n===generation.current){recordRef.current={...current,...next};setRecord(recordRef.current);}});
  saveTail.current=task;void task.catch(e=>{if(n===generation.current)setError(e.message);}).finally(()=>{if(n===generation.current)setSaving(false);});return task;
 };
 const adopt=async(view:any)=>{if(!onAdopt||!view?.rows.length||outdated)return;setAdopting(true);setError('');try{await saveTail.current;await onAdopt(selected,view.viewId);}catch(e){setError((e as Error).message);}finally{setAdopting(false);}};
 const start=async()=>{const n=generation.current;setSending(true);setError('');setRecord(null);try{const docs=await prepareProjectDocuments(api,projectId);if(n!==generation.current)return;await onProjectFilesChanged();const current:any=await api('/preview/projects/'+projectId+'/process-drawing');if(n!==generation.current)return;if(!current.drawing)throw Error('请先在步骤一上传工艺流程图，或点击“生成工艺流程图”');const r:any=await api('/preview/projects/'+projectId+'/bom-audits',{scaleDocumentId:docs.scale.id,...(current.uploaded?{drawingDocumentId:current.drawing.id}:{flowDraftId:current.drawing.flowDraftId})});if(n!==generation.current)return;const detail=r.id===selected?await api<any>('/preview/projects/'+projectId+'/bom-audits/'+r.id):r;if(n!==generation.current)return;saveTail.current=Promise.resolve();setRecord(detail);setHistory(h=>[...h.filter(x=>x.id!==r.id),detail]);setSelected(r.id);}catch(e){if(n===generation.current)setError((e as Error).message);}finally{if(mounted.current&&n===generation.current)setSending(false);}};
 const cancel=async()=>{setError('');try{const r=await api<any>(`/preview/projects/${projectId}/bom-audits/${selected}/cancel`,{});setRecord(r);}catch(e){setError((e as Error).message);}};
 return <div className="bom-audit" aria-label="部件数量核对结果">
  <FlowDraft onBusyChange={setFlowActive} projectId={projectId} running={running||active} projectFiles={projectFiles} onProjectFilesChanged={onProjectFilesChanged} actions={<><button className="zh-secondary" disabled={active||running||!projectFiles?.drawing} onClick={()=>void start()}>{sending?'正在准备核对…':'核对部件与数量'}</button>{record?.status==='running'&&<button className="zh-secondary" onClick={()=>void cancel()}>停止核对</button>}</>}/>
  {(error||record?.error)&&<p role="alert" className="zh-inline-error">{error||record.error}</p>}
  {record?.status==='running'&&<p role="status" className="mw-hint">正在核对部件与数量…{record.phase&&` ${record.phase}`}</p>}
  {outdated&&<p className="zh-warning">资料已更新，请重新核对清单。</p>}
  {result&&<p className="mw-hint">数量可编辑，离开输入框后自动保存；留空表示待确认。{saving?'正在保存…':''}</p>}
  {result?.views.map((item:any)=><div key={item.viewId} className="bom-count-view">
   {result.views.length>1&&<h3>{item.title}</h3>}
   {!!item.rows.length&&<div className="mw-table-scroll"><table className="bom-count-list"><thead><tr><th>名称</th><th>规格型号</th><th>材质</th><th>数量</th><th>单位</th><th>品牌</th></tr></thead><tbody>{checklistSections(item.rows).flatMap(group=>[<tr key={'group-'+group.name} className="bom-section-row"><th colSpan={6}>{group.name}</th></tr>,...group.rows.map((r:any)=><tr key={r.id}><td>{r.name}</td><td>{r.spec||'待选型'}</td><td>{r.material|| (r.materialReference||'待确认')}</td><td><QuantityInput row={r} value={Object.hasOwn(record.quantityVersions?.[item.viewId]?.quantities||{},r.id)?record.quantityVersions[item.viewId].quantities[r.id]:(r.status==='pending'?null:r.quantity)} disabled={active||running||outdated} onSave={text=>saveQuantity(item,r,text)}/></td><td>{r.unit}</td><td>{r.brand||'待选定'}</td></tr>)])}</tbody></table></div>}
   {onAdopt&&!!item.rows.length&&<div className="zh-result-actions"><button className="zh-secondary" disabled={active||running||outdated} onClick={()=>void adopt(item)}>{adopting?'正在使用清单…':'使用此清单'}</button></div>}
  </div>)}
 </div>;
}

function QuantityInput({row,value,disabled,onSave}:{row:any,value:number|null,disabled:boolean,onSave:(text:string)=>Promise<void>}){
 const [text,setText]=useState(value==null?'':String(value));useEffect(()=>setText(value==null?'':String(value)),[value]);
 return <input aria-label={row.section+' · '+row.name+'数量'} className="bom-final-quantity" type="number" min="0" max="1000000000" step="0.1" placeholder="待确认" value={text} disabled={disabled} onChange={e=>setText(e.target.value)} onBlur={()=>{if(text!==String(value??''))void onSave(text).catch(()=>{});}}/>;
}
