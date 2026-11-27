import React,{Suspense,lazy,useEffect,useLayoutEffect,useState,useRef} from 'react';
import {Bot,Layers3,ArrowUp,Paperclip,Plus,Sparkles,FileText,Download,Settings,RefreshCw,FolderOpen,ChevronRight,TriangleAlert,Trash2,Undo2,Users,BookOpen,ArrowDown} from 'lucide-react';
const MembraneWorkspace=lazy(()=>import('./MembraneWorkspace').then(m=>({default:m.MembraneWorkspace})));
import {AssistantText} from './AssistantText';
import {AssistantFiles} from './AssistantFiles';
import {AssistantQueue} from './AssistantQueue';
import {AssistantControls} from './AssistantControls';
import {AssistantMode,type InteractionMode} from './AssistantMode';
import {AssistantMaterialLibrary} from './AssistantMaterialLibrary';
import {AssistantProgress} from './AssistantProgress';
import {AssistantTaskStatus} from './AssistantTaskStatus';
import {SoftScrollArea} from './SoftScrollArea';
import {useWorkspaceSync} from './useWorkspaceSync';
import {useScrollActivity} from './useScrollActivity';
import {composerAction,processingLabel} from './assistant-input';
import {completedProgressIndexes,visibleSendNotice,receiptNotice,type SendNotice} from './assistant-presentation';
const KnowledgeLibrary=lazy(()=>import('./KnowledgeLibrary').then(m=>({default:m.KnowledgeLibrary})));
import {uploadAccept,validateUploads} from '../shared/uploads.mjs';
import './preview.css';
import './preview-assistant.css';
async function request(url:string,body?:unknown,method?:string,signal?:AbortSignal){let r:Response;try{r=await fetch('/api'+url,{method:method||(body===undefined?'GET':'POST'),headers:body===undefined?{}:{'Content-Type':'application/json','X-Tongzhou-Client':'workspace'},body:body===undefined?undefined:JSON.stringify(body),signal});}catch(e){if(signal?.aborted)throw e;throw Error('暂时无法连接，请检查网络后重试。');}if(r.status===401){window.location.assign('/login');throw new Error('登录已过期');}const d=await r.json().catch(()=>{throw Error('服务响应暂时无法读取，请稍后重试。');});if(!r.ok)throw new Error(d.error||'请求失败');return d;}
async function upload(url:string,files:FileList|null){validateUploads(Array.from(files||[]));const body=new FormData();for(const f of Array.from(files||[]))body.append('files',f);let r:Response;try{r=await fetch('/api'+url,{method:'POST',headers:{'X-Tongzhou-Client':'workspace'},body});}catch{throw Error('资料上传未确认完成，请检查网络后重试。');}if(r.status===401){window.location.assign('/login');throw new Error('登录已过期');}const d=await r.json().catch(()=>{throw Error('服务响应暂时无法读取，请稍后重试。');});if(!r.ok)throw new Error(d.error||'上传失败');return d;}
export function Preview({SettingsView:PreviewSettings,MembersView}:any={}){
 useScrollActivity();
 const [viewImage,setViewImage]=useState<any>(null);
 const [materialLibrary,setMaterialLibrary]=useState(false);
 const quickCompose=useRef<(value:any)=>void>(()=>{});
 useEffect(()=>{const bridge=(window as any).zhouzhiCompanion;return bridge?.onCompose((value:any)=>quickCompose.current(value));},[]);
 useEffect(()=>{if(!viewImage)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setViewImage(null);};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[viewImage]);
 const [nav,setNav]=useState(window.location.hash==='#knowledge'?'knowledge':window.location.hash==='#members'&&MembersView?'members':'assistant'),[state,setState]=useState<any>(null),[boot,setBoot]=useState<any>(null),[sessionId,setSessionId]=useState(''),[projectId,setProjectId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[deleting,setDeleting]=useState<any>(null),[recycle,setRecycle]=useState(false),[newName,setNewName]=useState('');
 const [drafts,setDrafts]=useState<Record<string,string>>({}),[showLatest,setShowLatest]=useState(false),[hasNewReply,setHasNewReply]=useState(false);
 const draftKey=nav==='assistant'?'session:'+sessionId:'view:'+nav+':'+projectId;
 const text=drafts[draftKey]||'',composer=useRef<HTMLTextAreaElement>(null),messageContent=useRef<HTMLDivElement>(null),composerScope=useRef(draftKey);composerScope.current=draftKey;
 const setText=(value:string|((previous:string)=>string))=>setDrafts(previous=>{const next=typeof value==='function'?value(previous[draftKey]||''):value;if(next===previous[draftKey])return previous;const copy={...previous};if(next)copy[draftKey]=next;else delete copy[draftKey];return copy;});
 const input=useRef<HTMLInputElement>(null),bottom=useRef<HTMLDivElement>(null),composing=useRef(false),compositionEnded=useRef(0),sending=useRef(false),pendingSend=useRef(new Map<string,string>()),follow=useRef(true),lastView=useRef('');
 const [knowledgeTips,setKnowledgeTips]=useState<any[]>([]);
 const sentKnowledgeTips=useRef<any[]|null>(null);
 useEffect(()=>{const bridge=(window as any).zhouzhiCompanion;if(!boot||boot.capabilities?.knowledge===false){setKnowledgeTips([]);return;}if(!bridge)return;const controller=new AbortController();const refresh=async()=>{try{const r=await fetch('/api/knowledge/tips'+(bridge.protocolVersion===2?'?format=2':''),{signal:controller.signal});if(r.ok)setKnowledgeTips((await r.json()).tips||[]);else setKnowledgeTips([]);}catch{if(!controller.signal.aborted)setKnowledgeTips([]);}};void refresh();const timer=setInterval(()=>void refresh(),300000);return()=>{controller.abort();clearInterval(timer);};},[boot?.capabilities?.knowledge,!!boot]);
 const [notice,setNotice]=useState<SendNotice>({sessionId:'',text:''});
 const [stopping,setStopping]=useState(false),stopPending=useRef(false);
 const [draftMode,setDraftMode]=useState<InteractionMode>('chat');
 const modifier=typeof navigator!=='undefined'&&/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl';
 const activeWork=[...(state?.jobs||[]),...(state?.images||[]),...(boot?.jobs||[])].some((j:any)=>['running','queued'].includes(j.status));
 const {refresh,syncError}=useWorkspaceSync(async(signal:AbortSignal)=>{const result=await Promise.all([request('/preview/state',undefined,undefined,signal),request('/bootstrap',undefined,undefined,signal)]);if(!result[0]||!Array.isArray(result[0].sessions)||!Array.isArray(result[0].jobs)||!result[1]||!Array.isArray(result[1].projects)||!result[1].engine)throw Error('工作区暂时未能同步。');return result;},([s,b])=>{setState(s);setBoot(b);setSessionId(id=>s.sessions.some((x:any)=>x.id===id)?id:s.sessions.at(-1)?.id||'');setProjectId(id=>b.projects.some((p:any)=>p.id===id)?id:b.projects[0]?.id||'');},activeWork);
 const perform=async(fn:()=>Promise<any>)=>{setBusy(true);setError('');try{await fn();try{await refresh();}catch{/* Accepted mutations must not be reported as failed because their view refresh failed. */}return true;}catch(e:any){setError(e.message);return false;}finally{setBusy(false);}};
 const session=state?.sessions.find((s:any)=>s.id===sessionId),project=boot?.projects.find((p:any)=>p.id===projectId);
 const generalJobs=state?.jobs.filter((j:any)=>j.sessionId===sessionId)||[],assemblyJobs=state?.jobs.filter((j:any)=>j.projectId===projectId)||[];
 const generalRunning=generalJobs.some((j:any)=>j.status==='running'),assemblyRunning=assemblyJobs.some((j:any)=>j.status==='running');
 const currentGeneralJob=generalJobs.find((j:any)=>j.status==='running');
 const selectedMode:InteractionMode=session?(session.interactionMode||'work'):draftMode;
 const queueByDefault=!!currentGeneralJob&&(currentGeneralJob.interactionMode||'work')!==selectedMode;
 const waitingGeneralJob=generalJobs.find((j:any)=>j.status==='waiting_user');
 const latestGeneralJob=waitingGeneralJob||generalJobs.filter((j:any)=>j.status!=='queued').at(-1);
 const progressMessageIndexes=completedProgressIndexes(session?.messages||[],generalJobs),sendNotice=visibleSendNotice(notice,sessionId,generalJobs);
 const generalProgress=currentGeneralJob?processingLabel(currentGeneralJob.processingTimeMs,currentGeneralJob.processingTimePartial):'';
 const queuedMessages=generalJobs.filter((j:any)=>j.status==='queued');
 const jumpLatest=()=>{follow.current=true;setShowLatest(false);setHasNewReply(false);const panel=bottom.current?.closest('.zh-messages');panel?.scrollTo({top:panel.scrollHeight,behavior:'instant'});};
 useLayoutEffect(()=>{const key=nav+sessionId;if(lastView.current!==key){follow.current=true;lastView.current=key;setShowLatest(false);setHasNewReply(false);composing.current=false;}if(follow.current){const panel=bottom.current?.closest('.zh-messages');panel?.scrollTo({top:panel.scrollHeight,behavior:'instant'});}else setHasNewReply(true);},[sessionId,nav,session?.messages.length,generalRunning,waitingGeneralJob?.id,currentGeneralJob?.answerUpdates?.length,currentGeneralJob?.answerPreview?.length]);
 useEffect(()=>{const content=messageContent.current;if(!content||typeof ResizeObserver==='undefined')return;const observer=new ResizeObserver(()=>{if(follow.current){const panel=bottom.current?.closest('.zh-messages');panel?.scrollTo({top:panel.scrollHeight,behavior:'instant'});}});observer.observe(content);return()=>observer.disconnect();},[nav,!!state,!!boot]);
 useLayoutEffect(()=>{const field=composer.current;if(!field)return;const resize=()=>{const atLatest=follow.current;field.style.height='0px';const style=getComputedStyle(field);field.style.height=Math.min(parseFloat(style.maxHeight)||190,Math.max(parseFloat(style.minHeight)||62,field.scrollHeight))+'px';if(atLatest){const panel=bottom.current?.closest('.zh-messages');panel?.scrollTo({top:panel.scrollHeight,behavior:'instant'});}};resize();window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[text,nav,sessionId,!!state,!!boot]);
 useEffect(()=>{window.scrollTo({top:0});},[nav,projectId]);
 useEffect(()=>{if(boot&&nav==='members'&&!(boot.role==='admin'&&boot.adminMembersEnabled&&MembersView))setNav('assistant');},[boot,nav,MembersView]);
 useEffect(()=>{if(boot?.capabilities?.membrane===false&&nav==='membrane'){setNav('assistant');setNewName('');setText('');}},[boot,nav]);
 useEffect(()=>{if(boot?.capabilities?.knowledge===false&&nav==='knowledge')setNav('assistant');},[boot,nav]);
 const newSession=async(interactionMode:InteractionMode='chat')=>{const s=await request('/preview/sessions',{interactionMode});setSessionId(s.id);setDraftMode(interactionMode);return s;};
 const changeMode=(value:InteractionMode)=>{if(!session){setDraftMode(value);return;}void perform(()=>request(`/preview/sessions/${session.id}/mode`,{interactionMode:value},'PATCH'));};
 const send=async(mode:'queue'|'steer'='queue')=>{
  if(sending.current||busy||!text.trim())return;sending.current=true;const draft=text,scope=draftKey;
  try{await perform(async()=>{
   const s=session||await newSession(selectedMode),key=JSON.stringify([s.id,mode,selectedMode,draft]);
   if(!pendingSend.current.has(key))pendingSend.current.set(key,globalThis.crypto?.randomUUID?.()||`msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
   const result=await request(`/preview/sessions/${s.id}/tasks`,{message:draft,mode,interactionMode:selectedMode,requestId:pendingSend.current.get(key)});
   setNotice(receiptNotice(s.id,result));if(composerScope.current===scope)follow.current=true;
   setText(value=>value===draft?'':value);
   pendingSend.current.delete(key);
  });}finally{sending.current=false;if(composerScope.current===scope)composer.current?.focus({preventScroll:true});}
 };
 quickCompose.current=async(value:any)=>{
  const bridge=(window as any).zhouzhiCompanion;
  if(!value||typeof value.text!=='string'||!value.text.trim()||value.text.length>12000||!['chat','work'].includes(value.mode)||!/^desk-[a-zA-Z0-9_-]{8,95}$/.test(value.id||'')||sending.current||busy||!state||!boot){bridge?.acknowledge({id:value?.id,ok:false});return;}
  sending.current=true;
  try{const ok=await perform(async()=>{const target=session||await newSession(value.mode);if(target.interactionMode!==value.mode)await request(`/preview/sessions/${target.id}/mode`,{interactionMode:value.mode},'PATCH');const result=await request(`/preview/sessions/${target.id}/tasks`,{message:value.text,mode:'queue',interactionMode:value.mode,requestId:value.id});setNotice({...receiptNotice(target.id,result),text:'已从桌面助手发送'});follow.current=true;setNav('assistant');});bridge?.acknowledge({id:value.id,ok});}finally{sending.current=false;}
 };
 useEffect(()=>{
  if(!state||!boot)return;const bridge=(window as any).zhouzhiCompanion;if(!bridge)return;
  const jobs=[...(state.jobs||[]),...(state.images||[]),...(boot.jobs||[])];
  const updatedTips=sentKnowledgeTips.current!==knowledgeTips?knowledgeTips:undefined;sentKnowledgeTips.current=knowledgeTips;
  bridge.status({tips:updatedTips,engaged:!!text.trim(),busy:jobs.some((j:any)=>['running','queued'].includes(j.status)),mode:selectedMode,completed:jobs.filter((j:any)=>j.status==='completed').slice(-80).map((j:any)=>j.id)});
 },[state,boot,selectedMode,knowledgeTips,text]);
 const stopGeneral=async()=>{
  if(stopPending.current||!currentGeneralJob)return;stopPending.current=true;setStopping(true);
  try{await request(`/preview/jobs/${currentGeneralJob.id}/cancel`,{});try{await refresh();}catch{}}catch(e:any){setError(e.message);}finally{stopPending.current=false;setStopping(false);}
 };
 const doUpload=(files:FileList|null)=>{if(!files?.length)return;return perform(async()=>{validateUploads(Array.from(files));if(nav==='assistant'){if(selectedMode!=='work')throw Error('请先切换到工作模式，再添加资料');const s=session||await newSession('work');await upload(`/preview/sessions/${s.id}/files`,files);}else await upload(`/preview/projects/${projectId}/files`,files);}).finally(()=>{if(input.current)input.current.value='';});};
 const anyRunning=state?.jobs.some((j:any)=>['running','queued','approval','awaiting_approval'].includes(j.status))||state?.images.some((j:any)=>j.status==='running')||boot?.jobs.some((j:any)=>['running','queued','approval','awaiting_approval'].includes(j.status));
 if(!state||!boot)return <div className="zh-loading">舟知正在准备…{(error||syncError)&&<><p role="status">{error||syncError}</p><button className="zh-secondary" onClick={()=>void refresh().catch(()=>{})}>重新连接</button></>}</div>;
 return <div className={'zh-shell '+(nav==='assistant'?'zh-assistant-page':'')}><aside className="zh-sidebar">
  <div className="zh-brand"><img src="/brand/crossflow-logo.png" alt="CROSSFLOW 同舟纵横"/><div><strong>舟知</strong><span>全量工作助手</span></div></div><div className="zh-side-label">我的工作空间</div>
  <button className={'zh-nav '+(nav==='assistant'?'is-active':'')} onClick={()=>{setNav('assistant');}}><Bot size={20}/>智能工作助理<small>AI</small></button>{boot.capabilities?.membrane!==false&&<button className={'zh-nav '+(nav==='membrane'?'is-active':'')} onClick={()=>{setNav('membrane');}}><Layers3 size={20}/>膜预算平台<small>AI</small></button>}
  {boot.capabilities?.knowledge!==false&&<button className={'zh-nav '+(nav==='knowledge'?'is-active':'')} onClick={()=>{setNav('knowledge');}}><BookOpen size={20}/>膜设备知识库<small>AI</small></button>}
  {boot.role==='admin'&&boot.adminMembersEnabled&&MembersView&&<><div className="zh-side-label">管理中心</div><button className={'zh-nav '+(nav==='members'?'is-active':'')} onClick={()=>{setNav('members');}}><Users size={20}/>成员工作区</button></>}
  {['assistant','membrane'].includes(nav)&&<div className="zh-side-label">{nav==='assistant'?'我的对话':'膜设备项目'}<button title="新建对话或项目" onClick={()=>nav==='assistant'?void perform(newSession):setNewName('未命名膜设备项目')}><Plus size={16}/></button></div>}
  <SoftScrollArea className="zh-side-list" tabIndex={0} role="region" aria-label={nav==='membrane'?'膜设备项目列表':'工作对话列表'}>{['assistant','membrane'].includes(nav)&&(nav==='assistant'?state.sessions:boot.projects).map((item:any)=><div key={item.id} className={'zh-side-item '+((nav==='assistant'?sessionId:projectId)===item.id?'selected':'')}><button className="zh-side-open" title={item.name} onClick={()=>{if(nav==='assistant')setSessionId(item.id);else{setProjectId(item.id);}}}>{nav==='assistant'?<FileText size={15}/>:<FolderOpen size={15}/>}<span>{item.name}</span></button><button className="zh-side-delete" aria-label={'删除'+(nav==='assistant'?'对话：':'项目：')+item.name} title="删除" disabled={busy} onClick={()=>setDeleting({id:item.id,name:item.name,type:nav==='assistant'?'sessions':'projects'})}><Trash2 size={14}/></button></div>)}</SoftScrollArea>
  {boot.role!=='member'&&PreviewSettings&&<button className={'zh-settings '+(nav==='settings'?'is-active':'')} onClick={()=>setNav('settings')}><Settings size={17}/> AI连接设置</button>}<button className="zh-settings zh-recycle" onClick={()=>setRecycle(true)}><Trash2 size={15}/>回收站</button>
 </aside><main className="zh-main"><header className="zh-topbar"><div>工作空间<ChevronRight size={14}/><b>{nav==='knowledge'?'膜设备知识库':nav==='members'?'成员工作区':nav==='settings'?'AI 连接设置':nav==='assistant'?'智能工作助理':'膜预算平台'}</b></div>{boot.server&&<form method="post" action="/logout"><button className="zh-link">退出登录</button></form>}</header>
 {syncError&&<div className="zh-sync-status" role="status"><span>{syncError}</span><button className="zh-link" onClick={()=>void refresh().catch(()=>{})}>重新连接</button></div>}
 {error&&<div className="zh-error" role="alert"><TriangleAlert size={17}/>{error}<button onClick={()=>setError('')}>×</button></div>}
 {nav==='assistant'&&selectedMode==='work'&&session?.files.length>0&&<div className="zh-attachmentbar"><Paperclip size={14}/><span>会话资料：</span>{session.files.map((f:any)=><span key={f.id} title={f.status}>{f.name} · {f.status}</span>)}</div>}
 {nav==='membrane'&&assemblyRunning&&<div className="zh-taskbar"><RefreshCw className="zh-spin" size={15}/><span>AI任务执行中，较长工程清单需要几分钟。</span><button disabled={busy} onClick={()=>void perform(()=>request(`/preview/jobs/${assemblyJobs.find((j:any)=>j.status==='running').id}/cancel`,{}))}>停止当前任务</button></div>}
 <Suspense fallback={<div className="zh-loading">正在打开…</div>}>{nav==='knowledge'?(boot.capabilities?.knowledge===false?null:<KnowledgeLibrary admin={boot.role==='admin'} aiConnected={!!(boot.engine.connected&&boot.engine.authenticated)}/>):nav==='members'&&boot.role==='admin'&&boot.adminMembersEnabled&&MembersView?<MembersView/>:nav==='settings'&&boot.role!=='member'&&PreviewSettings?<PreviewSettings server={boot.server} engine={boot.engine} running={anyRunning} onChanged={refresh}/>:nav==='assistant'?<><div className="zh-heading"><div><h1>把日常工作，交给舟知搭把手。</h1></div>{boot.engine.connected&&boot.engine.authenticated&&<span className="mw-ai ready" role="status"><Sparkles size={15}/>AI 已连接</span>}</div>
  <div className="zh-assistant-layout"><section className="zh-chat"><div className="zh-chat-header"><Bot size={18}/><b>{session?.name||'新对话'}</b><button className="zh-link" onClick={()=>void perform(newSession)}><Plus size={16}/>新对话</button></div>
  <div className="zh-message-pane"><SoftScrollArea className="zh-messages" tabIndex={0} aria-label="工作对话内容" onScroll={e=>{const el=e.currentTarget;const near=el.scrollHeight-el.scrollTop-el.clientHeight<100;follow.current=near;setShowLatest(!near);if(near)setHasNewReply(false);}}><div ref={messageContent}>
   {!session?.messages.length?<div className="zh-welcome"><h2>有什么我能帮你的吗？</h2><AssistantMode value={selectedMode} onChange={changeMode} disabled={busy}/><p>{selectedMode==='chat'?'聊想法、问问题，直接说就好。':'处理资料、分析数据、制作文件和图片。'}</p><div className="zh-suggestions">{(selectedMode==='chat'?['帮我理一理这件事，给点建议','解释一个我不熟悉的概念','帮我把这段话说得更自然']:['提炼这份资料的重点','核对表格中的数据','把这些内容做成 PPT','按我的描述生成一张图片']).map(t=><button key={t} onClick={()=>setText(t)}>{t}<ArrowUp size={16}/></button>)}</div></div>:session.messages.map((m:any,i:number)=><article className={'zh-message '+m.role} key={i}>
    <small>{m.role==='user'?'我':'舟知'}{m.delivery==='steer'&&<span className="zh-steer-receipt"> · 已补充到本轮</span>}</small>
    {m.role==='assistant'?<><AssistantProgress items={progressMessageIndexes.has(i)?generalJobs.find((j:any)=>j.id===m.jobId)?.activity:[]}/><AssistantText text={m.text}/></>:<div className="zh-user-text">{m.text}</div>}
    <AssistantFiles files={m.files} onPreview={setViewImage}/>
   </article>)}
   {generalRunning&&currentGeneralJob?.answerUpdates?.map((update:any,i:number)=><article className="zh-message assistant" key={currentGeneralJob.id+'-update-'+i}><small>舟知</small><AssistantText text={update.text}/></article>)}
   {generalRunning&&currentGeneralJob?.answerPreview&&<article className="zh-message assistant zh-answer-preview"><small>舟知</small><AssistantText text={currentGeneralJob.answerPreview}/></article>}
   {generalRunning&&<div className="zh-waiting"><small>舟知</small><AssistantProgress running items={currentGeneralJob?.activity} elapsed={generalProgress} fallback={selectedMode==='chat'?'思考中…':'正在处理任务与资料'}/></div>}
   {!generalRunning&&['failed','cancelled','waiting_user'].includes(latestGeneralJob?.status)&&<AssistantProgress items={latestGeneralJob.activity}/>}
   <AssistantTaskStatus onPreview={setViewImage} job={latestGeneralJob} busy={busy||generalRunning} onCancel={id=>void perform(()=>request(`/preview/jobs/${id}/cancel`,{}))} onContinue={id=>void perform(()=>request(`/preview/jobs/${id}/continue`,{}))}/><div ref={bottom}/>
  </div></SoftScrollArea>{showLatest&&<button type="button" className="zh-jump-latest" onClick={jumpLatest}><ArrowDown size={14}/>{hasNewReply?'有新回复':'回到最新'}</button>}</div>
  <AssistantQueue key={sessionId} items={queuedMessages} running={generalRunning||!!waitingGeneralJob} busy={busy} onEdit={(id:string,message:string)=>perform(()=>request(`/preview/sessions/${sessionId}/queue/${id}`,{message},'PATCH'))} onRemove={(id:string)=>perform(()=>request(`/preview/sessions/${sessionId}/queue/${id}`,{},'DELETE'))} onResume={()=>perform(()=>request(`/preview/sessions/${sessionId}/queue/resume`,{}))}/>
  <div className="zh-composer">{!!session?.messages.length&&<div className="zh-mode-toolbar"><AssistantMode value={selectedMode} onChange={changeMode} disabled={busy} compact/>{queueByDefault&&<span>新消息使用{selectedMode==='chat'?'对话':'工作'}模式</span>}</div>}<textarea ref={composer} aria-label="通用工作任务" aria-describedby="zh-composer-hint" placeholder={selectedMode==='chat'?'说说你想聊的…':'说说你想处理的事，或上传资料…'} value={text} maxLength={12000} onChange={e=>{setText(e.target.value);setNotice({sessionId:'',text:''});}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;compositionEnded.current=Date.now();}} onKeyDown={e=>{
   const action=composerAction({...e,keyCode:e.nativeEvent.keyCode,isComposing:e.nativeEvent.isComposing},generalRunning,composing.current||Date.now()-compositionEnded.current<80);
   if(action){e.preventDefault();void send(action);}
  }}/><div><button className="zh-link" onClick={()=>input.current?.click()} disabled={busy||selectedMode==='chat'} title={selectedMode==='chat'?'切换到工作模式后添加资料':'添加资料'}><Paperclip size={16}/>添加资料</button>{selectedMode==='work'&&<button type="button" className="zh-link" disabled={busy} onClick={()=>setMaterialLibrary(true)}><FolderOpen size={16}/>素材库</button>}<AssistantControls running={generalRunning} queueByDefault={queueByDefault} hasText={!!text.trim()} busy={busy} stopping={stopping} onSend={mode=>void send(mode)} onStop={()=>void stopGeneral()}/></div><p id="zh-composer-hint" className="zh-composer-hint">{generalRunning?`回车排队 · ${modifier} + 回车补充本轮 · Shift + 回车换行`:'回车发送 · Shift + 回车换行'}</p></div>
  {sendNotice&&<p className="zh-send-notice" role="status">{sendNotice}</p>}
  </section>
  </div></>:boot.capabilities?.membrane===false?null:!project?<div className="zh-settings-layout"><section className="zh-panel"><h1>还没有膜设备项目</h1><p className="zh-muted">新建项目开始工作，或从回收站恢复已有项目。</p><form onSubmit={e=>{e.preventDefault();void perform(async()=>{const p=await request('/projects',{name:newName.trim()||'新膜设备项目'});setProjectId(p.id);setNewName('');});}}><label className="zh-field">项目名称<input aria-label="新项目名称" value={newName} placeholder="新膜设备项目" maxLength={80} onChange={e=>setNewName(e.target.value)}/></label><button className="zh-primary" disabled={busy}>创建项目</button></form></section></div>:<>
  {newName&&<div className="zh-newproject"><input aria-label="新项目名称" value={newName} onChange={e=>setNewName(e.target.value)}/><button className="zh-primary" onClick={()=>void perform(async()=>{const p=await request('/projects',{name:newName});setProjectId(p.id);setNewName('');})}>创建项目</button><button onClick={()=>setNewName('')}>取消</button></div>}
  <MembraneWorkspace key={projectId} project={project} boot={boot} state={state} busy={busy} perform={perform} onUpload={()=>input.current?.click()} onCreate={()=>setNewName('未命名膜设备项目')}/>
 </>}</Suspense>
 <input ref={input} type="file" multiple hidden accept={uploadAccept} onChange={e=>void doUpload(e.target.files)}/><footer className="zh-footer">舟知<span>正式成果需人工复核</span></footer></main>
 {materialLibrary&&<AssistantMaterialLibrary key={sessionId} files={session?.files||[]} request={request} onClose={()=>setMaterialLibrary(false)}
   onAttach={async(assetId,versionId)=>{const target=session||await newSession('work');await request(`/preview/sessions/${target.id}/materials/attach`,{assetId,versionId});await refresh();}}
   onSave={async(fileId,assetId,title,source,note)=>{if(!session)throw Error('请先打开包含资料的对话');await request(`/preview/sessions/${session.id}/materials/save`,{fileId,assetId,title,source,note});}}/>}
 {viewImage&&<div className="zh-modal-backdrop" onClick={()=>setViewImage(null)}><section className="zh-modal zh-image-modal" role="dialog" aria-modal="true" aria-label={viewImage.name} onClick={e=>e.stopPropagation()}><div className="zh-image-modal-toolbar"><b>{viewImage.name}</b><a className="zh-link" href={viewImage.url} download={viewImage.name}><Download size={16}/>下载图片</a><button className="zh-secondary" autoFocus onClick={()=>setViewImage(null)}>关闭</button></div><img src={viewImage.previewUrl} alt={viewImage.name}/></section></div>}
 {deleting&&<div className="zh-modal-backdrop"><section className="zh-modal" role="dialog" aria-modal="true" aria-labelledby="zh-delete-title"><h2 id="zh-delete-title">删除{deleting.type==='sessions'?'对话':'项目'}？</h2><p>{deleting.name}</p><p className="zh-muted">删除后不再显示在列表中。相关资料与成果保留在工作区，可在回收站恢复。</p>{error&&<p role="alert" className="zh-inline-error">{error}</p>}<div className="zh-result-actions"><button className="zh-secondary" disabled={busy} onClick={()=>{setDeleting(null);setError('');}}>取消</button><button className="zh-danger" disabled={busy} onClick={()=>void(async()=>{const ok=await perform(()=>request(`/preview/${deleting.type}/${deleting.id}`,{},'DELETE'));if(ok){setDeleting(null);setText('');}})()}>确认删除</button></div></section></div>}
 {recycle&&<div className="zh-modal-backdrop"><section className="zh-modal" role="dialog" aria-modal="true" aria-labelledby="zh-recycle-title"><h2 id="zh-recycle-title">回收站</h2><p className="zh-muted">删除的对话和项目仍保存在工作区，恢复后重新出现在列表中。</p>{!state.archived?.length?<p>回收站为空。</p>:state.archived.map((item:any)=><div className="zh-archive-row" key={item.type+item.id}><div><b>{item.name}</b><small>{item.type==='sessions'?'工作对话':'膜设备项目'}</small></div><button className="zh-secondary" disabled={busy} aria-label={'恢复：'+item.name} onClick={()=>void perform(()=>request(`/preview/archive/${item.type}/${item.id}/restore`,{}))}><Undo2 size={14}/>恢复</button></div>)}{error&&<p role="alert" className="zh-inline-error">{error}</p>}<button className="zh-secondary" onClick={()=>{setRecycle(false);setError('');}}>关闭</button></section></div>}
 </div>;
}
