import {MembraneNetwork} from './MembraneNetwork';
import {TenderReview} from './TenderReview';
import {prepareSchemeDownload,startSchemeDownload,type PreparedSchemeDownload} from './scheme-download.mjs';
import {useEffect,useState,useRef} from 'react';
import {Sparkles,Paperclip,Plus,FileText,Download,Image,ChevronRight} from 'lucide-react';
import {api} from './api';
import {canCompileTechnicalDraft} from '../shared/membrane-technical-eligibility.mjs';
import {MembraneStepOne} from './MembraneStepOne';
import {ProjectHistory} from './ProjectHistory';
import {BomAudit} from './BomAudit';
import {MembraneAgentStatus} from './MembraneAgentStatus';
import './membrane-workflow.css';
export function MembraneWorkspace({project,boot,state,busy,perform,onUpload,onCreate}:any){
 const direction=project.directions?.find((d:any)=>d.id===project.activeDirectionId);
 const [editingDirection,setEditingDirection]=useState(!direction);
 const [autoRun,setAutoRun]=useState<any>(null);
 const [brief,setBrief]=useState(''),[versionId,setVersionId]=useState('');
 const [downloadFile,setDownloadFile]=useState<PreparedSchemeDownload|null>(null),downloadRef=useRef<PreparedSchemeDownload|null>(null),downloadAlive=useRef(true);
 useEffect(()=>{downloadAlive.current=true;return()=>{downloadAlive.current=false;downloadRef.current?.dispose();};},[project.id]);
 const saveDownload=async(file:any)=>{const prepared=await prepareSchemeDownload(file.url,file.name);if(!downloadAlive.current){prepared.dispose();return;}downloadRef.current?.dispose();downloadRef.current=prepared;setDownloadFile(prepared);startSchemeDownload(prepared);};
 const [imageDescription,setImageDescription]=useState(''),[referenceId,setReferenceId]=useState('');
 const [sourceReadyNodes,setSourceReadyNodes]=useState<string[]>([]);useEffect(()=>setSourceReadyNodes([]),[project.id]);
 const [engineeringBusy,setEngineeringBusy]=useState(false),[sourceBusy,setSourceBusy]=useState(false);
 const [documentNodeId,setDocumentNodeId]=useState<string|null>(null),[sourceRevision,setSourceRevision]=useState<number|null>(null);useEffect(()=>{setDocumentNodeId(null);setSourceRevision(null);},[project.id]);
 const versions=state.versions.filter((v:any)=>v.projectId===project.id),v=versions.find((v:any)=>v.id===versionId)||versions.at(-1);
 const jobs=state.jobs.filter((j:any)=>j.projectId===project.id),projectRunning=[...jobs,...boot.jobs.filter((j:any)=>j.projectId===project.id),...state.images.filter((j:any)=>j.projectId===project.id||versions.some((v:any)=>v.id===j.versionId))].some((j:any)=>j.type!=='tender-review'&&['running','queued','approval','awaiting_approval'].includes(j.status))||sourceBusy,running=projectRunning||engineeringBusy;
 const ready=boot.engine.connected&&boot.engine.authenticated,configured=state.aiConfigured===true;
 const [projectFiles,setProjectFiles]=useState<any>(null),[fileError,setFileError]=useState(''),fileRequest=useRef(0),fileProjectRef=useRef(project.id);fileProjectRef.current=project.id;const refreshProjectFiles=async()=>{const id=project.id;if(fileProjectRef.current!==id)return;const request=++fileRequest.current;try{const result=await api('/preview/projects/'+id+'/process-drawing');if(fileProjectRef.current===id&&fileRequest.current===request){setProjectFiles(result);setFileError('');}}catch(e){if(fileProjectRef.current===id&&fileRequest.current===request)setFileError((e as Error).message);throw e;}};
 useEffect(()=>{setProjectFiles(null);void refreshProjectFiles().catch(()=>{});},[project.id]);
 useEffect(()=>{if(v)setBrief(v.technical?.brief||'');},[v?.id]);
 useEffect(()=>{setImageDescription('');setReferenceId('');},[v?.id]);
 useEffect(()=>{downloadRef.current?.dispose();downloadRef.current=null;setDownloadFile(null);},[v?.id,v?.revision,v?.technical?.createdAt,v?.technicalIsCurrent,brief]);
 const exportVersion=(type:string)=>perform(async()=>{const f:any=await api(`/preview/versions/${v.id}/export`,{type,brief});await saveDownload(f);});
 const [scope,setScope]=useState<any>(null),[single,setSingle]=useState<boolean|null>(null);
 useEffect(()=>setSingle(null),[project.id]);
 const multi=scope?.id===project.id&&(scope.wide||scope.pressureOption);
 const aggregate=multi&&(single===null?scope.wide:!single);
 const technicalCurrent=v?.technical&&v.technicalIsCurrent!==false&&(v.technical.brief||'')===brief&&v.technical.sourceRevision===(v.revision||0)&&JSON.stringify(v.technical.sourceFiles?.map((f:any)=>f.id))===JSON.stringify(project.files.map((f:any)=>f.id));
 return <div className="mw-workspace">
  <div className="mw-heading"><div><span className="zh-eyebrow">MEMBRANE PROJECT</span><h1>{project.name}</h1></div><div className="zh-actions"><button className="zh-secondary" disabled={busy} onClick={onCreate}><Plus size={16}/>新建项目</button><span className={'mw-ai '+(ready?'ready':'')}><Sparkles size={15}/>{ready?'AI 已连接':configured?'AI 已配置':'AI 待就绪'}</span></div></div>
  <div className="mw-process" aria-label="方案工作流程">{['规模与配置','核对部件与数量','输出成果'].map((name,i)=><div key={name}><span>{i+1}</span>{name}{i<2&&<ChevronRight size={15}/>}</div>)}</div>
  <MembraneAgentStatus key={project.id} jobs={jobs}/>
  <MembraneStepOne onScope={setScope} multi={multi} aggregate={aggregate} setSingle={setSingle} brief={brief} onRunState={(r:any)=>{setAutoRun(r);if(r){void refreshProjectFiles().catch(()=>{});if(r.status==='completed')void perform(async()=>{});}}} onSourceReadyChange={setSourceReadyNodes} onRevisionChange={setSourceRevision} onDocumentNodeChange={setDocumentNodeId} onBusyChange={setSourceBusy} projectFiles={projectFiles} onProjectFilesChanged={refreshProjectFiles} key={project.id} project={project} busy={busy} running={running} perform={perform} onEditingChange={setEditingDirection}/>
  <section className="mw-section mw-check-step" aria-label="核对部件与数量"><div className="mw-section-title"><span className="mw-number">2</span><div><h2>核对部件与数量</h2><p>沿用步骤一资料，展示部件清单与数量。</p></div></div>
  {fileError&&<p className="zh-inline-error" role="alert">资料关联未读取：{fileError} <button className="zh-secondary" onClick={()=>void refreshProjectFiles().catch(()=>{})}>重新读取资料</button></p>}
  {aggregate?<MembraneNetwork key={project.id} projectId={project.id} bridge={scope.bridge} change={scope.change} disabled={projectRunning||busy} onAdopt={async(id:string)=>{setVersionId(id);await perform(async()=>{});}}/>:<BomAudit workflowAuditId={autoRun?.projectId===project.id?autoRun.auditId:null} sourceEditing={editingDirection&&!sourceReadyNodes.includes(documentNodeId||'')} sourceRevision={sourceRevision} documentNodeId={documentNodeId} onBusyChange={setEngineeringBusy} projectFiles={projectFiles} onProjectFilesChanged={refreshProjectFiles} key={'bom-'+project.id} projectId={project.id} running={projectRunning||busy} onAdopt={async(auditId,viewId,quantityRevision)=>{await perform(async()=>{let next:any=await api(`/preview/projects/${project.id}/bom-audits/${auditId}/adopt`,{viewId,quantityRevision,...(autoRun?.projectId===project.id&&autoRun?.auditId===auditId&&autoRun?.status==='checklist'?{workflowBrief:brief}:{})});const deadline=Date.now()+4*60*1000;while(next.type==='cost-writeback'&&next.status==='running'){if(fileProjectRef.current!==project.id)return;if(Date.now()>deadline)throw Error('成本表仍在回填，可稍后再次点击使用此清单查看结果');await new Promise(r=>window.setTimeout(r,1500));next=await api(`/preview/projects/${project.id}/bom-audits/${auditId}/writebacks/${next.id}`);}if(next.type==='cost-writeback'){if(next.status!=='completed')throw Error(next.error||'成本核算表尚未完成回填');next=next.version;}if(fileProjectRef.current!==project.id)return;setVersionId(next.id);await refreshProjectFiles();});}}/>}
  </section>
  {!v&&<PendingSchemeSteps project={project} busy={busy} running={running} onUpload={onUpload} perform={perform}/>}
  {v&&<section className="mw-section mw-output-step"><div className="mw-section-title"><span className="mw-number">3</span><div><h2>输出本方案成果</h2><p>依据已核对清单和本步上传资料编制投标材料，导出对应方案资料。</p></div></div>
   <TenderUploads project={project} busy={busy||running} onUpload={onUpload} perform={perform}/>
   <label className="zh-field">投标材料补充要求<textarea aria-label="投标材料补充要求" value={brief} onChange={e=>setBrief(e.target.value)} placeholder="填写招标响应、供货范围或方案资料的补充要求（选填）"/></label>
   <div className="zh-result-actions"><button className="zh-secondary" disabled={busy||running||!canCompileTechnicalDraft(v)} onClick={()=>void perform(()=>api(`/preview/versions/${v.id}/documents`,{message:brief}))}><Sparkles size={15}/>编制投标材料</button><button className="zh-secondary" disabled={busy||running} onClick={()=>void exportVersion('docx')}><Download size={15}/>导出方案资料</button></div>

   {downloadFile&&<p className="mw-hint" role="status">方案资料已准备完成。<a href={downloadFile.url} download={downloadFile.name}>下载：{downloadFile.name}</a></p>}
   <details className="mw-details"><summary>投标文件与待确认事项</summary><div className="mw-document-grid"><div>{v.documents.map((d:any,i:number)=><div className="mw-document" key={i}><b>{d.name}</b><p>{d.reason}</p><small>{d.status}</small></div>)}</div><div>{v.questions.map((q:string,i:number)=><p key={i}>{q}</p>)}{technicalCurrent&&v.technical.issues.map((q:string,i:number)=><p key={'t'+i}>{q}</p>)}</div></div></details>
   {v.technical&&<details className="mw-details"><summary>技术响应与标书初稿 · {technicalCurrent?'对应当前版本':'方案已变更，需重新编制'}</summary>{v.technical.sections.map((s:any,i:number)=><article className="mw-technical" key={i}><h3>{s.title}</h3>{s.title==='招标条款响应与偏差表'&&v.technical.tenderClauses?.length?<table><thead><tr>{['条款','招标依据','核对结果','响应说明'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{v.technical.tenderClauses.map((c:any)=>{const r=v.technical.responses.find((x:any)=>x.clauseId===c.id);return <tr key={c.id}><td>{c.id} · {c.category}</td><td>{c.sourceLabel||c.fileName} · {c.quote}</td><td>{r?.status}</td><td>{r?.response}</td></tr>;})}</tbody></table>:<p>{s.body}</p>}</article>)}</details>}
   {!!v.outputs?.length&&<details className="mw-details"><summary>已导出文件 · {v.outputs.length} 份</summary>{v.outputs.map((f:any)=><div className="mw-export" key={f.id}><a href={f.url} download={f.name} onClick={e=>{e.preventDefault();void perform(()=>saveDownload(f));}}><FileText size={15}/>{f.name}</a><small>{technicalCurrent&&f.tenderKey===v.technical?.sourceKey&&f.tenderBrief===brief&&f.sourceRevision===(v.revision||0)&&JSON.stringify(f.tenderFileIds||[])===JSON.stringify(project.files.map((file:any)=>file.id))?'当前方案快照':'历史快照 · 方案已变化或未记录版本'}</small></div>)}</details>}
   <details className="mw-details"><summary><Image size={16}/>本方案概念效果图</summary><p className="mw-hint">仅使用已核对真实清单，不作为制造或尺寸依据。</p><label className="zh-field">参考视图<select value={referenceId} onChange={e=>setReferenceId(e.target.value)}><option value="">不使用参考图片</option>{project.files.filter((f:any)=>/\.(png|jpe?g)$/i.test(f.preview||f.name)).map((f:any)=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label className="zh-field">展示要求<textarea value={imageDescription} onChange={e=>setImageDescription(e.target.value)}/></label><button className="zh-secondary" disabled={busy||running||v.mode==='demo'||v.status!=='reviewed'} onClick={()=>{if(window.confirm('将调用生图服务，可能计费。确认生成一张概念效果图？'))void perform(()=>api(`/preview/versions/${v.id}/image`,{confirmBillable:true,referenceId,description:imageDescription}));}}>生成效果图</button>{state.images.filter((j:any)=>j.versionId===v.id).map((j:any)=><div key={j.id}>{j.status==='completed'?<><p className="mw-hint">{j.sourceRevision===(v.revision||0)?'当前方案概念图':'历史方案快照 · 如方案已变更请重新生成'}</p><img className="zh-generated" src={j.url} alt="本方案概念效果图"/><a href={j.url} download="方案效果图.jpg">下载效果图</a></>:<p>{j.error||'效果图生成中…'}</p>}</div>)}</details>
  </section>}
  <ProjectHistory project={project} jobs={boot.jobs}/>
 </div>;
}
function PendingSchemeSteps({project,busy,running,onUpload,perform}:any){
 return <>
  <section className="mw-section mw-pending-step" aria-labelledby="mw-pending-output-title">
   <div className="mw-section-title"><span className="mw-number">3</span><div><h2 id="mw-pending-output-title">输出本方案成果</h2><p>待采用部件核对清单</p></div></div>
   <p className="mw-hint">采用步骤二的部件清单并完成人工核对后，可编制投标材料；方案资料按当前版本导出。招标材料可先上传。</p>
   <TenderUploads project={project} busy={busy||running} onUpload={onUpload} perform={perform}/><div className="zh-result-actions"><button className="zh-secondary" disabled><Sparkles size={15}/>编制投标材料</button><button className="zh-secondary" disabled><Download size={15}/>导出方案资料</button></div><details className="mw-details"><summary>本方案概念效果图</summary><button className="zh-secondary" disabled><Image size={15}/>生成效果图</button></details>
  </section>
 </>;
}
function TenderUploads({project,busy,onUpload,perform}:any){
 return <div className="mw-tender-upload"><button className="zh-secondary" disabled={busy} onClick={onUpload}><Paperclip size={16}/>上传招标资料</button><details className="mw-files"><summary>招标资料 · {project.files.length} 份</summary>{!project.files.length?<p className="zh-muted">还没有上传资料。</p>:project.files.map((f:any)=><div key={f.id}><FileText size={15}/><span>{f.name}<small>{f.parseNote||f.status}</small></span>{/\.(dwg|dxf)$/i.test(f.name)&&<button className="zh-link" disabled={busy} onClick={()=>void perform(()=>api(`/projects/${project.id}/cad/${f.id}`,{}))}>转换预览</button>}</div>)}</details><p className="mw-hint">上传后自动解读招标要求，编制时沿用前序步骤已采用的清单。</p><TenderReview key={project.id} project={project}/></div>;
}
