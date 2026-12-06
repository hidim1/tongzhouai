import {useEffect,useRef,useState} from 'react';
import {createCellCommit} from './bom-edit.mjs';
import {api} from './api';
import {checklistSections} from './bom-checklist-table.mjs';
import './bom-audit.css';
import {FlowDraft} from './FlowDraft';
import {projectEvidenceOutdated,prepareProjectDocuments} from './project-step-documents.mjs';
export function BomAudit({workflowAuditId,projectId,running,onAdopt,projectFiles,onProjectFilesChanged,onBusyChange,documentNodeId,sourceEditing=false,sourceRevision}: {workflowAuditId?:string|null,sourceEditing?:boolean,sourceRevision?:number|null,documentNodeId?:string|null,projectId:string,running:boolean,projectFiles:any,onProjectFilesChanged:()=>Promise<void>,onBusyChange?:(busy:boolean)=>void,onAdopt?:(auditId:string,viewId:string,quantityRevision:number)=>Promise<void>}){
 const [,setHistory]=useState<any[]>([]),[selected,setSelected]=useState(''),[record,setRecord]=useState<any>(null),[error,setError]=useState(''),[sending,setSending]=useState(false);
 const [flowActive,setFlowActive]=useState(false),[adopting,setAdopting]=useState(false),[saving,setSaving]=useState(false);
 const failedSaves=useRef(new Set<string>()),pendingSaves=useRef(0);
 const recordRef=useRef<any>(null),saveTail=useRef<Promise<void>>(Promise.resolve());recordRef.current=record;
 const generation=useRef(0),mounted=useRef(true);useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{const n=++generation.current;saveTail.current=Promise.resolve();failedSaves.current.clear();pendingSaves.current=0;setSaving(false);setHistory([]);setSelected('');setRecord(null);setError('');void api<any[]>(`/preview/projects/${projectId}/bom-audits`).then(h=>{if(n===generation.current){setHistory(h);setSelected(h.at(-1)?.id||'');}}).catch(e=>{if(n===generation.current)setError(e.message);});return()=>{generation.current++};},[projectId]);
 useEffect(()=>{if(workflowAuditId)setSelected(workflowAuditId);},[workflowAuditId]);
 useEffect(()=>{if(!selected)return;const n=generation.current;let stopped=false,timer:ReturnType<typeof setTimeout>;const poll=async()=>{try{const r=await api<any>(`/preview/projects/${projectId}/bom-audits/${selected}`);if(stopped||n!==generation.current)return;setRecord(r);setHistory(h=>h.map(x=>x.id===r.id?r:x));if(r.status==='running')timer=setTimeout(poll,2000);}catch(e){if(!stopped&&n===generation.current)setError((e as Error).message);}};void poll();return()=>{stopped=true;clearTimeout(timer);};},[projectId,selected]);
 const actionActive=sending||adopting||flowActive||record?.status==='running',active=actionActive||saving,result=record?.result;
 const actionBusyRef=useRef(onBusyChange);actionBusyRef.current=onBusyChange;useEffect(()=>{actionBusyRef.current?.(active);},[active]);useEffect(()=>()=>actionBusyRef.current?.(false),[]);
 const auditedNodeId=result?.views?.find((view:any)=>view.projectEquipment?.nodeId)?.projectEquipment.nodeId;
 const outdated=projectEvidenceOutdated({sources:record?.sources,nodeId:auditedNodeId,currentNodeId:documentNodeId,linked:!!record?.linkedProjectSources,projectFiles,editing:sourceEditing,sourceRevision});
 const saveRow=(view:any,row:any,endpoint:string,key:string,body:()=>any)=>{
  const n=generation.current,id=selected,failureKey=view.viewId+':'+row.id+':'+key;pendingSaves.current++;setSaving(true);if(!failedSaves.current.size)setError('');
  const task=saveTail.current.catch(()=>{}).then(async()=>{if(n!==generation.current)throw Error('项目已切换，未保存清单内容');const current=recordRef.current;const next:any=await api(`/preview/projects/${projectId}/bom-audits/${id}/${endpoint}`,{viewId:view.viewId,rowId:row.id,...body(),revision:current?.quantityVersions?.[view.viewId]?.revision||0},'PUT');if(n===generation.current){recordRef.current={...current,...next};setRecord(recordRef.current);failedSaves.current.delete(failureKey);if(!failedSaves.current.size)setError('');}});
  saveTail.current=task;void task.catch(e=>{if(n===generation.current){failedSaves.current.add(failureKey);setError(e.message);}}).finally(()=>{if(n===generation.current){pendingSaves.current--;setSaving(pendingSaves.current>0);}});return task;
 };
 const saveQuantity=(view:any,row:any,text:string)=>saveRow(view,row,'quantities','quantity',()=>{const quantity=text.trim()===''?null:Number(text);if(quantity!==null&&(!Number.isFinite(quantity)||quantity<0||quantity>1e9||Math.abs(quantity*10-Math.round(quantity*10))>1e-6))throw Error('数量须为非负数，最多一位小数');return{quantity};});
 const saveDetail=(view:any,row:any,field:'spec'|'material',text:string)=>saveRow(view,row,'details',field,()=>({changes:{[field]:text}}));
 const detailValue=(view:any,row:any,key:'spec'|'material')=>{const changed=record.quantityVersions?.[view.viewId]?.details?.[row.id];return changed&&Object.hasOwn(changed,key)?changed[key]:row[key]||'';};

 const adopt=async(view:any)=>{if(!onAdopt||!view?.rows.length||outdated||sourceEditing)return;setAdopting(true);setError('');try{await saveTail.current;if(failedSaves.current.size)throw Error('有清单内容尚未保存，请处理提示后再使用此清单');await onAdopt(selected,view.viewId,recordRef.current?.quantityVersions?.[view.viewId]?.revision||0);const refreshed:any=await api(`/preview/projects/${projectId}/bom-audits/${selected}`);if(mounted.current)setRecord(refreshed);await onProjectFilesChanged();}catch(e){setError((e as Error).message);}finally{setAdopting(false);}};
 const start=async()=>{const n=generation.current;setSending(true);setError('');setRecord(null);try{const docs=await prepareProjectDocuments(api,projectId,{nodeId:documentNodeId});if(n!==generation.current)return;await onProjectFilesChanged();const current:any=await api('/preview/projects/'+projectId+'/process-drawing');if(n!==generation.current)return;if(!current.drawing)throw Error('请先在步骤一上传工艺流程图，或点击“生成工艺流程图”');const r:any=await api('/preview/projects/'+projectId+'/bom-audits',{scaleDocumentId:docs.scale.id,...(current.uploaded?{drawingDocumentId:current.drawing.id}:{flowDraftId:current.drawing.flowDraftId})});if(n!==generation.current)return;const detail=r.id===selected?await api<any>('/preview/projects/'+projectId+'/bom-audits/'+r.id):r;if(n!==generation.current)return;saveTail.current=Promise.resolve();setRecord(detail);setHistory(h=>[...h.filter(x=>x.id!==r.id),detail]);setSelected(r.id);}catch(e){if(n===generation.current)setError((e as Error).message);}finally{if(mounted.current&&n===generation.current)setSending(false);}};
 const cancel=async()=>{setError('');try{const r=await api<any>(`/preview/projects/${projectId}/bom-audits/${selected}/cancel`,{});setRecord(r);}catch(e){setError((e as Error).message);}};
 return <div className="bom-audit" aria-label="部件数量核对结果">
  <FlowDraft sourceEditing={sourceEditing} sourceRevision={sourceRevision} documentNodeId={documentNodeId} onBusyChange={setFlowActive} projectId={projectId} running={running||active} projectFiles={projectFiles} onProjectFilesChanged={onProjectFilesChanged} actions={<><button className="zh-secondary" disabled={active||running||sourceEditing||!documentNodeId||!projectFiles?.drawing} onClick={()=>void start()}>{sending?'正在准备核对…':'核对部件与数量'}</button>{record?.status==='running'&&<button className="zh-secondary" onClick={()=>void cancel()}>停止核对</button>}</>}/>
  {(error||record?.error)&&<p role="alert" className="zh-inline-error">{error||record.error}</p>}
  {record?.status==='running'&&<p role="status" className="mw-hint">正在核对部件与数量…{record.phase&&` ${record.phase}`}</p>}
  {outdated&&(!documentNodeId||sourceRevision==null||!projectFiles
   ?<p className="mw-hint" role="status">清单来源尚未就绪，请等待资料加载完成并确认工艺节点。</p>
   :<p className="zh-warning">当前工艺节点或资料已变化，请重新核对清单。</p>)}
  {result&&<p className="mw-hint">规格型号、材质和数量可编辑，离开输入框后自动保存；留空表示待确认。{saving?'正在保存…':''}</p>}
  {result?.views.map((item:any)=><div key={JSON.stringify([selected,item.viewId])} className="bom-count-view">
   {result.views.length>1&&<h3>{item.title}{item.externalDrawing&&result.views.filter((v:any)=>v.title===item.title).length>1?' · 图框 '+item.frameRef:''}</h3>}
   {item.externalDrawing&&item.rows.some((r:any)=>r.status==='difference')&&<p className="mw-hint">标色数量与原设计有差异，悬停可查看原值。采用前请核实。</p>}
   {!!item.rows.length&&<div className="mw-table-scroll"><table className="bom-count-list"><thead><tr><th>名称</th><th>规格型号</th><th>材质</th><th>数量</th><th>单位</th><th>品牌</th></tr></thead><tbody>{checklistSections(item.rows).flatMap(group=>[<tr key={'group-'+group.name} className="bom-section-row"><th colSpan={6}>{group.name}</th></tr>,...group.rows.map((r:any)=><tr key={r.id}><td>{r.name}</td><td><DetailInput row={r} field="spec" value={detailValue(item,r,'spec')} disabled={actionActive||running||outdated} onSave={text=>saveDetail(item,r,'spec',text)}/></td><td><DetailInput row={r} field="material" value={detailValue(item,r,'material')} disabled={actionActive||running||outdated} onSave={text=>saveDetail(item,r,'material',text)}/></td><td><QuantityInput row={r} value={Object.hasOwn(record.quantityVersions?.[item.viewId]?.quantities||{},r.id)?record.quantityVersions[item.viewId].quantities[r.id]:(r.status==='pending'?null:r.quantity)} disabled={actionActive||running||outdated} onSave={text=>saveQuantity(item,r,text)}/></td><td>{r.unit}</td><td>{r.brand||'待选定'}</td></tr>)])}</tbody></table></div>}
   {record.quantityVersions?.[item.viewId]?.costWriteback?.revision===record.quantityVersions?.[item.viewId]?.revision&&record.quantityVersions?.[item.viewId]?.costWriteback&&<p className="mw-hint" role="status">已使用此清单并回填规模计算书成本核算表。</p>}{onAdopt&&!!item.rows.length&&<div className="zh-result-actions"><button className="zh-secondary" disabled={actionActive||running||outdated} onClick={()=>void adopt(item)}>{adopting?'正在回填成本核算表…':'使用此清单'}</button></div>}
  </div>)}
 </div>;
}

function useCellEdit(value:string,onSave:(text:string)=>Promise<void>){
 const [draft,setDraft]=useState<{text:string}|null>(null);
 const [commit]=useState(createCellCommit);
 const setText=(text:string)=>setDraft({text});
 const save=()=>void commit(draft,value,onSave,completed=>setDraft(current=>current===completed?null:current));
 return {text:draft?.text??value,setText,save};
}

function QuantityInput({row,value,disabled,onSave}:{row:any,value:number|null,disabled:boolean,onSave:(text:string)=>Promise<void>}){
 const {text,setText,save}=useCellEdit(String(value??''),onSave);
 return <input aria-label={row.section+' · '+row.name+'数量'} className="bom-final-quantity" title={row.externalDrawing&&row.status==='difference'?'原设计 '+row.referenceQuantity+'，图纸核算 '+row.quantity+'。请核实采用数量。':row.issues?.[0]||row.reason} aria-description={row.externalDrawing&&row.status==='difference'?'原设计 '+row.referenceQuantity+'，图纸核算 '+row.quantity:row.issues?.[0]||row.reason} style={row.externalDrawing&&row.status==='difference'?{borderColor:'#ac6400',background:'#fff8eb'}:undefined} type="number" min="0" max="1000000000" step="0.1" placeholder="待确认" value={text} disabled={disabled} onChange={e=>setText(e.target.value)} onBlur={save}/>;
}

function DetailInput({row,field,value,disabled,onSave}:{row:any,field:'spec'|'material',value:string,disabled:boolean,onSave:(text:string)=>Promise<void>}){
 const {text,setText,save}=useCellEdit(value,onSave),element=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{if(element.current){element.current.style.height='auto';element.current.style.height=Math.min(120,Math.max(30,element.current.scrollHeight))+'px';}},[text]);
 const label=row.section+' · '+row.name+(field==='spec'?'规格型号':'材质');
 return field==='spec'?<textarea ref={element} aria-label={label} className="bom-final-text bom-final-spec" rows={1} maxLength={2000} value={text} disabled={disabled} onChange={e=>setText(e.target.value)} onBlur={save}/>:<input aria-label={label} className="bom-final-text" type="text" maxLength={200} placeholder="待确认" value={text} disabled={disabled} onChange={e=>setText(e.target.value)} onBlur={save}/>;
}
