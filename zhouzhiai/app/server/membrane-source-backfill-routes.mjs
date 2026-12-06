import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {getProject,save as saveWorkspace} from './store.mjs';
import {normalizeStepOne,stepOneIssues} from '../shared/membrane-step-one.mjs';
import {uploadedDrawingSource} from './membrane-project-drawing.mjs';
import {readDrawingEvidence} from './membrane-bom-evidence.mjs';
import {submitCad} from './autocad/client.mjs';
import {proposalFacts,drawingFacts,eligibleSourceComponents,matchSourcesWithAI,SOURCE_BACKFILL_REVISION} from './membrane-source-backfill-evidence.mjs';
import {backfillDraft} from './membrane-source-backfill-ledger.mjs';
import {backfillDirectory,sourceHash,sourceInputHash,currentSourceBackfill,retainedSourceAcceptance} from './membrane-source-backfill-store.mjs';
import {publicError} from './member-policy.mjs';
const active=new Map();
export async function stopSourceBackfill(id){const run=active.get(id);if(run){run.controller.abort();await run.cancelAI(id);}}
export function installSourceBackfill(app,{db,save,idle,askAI,cancelAI,convert=submitCad}){
 const base='/api/preview/projects/:id/source-backfills';
 const find=(p,id)=>{const j=db.jobs.find(j=>j.id===id&&j.projectId===p.id&&j.type==='source-backfill');if(!j)throw Object.assign(Error('资料回填记录不存在'),{status:404});return j;};
 const clean=j=>({id:j.id,status:j.status,phase:j.phase,error:j.error,nodeId:j.nodeId,sourceRevision:j.sourceRevision,sources:j.sources,views:j.views,summary:j.summary,issues:j.issues,operations:j.operations,elapsedMs:j.elapsedMs});
 for(const j of db.jobs.filter(j=>j.type==='source-backfill'&&['running','queued'].includes(j.status))){j.status='interrupted';j.error='服务重新启动，已保留资料，请重新发起回填';}save();
 app.get(base,(req,res)=>{const p=getProject(req.params.id);res.json(db.jobs.filter(j=>j.projectId===p.id&&j.type==='source-backfill').map(clean));});
 app.get(base+'/:jobId',(req,res)=>res.json(clean(find(getProject(req.params.id),req.params.jobId))));
 app.post(base+'/:jobId/cancel',async(req,res)=>{const j=find(getProject(req.params.id),req.params.jobId);if(j.status==='running'){j.status='cancelled';j.phase='已停止资料回填';save();await stopSourceBackfill(j.id);}res.json(clean(j));});
 async function backfill(projectId,body){
  const p=getProject(projectId);idle(p.id);if(Object.keys(body).some(k=>!['expectedRevision','nodeId','viewId'].includes(k)))throw Error('资料回填请求格式无效');if(body.expectedRevision!==(p.stepOne?.revision||0))throw Object.assign(Error('步骤一已更新，请重新读取'),{status:409});
  const draft=normalizeStepOne(p.stepOne?.draft||{}),node=draft.processRoutes.nodes.find(n=>n.id===body.nodeId);if(!node||!['卷式纳滤','卷式反渗透'].includes(node.type))throw Error('请先选择卷式压力膜工艺节点');
  const proposal=p.stepOneFiles?.uploads?.filter(f=>f.kind==='proposal').at(-1);if(!proposal)throw Error('请先上传开发建议书');const bytes=fs.readFileSync(proposal.path);if(sourceHash(bytes)!==proposal.sha256)throw Error('建议书原件发生变化，请重新上传');
  const current=currentSourceBackfill(p,draft,node);if(current&&!current.currentInputsChanged&&!body.viewId&&(current.rulesRevision===SOURCE_BACKFILL_REVISION||retainedSourceAcceptance(p,current,SOURCE_BACKFILL_REVISION))){const existing=db.jobs.find(j=>j.id===current.id&&j.projectId===p.id&&j.type==='source-backfill'&&j.status==='completed');if(existing)return {...clean(existing),duplicate:true};}const drawing=uploadedDrawingSource(p),inputKey=sourceHash(JSON.stringify([SOURCE_BACKFILL_REVISION,node.id,sourceInputHash(draft),proposal.sha256,drawing.sha256,body.viewId||null])),prior=db.jobs.find(j=>j.projectId===p.id&&j.type==='source-backfill'&&j.inputKey===inputKey&&['running','completed','needs-view'].includes(j.status));if(prior)return {...clean(prior),duplicate:true};
  const id='source-backfill-'+randomUUID(),dir=backfillDirectory(p,id);fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.writeFileSync(path.join(dir,'proposal.xlsx'),bytes,{mode:0o400});fs.writeFileSync(path.join(dir,'original'+drawing.extension),drawing.buffer,{mode:0o400});
  const j={id,projectId:p.id,type:'source-backfill',nodeId:node.id,inputKey,sourceRevision:p.stepOne?.revision||0,inputHash:sourceInputHash(draft),status:'running',phase:'正在读取建议书和工艺流程图',createdAt:new Date().toISOString(),operations:[],files:[],sources:{proposalId:proposal.id,proposalSha256:proposal.sha256,drawingId:drawing.id,drawingSha256:drawing.sha256}};db.jobs.push(j);save();
  const controller=new AbortController(),run={controller,cancelAI};active.set(id,run);const started=Date.now(),timer=setTimeout(()=>{controller.abort();void cancelAI(id);},8*60*1000);timer.unref?.();const check=()=>{if(controller.signal.aborted||j.status!=='running')throw Error('资料回填已停止或超时');};const record=r=>{j.operations.push({...r,at:new Date().toISOString()});fs.appendFileSync(path.join(dir,'receipts.jsonl'),JSON.stringify(j.operations.at(-1))+'\n',{mode:0o600});save();};
  void(async()=>{try{
   const proposalData=await proposalFacts(bytes,node.type,{singleModule:draft.processRoutes.nodes.length===1});check();let dxf=drawing.buffer,nativeJobId=null;
   if(drawing.extension==='.dwg'){j.phase='正在回读上传的CAD原件';save();const native=await convert(path.join(dir,'original.dwg'),{requestId:id,signal:controller.signal,timeoutMs:180000});check();dxf=await native.download('drawing.dxf');nativeJobId=native.job.id;}
   fs.writeFileSync(path.join(dir,'drawing.dxf'),dxf,{mode:0o400});j.sources.dxfSha256=sourceHash(dxf);fs.writeFileSync(path.join(dir,'native-receipt.json'),JSON.stringify({jobId:nativeJobId,sourceSha256:drawing.sha256,dxfSha256:j.sources.dxfSha256}),{mode:0o400});record({operation:'native_source_readback',nativeJobId});
   const evidence=readDrawingEvidence(dxf);check();const views=evidence.views.filter(v=>eligibleSourceComponents(v).some(c=>c.tags.some(t=>/^[A-Z][1-9]/.test(t))||c.connectionProof?.owner!=='0'&&c.connectionProof));
   j.views=views.map(v=>({id:v.id,title:v.title,components:eligibleSourceComponents(v).length}));
   if(!views.length)throw Error('图纸未找到可核对的我方设备视图，保留待确认');
   const view=body.viewId?views.find(v=>v.id===body.viewId):views.length===1?views[0]:null;
   if(!view){j.status='needs-view';j.phase='图纸包含多个设备视图，请明确采用其中一个；不合并不同视图';save();return;}
   const facts=[...proposalData.facts,...drawingFacts(view,proposalData.targets)];fs.writeFileSync(path.join(dir,'source-evidence.json'),JSON.stringify({facts,view,warnings:evidence.warnings}),{mode:0o400});
   j.phase='舟知AI正在结合实操案例和准则核对字段、部件及规格';save();
   const matched=await matchSourcesWithAI({id,targets:proposalData.targets,facts,view,askAI,onReceipt:record,onAnswer:answer=>fs.writeFileSync(path.join(dir,'ai-matching.json'),JSON.stringify(answer),{mode:0o600}),cancelled:()=>controller.signal.aborted});check();
   const resultDraft=backfillDraft(draft,node.id,matched,view),result={id,rulesRevision:SOURCE_BACKFILL_REVISION,nodeId:node.id,moduleType:node.type,sources:j.sources,view,...resultDraft};
   fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(result),{mode:0o400});record({operation:'independent_source_counts',components:eligibleSourceComponents(view).length});
   j.status='completed';j.summary={fields:result.applied.length,components:eligibleSourceComponents(view).length,pending:result.pending.length+matched.issues.length};j.issues=[...matched.issues];j.phase='资料已核对；明确内容可填入，缺项保留待确认';
  }catch(e){if(j.status==='running'){j.status='failed';j.error=publicError(e.message);j.phase='资料回填未完成，原件已保留';fs.writeFileSync(path.join(dir,'failure.json'),JSON.stringify({message:e.message,code:e.code}),{mode:0o600});}}
  finally{clearTimeout(timer);active.delete(id);j.elapsedMs=Date.now()-started;j.completedAt=new Date().toISOString();save();}})();
  return clean(j);
 }
 app.post(base,async(req,res)=>res.json(await backfill(req.params.id,req.body||{})));
 function applyBackfill(projectId,jobId,body){
  const p=getProject(projectId),j=find(p,jobId);idle(p.id);if(j.status!=='completed')throw Error('请先完成资料核对');
  if(body?.expectedRevision!==(p.stepOne?.revision||0))throw Object.assign(Error('项目已在其他页面或电脑更新，请重新读取'),{status:409});
  const old=p.stepOneSourceBackfills?.[j.nodeId],current=normalizeStepOne(p.stepOne?.draft||{});
  if(old?.jobId===j.id&&old.appliedHash===sourceInputHash(current))return {revision:p.stepOne.revision,draft:current,sourceBackfillNodeIds:[j.nodeId],duplicate:true};
  if(sourceInputHash(current)!==j.inputHash)throw Object.assign(Error('核对期间项目参数已变化，请重新发起资料回填'),{status:409});
  const drawing=uploadedDrawingSource(p);if(drawing.sha256!==j.sources.drawingSha256||p.stepOneFiles?.uploads?.filter(f=>f.kind==='proposal').at(-1)?.sha256!==j.sources.proposalSha256)throw Object.assign(Error('来源文件已更新，请重新核对'),{status:409});
  const bytes=fs.readFileSync(path.join(backfillDirectory(p,j.id),'result.json')),result=JSON.parse(bytes),draft=normalizeStepOne(result.draft),from=p.stepOne?.revision||0;
  p.stepOne={...p.stepOne,revision:from+1,draft,updatedAt:new Date().toISOString()};p.stepOneSourceBackfills||={};p.stepOneSourceBackfills[j.nodeId]={jobId:j.id,resultHash:sourceHash(bytes),appliedHash:sourceInputHash(draft)};saveWorkspace();
  if(!currentSourceBackfill(p,draft,draft.processRoutes.nodes.find(n=>n.id===j.nodeId)))throw Error('已保存来源校验失败，请重新读取');
  return {revision:p.stepOne.revision,draft,confirmed:false,sourceBackfillNodeIds:[j.nodeId],summary:j.summary,pending:stepOneIssues(draft).length,issues:result.pending};
 }
 app.post(base+'/:jobId/apply',(req,res)=>res.json(applyBackfill(req.params.id,req.params.jobId,req.body)));
 return {backfill,applyBackfill};
}
