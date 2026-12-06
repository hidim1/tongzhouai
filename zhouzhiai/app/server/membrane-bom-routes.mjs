import {DATA} from './config.mjs';
import {pairedPumpProof} from './membrane-drawing-pump-proof.mjs';
const pumpProofFor=sha=>pairedPumpProof(process.env.ZHOUZHI_KNOWLEDGE_DATA||DATA,sha);
import {isExternalDrawing} from './membrane-external-drawing.mjs';
import {validateDetailChanges,updateManualDetails} from './membrane-bom-details.mjs';
import {startCostWriteback,publicCostWriteback,costWritebackVersion} from './membrane-cost-writeback.mjs';
import {quantityVersions,validateManualQuantity,updateManualQuantity} from './membrane-bom-quantities.mjs';
import {assertPipingCoverage} from '../shared/membrane-piping-coverage.mjs';
import {installProjectDrawing,resolveProjectBomFiles,projectDrawingState} from './membrane-project-drawing.mjs';
import {versionFromBomAudit} from './membrane-bom-version.mjs';
import {pendingChecklist} from './membrane-bom-gap-review.mjs';
import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';import multer from 'multer';
import {getProject,projectDir} from './store.mjs';
import {readScaleEvidence,readDrawingEvidence,fingerprint} from './membrane-bom-evidence.mjs';
import {auditWithAI,presentBomResult,BOM_AUDIT_REVISION} from './membrane-bom-audit.mjs';import {submitCad} from './autocad/client.mjs';import {publicError} from './member-policy.mjs';
export function adoptionResult(p,j,db){
  const dir=(project,id)=>path.join(projectDir(project.id),'bom-audits',id);
  if(j.status!=='completed')throw Error('请先完成部件与数量核对');
  const currentDrawing=projectDrawingState(p,db);if(currentDrawing.uploaded&&currentDrawing.drawing.sha256!==j.sources.drawing.sha256)throw Object.assign(Error('步骤一工艺流程图已更新，请重新核对后采用清单'),{status:409});if(j.linkedProjectSources)resolveProjectBomFiles(p,db,j.linkedProjectSources);
  const file=path.join(dir(p,j.id),'result.json');if(!fs.existsSync(file))throw Error('核对结果尚未完整保存');
  if(fingerprint(fs.readFileSync(path.join(dir(p,j.id),'scale.xlsx')))!==j.sources.scale.sha256||fingerprint(fs.readFileSync(path.join(dir(p,j.id),'source'+path.extname(j.sources.drawing.name))))!==j.sources.drawing.sha256)throw Error('来源文件已变化，不能采用旧核对结果');
  const result=JSON.parse(fs.readFileSync(file,'utf8')),dxf=path.join(dir(p,j.id),'drawing.dxf'),reused=j.operations?.some(r=>['verified-generated-flow-readback','verified-source-backfill-readback'].includes(r.source));if(reused&&!fs.existsSync(dxf)||fs.existsSync(dxf)&&result.sourceHashes?.drawing&&fingerprint(fs.readFileSync(dxf))!==result.sourceHashes.drawing)throw Error('核对所用回读图纸已变化，不能采用旧结果');
  if(j.pumpProofRevision&&pumpProofFor(j.sources.drawing.sha256)?.revision!==j.pumpProofRevision)throw Object.assign(Error('配套图纸核对依据已变化，请重新核对后采用'),{status:409});
  if(result.projectEquipment)assertPipingCoverage(result.projectEquipment);
  for(const view of result.views||[])if(view.projectEquipment)assertPipingCoverage(view.projectEquipment);
  return result;
}

export function bomAuditSourceKey(scale,drawing,source={}){const binding=['scaleDocumentId','drawingDocumentId','flowDraftId'].map(k=>typeof source[k]==='string'?source[k]:null);return fingerprint(Buffer.concat([Buffer.from(BOM_AUDIT_REVISION+(source.flowDraftId?'':'-external-v3')),Buffer.from(fingerprint(scale)),Buffer.from(fingerprint(drawing)),Buffer.from(JSON.stringify(binding))]));}
const active=new Map();
export async function stopBomAudit(id){const a=active.get(id);if(!a)return;a.controller.abort();await Promise.all(a.aiIds.map(i=>a.cancelAI(i)));}
export function installBomAudit(app,{db,save,idle,askAI,cancelAI,convert=submitCad}){
 installProjectDrawing(app,{db,idle});
 const base='/api/preview/projects/:id/bom-audits',upload=multer({storage:multer.memoryStorage(),limits:{fileSize:30*1024*1024,files:2,fields:1,parts:3}}).fields([{name:'scale',maxCount:1},{name:'drawing',maxCount:1}]);
 const dir=(p,id)=>path.join(projectDir(p.id),'bom-audits',id),get=(p,id)=>{const j=db.jobs.find(j=>j.id===id&&j.projectId===p.id&&j.type==='bom-audit');if(!j)throw Object.assign(Error('核对记录不存在'),{status:404});return j;};
 const clean=j=>({id:j.id,status:j.status,phase:j.phase,createdAt:j.createdAt,completedAt:j.completedAt,error:j.error,elapsedMs:j.elapsedMs,sources:j.sources,completedViews:j.completedViews||[],operations:j.operations||[],linkedProjectSources:j.linkedProjectSources||null});
 // An interrupted run is visible and explicitly retryable; never replay AI work on restart.
 for(const j of db.jobs.filter(j=>['bom-audit','cost-writeback'].includes(j.type)&&['running','queued'].includes(j.status))){j.status='interrupted';j.error='服务重新启动，已保留来源和已完成视图，请重新发起核对';}save();
 app.get(base,(req,res)=>{const p=getProject(req.params.id);res.json(db.jobs.filter(j=>j.projectId===p.id&&j.type==='bom-audit').map(clean));});
 app.get(base+'/:auditId',(req,res)=>{const p=getProject(req.params.id),j=get(p,req.params.auditId),file=path.join(dir(p,j.id),'result.json');res.set('Cache-Control','private, no-store');res.json({...clean(j),quantityVersions:quantityVersions(db.versions||[],j.id),result:fs.existsSync(file)?presentBomResult(JSON.parse(fs.readFileSync(file,'utf8'))):null});});
 app.get(base+'/:auditId/pending.txt',(req,res)=>{const p=getProject(req.params.id),j=get(p,req.params.auditId),file=path.join(dir(p,j.id),'result.json');if(j.status!=='completed'||!fs.existsSync(file))throw Error('请先完成本次核对');if(req.query.viewId!==undefined&&(typeof req.query.viewId!=='string'||req.query.viewId.length>100))throw Error('视图编号无效');const text=pendingChecklist(presentBomResult(JSON.parse(fs.readFileSync(file,'utf8'))),req.query.viewId);res.set('Cache-Control','private, no-store');res.attachment('部件待确认资料清单.txt');res.type('text/plain; charset=utf-8').send('\ufeff'+text);});
 const draftVersion=(p,j,result,viewId)=>{
  const prior=db.versions.find(v=>v.projectId===p.id&&v.bomAudit?.auditId===j.id&&v.bomAudit?.viewId===viewId);
  return {version:prior||versionFromBomAudit({project:p,audit:j,result,viewId,index:db.versions.filter(v=>v.projectId===p.id).length+1}),prior};
 };
 app.get(base+'/:auditId/writebacks/:jobId',(req,res)=>{const p=getProject(req.params.id);get(p,req.params.auditId);const j=db.jobs.find(j=>j.id===req.params.jobId&&j.projectId===p.id&&j.auditId===req.params.auditId&&j.type==='cost-writeback');if(!j)throw Object.assign(Error('成本表回填记录不存在'),{status:404});res.json(costWritebackVersion(j,db));});
 app.post(base+'/:auditId/adopt',(req,res)=>{
  const p=getProject(req.params.id),j=get(p,req.params.auditId);idle(p.id);
  if(typeof req.body?.viewId!=='string'||Object.keys(req.body).some(k=>!['viewId','quantityRevision','workflowBrief'].includes(k)))throw Error('请选择本次采用的图纸视图');
  const {version,prior}=draftVersion(p,j,adoptionResult(p,j,db),req.body.viewId);
  if(req.body.quantityRevision!==undefined&&req.body.quantityRevision!==(version.revision||0))throw Object.assign(Error('清单已在其他页面更新，请重新核对后确认'),{status:409});
  const run=db.membraneRuns?.[p.id];
  if(run?.status==='checklist'&&run.auditId===j.id){
   if(run.viewId&&run.viewId!==req.body.viewId)throw Error('请采用本次全流程选定视图的清单');
   if(req.body.workflowBrief!==undefined){
    if(typeof req.body.workflowBrief!=='string'||req.body.workflowBrief.length>4000)throw Error('投标材料补充要求格式错误');
    run.brief=req.body.workflowBrief;save();
   }
  }
  if(j.linkedProjectSources?.scaleDocumentId)return res.json(startCostWriteback({p,audit:j,version,prior,db,save,askAI,cancelAI,validateSources:()=>adoptionResult(p,j,db)}));
  version.bomAudit.quantityAcceptance={at:new Date().toISOString(),revision:version.revision||0};
  if(!prior)db.versions.push(version);save();res.json({...version,...(prior?{duplicate:true}:{})});
 });
 app.put(base+'/:auditId/details',(req,res)=>{
  const p=getProject(req.params.id),j=get(p,req.params.auditId);idle(p.id);const body=req.body;
  if(!body||Object.keys(body).some(k=>!['viewId','rowId','changes','revision'].includes(k))||typeof body.viewId!=='string'||typeof body.rowId!=='string')throw Error('规格或材质修改格式无效');
  validateDetailChanges(body.changes);
  const {version,prior}=draftVersion(p,j,adoptionResult(p,j,db),body.viewId);
  updateManualDetails(version,body);if(!prior)db.versions.push(version);save();res.json({quantityVersions:quantityVersions(db.versions,j.id)});
 });
 app.put(base+'/:auditId/quantities',(req,res)=>{
  const p=getProject(req.params.id),j=get(p,req.params.auditId);idle(p.id);const body=req.body;
  if(!body||Object.keys(body).some(k=>!['viewId','rowId','quantity','revision'].includes(k))||typeof body.viewId!=='string'||typeof body.rowId!=='string')throw Error('数量修改格式无效');
  validateManualQuantity(body.quantity);
  const {version,prior}=draftVersion(p,j,adoptionResult(p,j,db),body.viewId);
  updateManualQuantity(version,body);if(!prior)db.versions.push(version);save();res.json({quantityVersions:quantityVersions(db.versions,j.id)});
 });
 app.post(base+'/:auditId/cancel',async(req,res)=>{const p=getProject(req.params.id),j=get(p,req.params.auditId);if(j.status==='running'){j.status='cancelled';j.phase='已停止核对';j.completedAt=new Date().toISOString();save();await stopBomAudit(j.id);}res.json(clean(j));});
 async function audit(idOfProject,body,files){
  const p=getProject(idOfProject);let scale=files?.scale?.[0],drawing=files?.drawing?.[0];if(body?.scaleDocumentId||body?.drawingDocumentId||body?.flowDraftId){if(scale||drawing)throw Error('不能混用项目关联文件与临时上传');({scale,drawing}=resolveProjectBomFiles(p,db,body));}if(!scale||!drawing||!scale.originalname.toLowerCase().endsWith('.xlsx')||!/^\.(dwg|dxf)$/.test(path.extname(drawing.originalname).toLowerCase()))throw Error('请同时选择规模计算表 .xlsx 和工艺流程图 .dwg / .dxf');
  if(scale.buffer.subarray(0,2).toString()!=='PK'||path.extname(drawing.originalname).toLowerCase()==='.dwg'&&!/^AC10\d{2}$/.test(drawing.buffer.subarray(0,6).toString()))throw Error('文件格式与扩展名不符，请使用可读取的原文件');
  const pumpProof=!body?.flowDraftId&&!drawing.nativeReadback&&/\.dwg$/i.test(drawing.originalname)?pumpProofFor(fingerprint(drawing.buffer)):null;
  const originalKey=bomAuditSourceKey(scale.buffer,drawing.buffer,body);
  const key=pumpProof?fingerprint(Buffer.from(originalKey+'-paired-roles-v2-'+pumpProof.revision)):originalKey,prior=db.jobs.find(j=>j.type==='bom-audit'&&j.projectId===p.id&&j.inputKey===key&&['running','completed'].includes(j.status));if(prior)return {...clean(prior),duplicate:true};
  idle(p.id);if(db.jobs.filter(j=>j.projectId===p.id&&j.type==='bom-audit').length>=20)throw Error('本项目已保留20轮来源，请另建项目继续核对');
  const id='bom-audit-'+randomUUID(),folder=dir(p,id);fs.mkdirSync(folder,{recursive:true,mode:0o700});const extension=path.extname(drawing.originalname).toLowerCase(),drawingFile=path.join(folder,'source'+extension),scaleFile=path.join(folder,'scale.xlsx');fs.writeFileSync(scaleFile,scale.buffer,{flag:'wx',mode:0o400});fs.writeFileSync(drawingFile,drawing.buffer,{flag:'wx',mode:0o400});
  const j={id,projectId:p.id,type:'bom-audit',inputKey:key,status:'running',createdAt:new Date().toISOString(),phase:'正在读取规模表与成本表',linkedProjectSources:body?.scaleDocumentId?{scaleDocumentId:body.scaleDocumentId,...(body.drawingDocumentId?{drawingDocumentId:body.drawingDocumentId}:{flowDraftId:body.flowDraftId})}:null,files:[],sources:{scale:{name:'规模计算表.xlsx',sha256:fingerprint(scale.buffer),size:scale.size},drawing:{name:'工艺流程图'+extension,sha256:fingerprint(drawing.buffer),size:drawing.size}},operations:[],completedViews:[]};db.jobs.push(j);save();
  const controller=new AbortController(),a={controller,aiIds:[],cancelAI};active.set(id,a);const started=Date.now(),timer=setTimeout(()=>{controller.abort();void Promise.all(a.aiIds.map(cancelAI));},12*60*1000);timer.unref?.();const check=()=>{if(controller.signal.aborted||j.status!=='running')throw Error('任务已停止或超过核对时限');};
  void(async()=>{try{
   const scaleEvidence=await readScaleEvidence(scale.buffer);
   if (scale.designBuffer) {
    const design = await readScaleEvidence(scale.designBuffer);
    if (!design.projectEquipment?.id || !scaleEvidence.projectEquipment?.confirmedList) throw Error('无法核验已确认清单与原设计明细的关联');
    scaleEvidence.drawingLedgerId = design.projectEquipment.id;
   }
   check();j.phase='正在读取流程图实体与位号';save();let dxf=drawing.buffer;
   if(extension==='.dwg'&&drawing.nativeReadback){const proof=drawing.nativeReadback;check();if(fingerprint(drawing.buffer)!==proof.originalDwgSha256||fingerprint(proof.buffer)!==proof.dxfSha256)throw Error('已验证回读来源指纹变化');dxf=proof.buffer;fs.writeFileSync(path.join(folder,'drawing.dxf'),dxf,{flag:'wx',mode:0o400});const receipt={source:proof.source||'verified-generated-flow-readback',flowDraftId:proof.flowDraftId,jobId:proof.nativeJobId,status:'completed',sourceSha256:proof.originalDwgSha256,dxfSha256:proof.dxfSha256,newNativeJob:false,readback:proof.verified};fs.writeFileSync(path.join(folder,'cad-receipt.json'),JSON.stringify(receipt),{mode:0o600});j.operations.push({operation:'drawing_read',at:new Date().toISOString(),source:receipt.source,nativeJobId:proof.nativeJobId,newNativeJob:false});save();}
   else if(extension==='.dwg'){const result=await convert(drawingFile,{requestId:id,signal:controller.signal,timeoutMs:180000});check();dxf=await result.download('drawing.dxf');fs.writeFileSync(path.join(folder,'drawing.dxf'),dxf,{flag:'wx',mode:0o400});fs.writeFileSync(path.join(folder,'cad-receipt.json'),JSON.stringify({jobId:result.job.id,status:result.job.status,sourceSha256:j.sources.drawing.sha256,dxfSha256:fingerprint(dxf),artifacts:result.job.result.artifacts}),{mode:0o600});j.operations.push({operation:'drawing_read',at:new Date().toISOString(),entities:result.inspection.stats});save();}
   const evidence=readDrawingEvidence(dxf);check();
   scaleEvidence.externalDrawing=!body?.flowDraftId&&!drawing.nativeReadback&&isExternalDrawing(scaleEvidence,evidence,dxf);
   if((scaleEvidence.externalDrawing||!scaleEvidence.projectEquipment)&&pumpProof){
    scaleEvidence.originalDrawingHash=j.sources.drawing.sha256;
    scaleEvidence.pumpProof=pumpProof;
   }
   if(scaleEvidence.externalDrawing||scaleEvidence.pumpProof)scaleEvidence.repeatedFrameTitles=evidence.views.map(v=>v.title).filter((t,i,a)=>a.indexOf(t)!==i);
   if(evidence.views.length>8)throw Error('流程图视图超过8个，请按装置拆分核对');fs.writeFileSync(path.join(folder,'evidence.json'),JSON.stringify({scale:scaleEvidence,drawing:evidence},null,2),{mode:0o600});
   const result=await auditWithAI({id,generated:Boolean(body?.flowDraftId && !body?.drawingDocumentId),scale:scaleEvidence,drawing:evidence,askAI:(aiId,...args)=>{check();a.aiIds.push(aiId);return askAI(aiId,...args);},cancelled:()=>controller.signal.aborted||j.status!=='running',onPhase:phase=>{if(j.status==='running'){j.phase=phase;save();}},onReceipt:r=>{fs.appendFileSync(path.join(folder,'receipts.jsonl'),JSON.stringify(r)+'\n',{mode:0o600});j.operations.push({operation:r.operation,at:r.at});save();},onView:view=>{check();fs.writeFileSync(path.join(folder,view.viewId+'.json'),JSON.stringify(view,null,2),{mode:0o600});j.completedViews.push({id:view.viewId,title:view.title});save();}});check();
   if(fingerprint(fs.readFileSync(scaleFile))!==j.sources.scale.sha256||fingerprint(fs.readFileSync(drawingFile))!==j.sources.drawing.sha256)throw Error('来源文件指纹变化，不能交付');
   if(result.views.some(v=>v.rows.some(r=>(r.pumpMatch||r.valveMatch||r.filterMatch)&&r.quantity!=null))){
    if(!pumpProof||pumpProofFor(j.sources.drawing.sha256)?.revision!==pumpProof.revision)throw Error('配套图纸核对依据已变化，请重新核对');
    j.pumpProofRevision=pumpProof.revision;
   }
   result.sourceHashes.originalDrawing=j.sources.drawing.sha256;fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify(result,null,2),{flag:'wx',mode:0o600});j.status='completed';j.phase='已逐视图核对，待确认生效版本和供货范围';
  }catch(e){if(j.status==='running'){j.status='failed';j.error=publicError(e.message);j.phase='核对未完成，来源与已完成视图已保留';fs.writeFileSync(path.join(folder,'failure.json'),JSON.stringify({code:e.code||'BOM_AUDIT_FAILED',message:publicError(e.message),at:new Date().toISOString()}),{mode:0o600});}}
  finally{clearTimeout(timer);active.delete(id);j.elapsedMs=Date.now()-started;j.completedAt??=new Date().toISOString();save();}})();
  return clean(j);
 }
 app.post(base,upload,async(req,res)=>res.json(await audit(req.params.id,req.body,req.files)));
 return audit;
}
