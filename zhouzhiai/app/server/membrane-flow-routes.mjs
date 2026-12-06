import {suctionRevision} from './membrane-suction-duty.mjs';
import {missingArrangementValues} from '../shared/membrane-case-workflow.mjs';
import {equipmentTagContext} from '../shared/membrane-equipment-tags.mjs';
import {designScaleForDrawing,projectDocumentIsCurrent,hasUploadedProcessDrawing} from './membrane-project-drawing.mjs';
import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';import multer from 'multer';
import {getProject,projectDir} from './store.mjs';import {fingerprint} from './membrane-bom-evidence.mjs';
import {readFlowSources} from './membrane-flow-plan.mjs';
import {planReferenceWithAI as planFlowWithAI,REFERENCE_REVISION as FLOW_REVISION,referenceRules,referencePrerequisiteIssues,referenceScopeIssues} from './membrane-flow-reference.mjs';
import {createReferenceDxf as createFlowDxf,verifyReferenceReadback as verifyFlowReadback,renderReferenceSvg as flowSvgFromReadback} from './membrane-flow-reference-cad.mjs';
import {submitCad} from './autocad/client.mjs';import {publicError} from './member-policy.mjs';
import {engineeringKey,normalizeStepOne} from '../shared/membrane-step-one.mjs';
import {engineeringGapText} from './membrane-flow-gaps.mjs';
import {auditEngineering} from './membrane-flow-engineering.mjs';
import {normalizeEngineeringInputs} from '../shared/membrane-flow-engineering.mjs';
const active=new Map();
export async function stopFlowDraft(id){const a=active.get(id);if(!a)return;a.controller.abort();await Promise.all(a.aiIds.map(a.cancelAI));}
export function installFlowDraft(app,{db,save,idle,askAI,cancelAI,convert=submitCad}){
 const base='/api/preview/projects/:id/flow-drafts',upload=multer({storage:multer.memoryStorage(),limits:{fileSize:30*1024*1024,files:2,fields:2,parts:4}}).fields([{name:'proposal',maxCount:1},{name:'scale',maxCount:1}]);
 const folder=(p,j)=>path.join(projectDir(p.id),'flow-drafts',j.id),get=(p,id)=>{const j=db.jobs.find(j=>j.id===id&&j.projectId===p.id&&j.type==='flow-draft');if(!j)throw Object.assign(Error('初稿记录不存在'),{status:404});return j;};
 const clean=j=>({id:j.id,status:j.status,phase:j.phase,inputIssues:j.inputIssues||[],createdAt:j.createdAt,completedAt:j.completedAt,elapsedMs:j.elapsedMs,error:j.error,primary:j.primary,sources:j.sources,engineeringInputs:j.engineeringInputs||{},engineeringAudit:j.engineeringAudit||null,operations:j.operations||[],files:['completed','needs-input'].includes(j.status)?(j.files||[]).map(({name,url,mediaType,sha256,size})=>({name,url,mediaType,sha256,size})):[]});
 for(const j of db.jobs.filter(j=>j.type==='flow-draft'&&['running','queued'].includes(j.status))){j.status='interrupted';j.error='服务重新启动，原件和中间记录已保留，需重新发起生成';}save();
 app.get(base,(req,res)=>{const p=getProject(req.params.id);res.json(db.jobs.filter(j=>j.projectId===p.id&&j.type==='flow-draft').map(clean));});
 app.get(base+'/:draftId',(req,res)=>{const p=getProject(req.params.id),j=get(p,req.params.draftId),f=path.join(folder(p,j),'report.json');res.set('Cache-Control','private, no-store');res.json({...clean(j),result:j.status==='completed'&&fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):null});});
 app.get(base+'/:draftId/files/:name',(req,res)=>{
  const p=getProject(req.params.id),j=get(p,req.params.draftId),f=['completed','needs-input'].includes(j.status)&&j.files?.find(f=>f.key===req.params.name);if(!f)throw Object.assign(Error('图纸尚未通过回读或文件不存在'),{status:404});const target=path.join(folder(p,j),f.key);if(fingerprint(fs.readFileSync(target))!==f.sha256)throw Error('图纸成果指纹变化，请重新生成');
  res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; sandbox",'Content-Type':f.mediaType});if(f.key==='preview.svg')res.sendFile(target);else res.download(target,f.name);
 });
 app.post(base+'/:draftId/cancel',async(req,res)=>{const p=getProject(req.params.id),j=get(p,req.params.draftId);if(j.status==='running'){j.status='cancelled';j.phase='已停止生成';j.completedAt=new Date().toISOString();save();await stopFlowDraft(j.id);}res.json(clean(j));});
 async function draw(idOfProject,body,files){
  const p=getProject(idOfProject);if(hasUploadedProcessDrawing(p))throw Object.assign(Error('本项目已上传工艺流程图，请直接核对部件与数量，不再生成流程图'),{status:409});const primary=body.primary||'scale',engineeringInputs=normalizeEngineeringInputs(typeof body.engineeringInputs==='string'?JSON.parse(body.engineeringInputs):body.engineeringInputs||{});let proposal=files?.proposal?.[0],scale=files?.scale?.[0],inputKeys=null,projectContext=null;
  if(body.proposalDocumentId||body.scaleDocumentId){
   if(proposal||scale||typeof body.proposalDocumentId!=='string'||typeof body.scaleDocumentId!=='string')throw Error('两表来源选择无效');
   if(!p.stepOne||p.stepOne.confirmedHash!==fingerprint(Buffer.from(engineeringKey(normalizeStepOne(p.stepOne.draft)))))throw Object.assign(Error('请先确认当前步骤一，再生成本项目流程图'),{status:409});
   const load=(id,kind)=>{const d=p.stepOneFiles?.exports?.find(d=>d.id===id&&d.kind===kind);if(!d)throw Object.assign(Error('本项目生成的两表不存在'),{status:404});if(!projectDocumentIsCurrent(p,d))throw Object.assign(Error('步骤一已修改，请重新生成两表再绘图'),{status:409});const buffer=fs.readFileSync(d.path);if(fingerprint(buffer)!==d.sha256)throw Error('生成的两表指纹变化');return{buffer,originalname:kind+'.xlsx',document:d};};
   proposal=load(body.proposalDocumentId,'proposal');scale=load(body.scaleDocumentId,'scale');if(proposal.document.nodeId!==scale.document.nodeId)throw Error('两表不是同一个工艺节点，不能混用');
   if (scale.document.costWriteback) {
    scale = load(designScaleForDrawing(p, scale.document).id, 'scale');
   }
   const d=p.stepOne?.draft,node=d?.processRoutes?.nodes?.find(n=>n.id===scale.document.nodeId);if(!d||!node)throw Error('步骤一工艺节点不存在');inputKeys=[...Object.entries(d.values||{}),...Object.entries(node.values||{}),...Object.entries({...node.review?.values,...missingArrangementValues(node)})].filter(([,v])=>typeof v==='string'&&v.trim()).map(([k])=>k);projectContext={tagContext:equipmentTagContext(d,node),designBasis:node.review?.values?.designBasis||null,nodeId:node.id,sourceRevision:p.stepOne.revision,source:'本项目已确认的步骤一'};
  }
  if(!proposal||!scale||![proposal,scale].every(f=>f.originalname.toLowerCase().endsWith('.xlsx')&&f.buffer.subarray(0,4).equals(Buffer.from([80,75,3,4])))||!['proposal','scale'].includes(primary))throw Error('请选择开发建议书、规模计算表 .xlsx 和主要绘图依据');
  const drawingRevision=Object.keys(engineeringInputs).some(k=>k.startsWith('npsh'))?FLOW_REVISION+'-'+suctionRevision:FLOW_REVISION;
  const inputKey=fingerprint(Buffer.from([drawingRevision,primary,fingerprint(proposal.buffer),fingerprint(scale.buffer),JSON.stringify(inputKeys?.toSorted()||null),JSON.stringify(projectContext),JSON.stringify(engineeringInputs)].join(':'))),prior=db.jobs.find(j=>j.projectId===p.id&&j.type==='flow-draft'&&j.inputKey===inputKey&&['running','completed','needs-input'].includes(j.status));if(prior)return {...clean(prior),duplicate:true};idle(p.id);
  if(db.jobs.filter(j=>j.projectId===p.id&&j.type==='flow-draft').length>=10)throw Error('本项目已保留10轮初稿，请另建项目继续');
  const j={id:'flow-draft-'+randomUUID(),type:'flow-draft',projectId:p.id,status:'running',phase:'正在读取两表技术参数',primary,inputKey,engineeringInputs,createdAt:new Date().toISOString(),sources:{proposal:{name:'开发建议书.xlsx',sha256:fingerprint(proposal.buffer)},scale:{name:'规模计算表.xlsx',sha256:fingerprint(scale.buffer)}},operations:[],files:[]};const dir=folder(p,j);fs.mkdirSync(dir,{recursive:true,mode:0o700});for(const[k,f]of [['proposal',proposal],['scale',scale]])fs.writeFileSync(path.join(dir,k+'.xlsx'),f.buffer,{flag:'wx',mode:0o400});db.jobs.push(j);save();
  const controller=new AbortController(),a={controller,aiIds:[],cancelAI};active.set(j.id,a);const started=Date.now(),timer=setTimeout(()=>{controller.abort();void Promise.all(a.aiIds.map(cancelAI));},10*60*1000);timer.unref?.();
  const check=()=>{if(controller.signal.aborted||j.status!=='running')throw Error('任务已停止或超过本轮时限');getProject(p.id);};
  const phase=s=>{check();j.phase=s;save();},write=(name,value)=>fs.writeFileSync(path.join(dir,name),typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value,null,2),{mode:0o600});
  const receipt=r=>{check();fs.appendFileSync(path.join(dir,'receipts.jsonl'),JSON.stringify(r)+'\n',{mode:0o600});if(r.operation!=='ai_plan_text'){j.operations.push({operation:r.operation,at:r.at});save();}};
  void(async()=>{try{
   const evidence=await readFlowSources(proposal.buffer,scale.buffer,primary,inputKeys,projectContext,{check});check();evidence.engineeringAudit=auditEngineering(evidence,engineeringInputs);j.engineeringAudit=evidence.engineeringAudit;write('engineering-audit.json',evidence.engineeringAudit);write('engineering-gaps.txt',engineeringGapText(evidence.engineeringAudit));receipt({operation:'engineering_conditions_check',at:new Date().toISOString(),counts:evidence.engineeringAudit.counts});write('evidence.json',evidence);
   const missing=[...referenceScopeIssues(evidence),...referencePrerequisiteIssues(evidence)];if(missing.length){j.inputIssues=missing;write('drawing-inputs.json',{issues:missing,AIstarted:false,CADstarted:false});receipt({operation:'drawing_input_preflight',at:new Date().toISOString(),missing:missing.map(x=>x.key)});}
   if(evidence.engineeringAudit.hasFailures||missing.length){j.files=[['engineering-audit.json','水力选型接口与联锁核对.json','application/json'],['engineering-gaps.txt','待确认分类与补充资料清单.txt','text/plain; charset=utf-8']].map(([key,name,mediaType])=>{const b=fs.readFileSync(path.join(dir,key));return{key,name,mediaType,sha256:fingerprint(b),size:b.length,url:base.replace(':id',p.id)+'/'+j.id+'/files/'+key};});if(missing.length){const bytes=fs.readFileSync(path.join(dir,'drawing-inputs.json'));j.files.push({key:'drawing-inputs.json',name:missing.some(x=>x.category==='capability')?'绘图适用范围与输入核对.json':'绘图输入待补充.json',mediaType:'application/json',sha256:fingerprint(bytes),size:bytes.length,url:base.replace(':id',p.id)+'/'+j.id+'/files/drawing-inputs.json'});}j.status='needs-input';j.phase=missing.length?missing.map(x=>x.message).join('；')+'；未启动AI或CAD':'已知条件存在不符合，修正后再绘图；未启动AI或CAD';save();return;}phase('舟知正在读取设计资料与工程核对');
   const plan=await planFlowWithAI({id:j.id+'-plan',evidence,askAI:(id,...args)=>{check();a.aiIds.push(id);return askAI(id,...args);},check,onPhase:()=>{},onReceipt:receipt});write('plan.json',plan);check();
   const cad=createFlowDxf(plan,evidence);verifyFlowReadback(cad.bytes,cad.manifest);write('input.dxf',cad.bytes);write('manifest.json',cad.manifest);phase('正在生成可编辑图纸');
   const first=await convert(path.join(dir,'input.dxf'),{requestId:j.id+'-create',timeoutMs:180000,signal:controller.signal,onDiagnostic:receipt});check();const dwg=await first.download('drawing.dwg');check();if(!/^AC10\d{2}$/.test(dwg.subarray(0,6).toString()))throw Error('生成的图纸格式未通过验证');write('drawing.dwg',dwg);receipt({operation:'native_cad_create',at:new Date().toISOString(),jobId:first.job.id,artifacts:first.job.result.artifacts});
   phase('正在重新打开已生成的DWG，回读核对设备、文字与连线');
   const second=await convert(path.join(dir,'drawing.dwg'),{requestId:j.id+'-readback',timeoutMs:180000,signal:controller.signal,onDiagnostic:receipt});check();const dxf=await second.download('drawing.dxf');check();const readback=verifyFlowReadback(dxf,cad.manifest);write('drawing.dxf',dxf);receipt({operation:'native_dwg_readback',at:new Date().toISOString(),jobId:second.job.id,...readback});write('native-inspection.json',second.inspection);
   for(const[k,source]of Object.entries(j.sources))if(fingerprint(fs.readFileSync(path.join(dir,k+'.xlsx')))!==source.sha256)throw Error('上传原件变化，停止交付');
   write('preview.svg',flowSvgFromReadback(dxf,cad.manifest.pages[0]));for(const[page,i]of cad.manifest.pages.map((p,i)=>[p,i]))write('page-'+(i+1)+'.svg',flowSvgFromReadback(dxf,page));
   const report={...plan,differences:evidence.differences,readback,evidence:{facts:evidence.facts,sourceObservations:evidence.sourceObservations,engineering:evidence.engineering,costRows:evidence.costRows},referenceRules:referenceRules.rules,sourceHashes:evidence.sourceHashes,scope:'工业物料卷式膜：批次、停机CIP、一组内循环、进料泵兼清洗方案初稿；未审签',elapsedMs:Date.now()-started};write('report.json',report);check();
   const outputs=[['drawing.dwg','工艺流程图初稿.dwg','application/acad'],['drawing.dxf','工艺流程图初稿.dxf','application/dxf'],['report.json','工艺流程图初稿_核对记录.json','application/json'],['engineering-audit.json','水力选型接口与联锁核对.json','application/json'],['engineering-gaps.txt','待确认分类与补充资料清单.txt','text/plain; charset=utf-8'],['preview.svg','工艺流程图初稿.svg','image/svg+xml']];
   j.files=outputs.map(([key,name,mediaType])=>{const b=fs.readFileSync(path.join(dir,key));return{key,name,mediaType,sha256:fingerprint(b),size:b.length,url:base.replace(':id',p.id)+'/'+j.id+'/files/'+key};});j.status='completed';j.phase='初稿与设计核对已生成，'+(evidence.engineeringAudit.counts.pending||0)+'项待确认，已列资料/能力分类及补充清单；不作执行图审签';
  }catch(e){if(j.status==='running'){j.status=controller.signal.aborted?'cancelled':'failed';j.error=publicError(e.message);j.phase='本轮未交付，原件和诊断记录已保留';write('failure.json',{message:publicError(e.message),issues:e.issues,at:new Date().toISOString()});}}
  finally{clearTimeout(timer);active.delete(j.id);j.elapsedMs=Date.now()-started;j.completedAt??=new Date().toISOString();save();}})();
  return clean(j);
 }
 app.post(base,upload,async(req,res)=>res.json(await draw(req.params.id,req.body,req.files)));
 return draw;
}
