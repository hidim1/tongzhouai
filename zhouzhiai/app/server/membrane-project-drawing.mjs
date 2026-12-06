import {SOURCE_BACKFILL_REVISION} from './membrane-source-backfill-evidence.mjs';
import {currentSourceBackfill,sourceBackfillReadback,retainedSourceAcceptance} from './membrane-source-backfill-store.mjs';
import {projectDocumentFingerprint} from './membrane-project-document-version.mjs';
import {buildProjectEquipment} from './membrane-project-equipment.mjs';
import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';import multer from 'multer';
import {verifyReferenceReadback} from './membrane-flow-reference-cad.mjs';
import {engineeringKey,normalizeStepOne} from '../shared/membrane-step-one.mjs';
import {getProject,projectDir} from './store.mjs';import {fingerprint,readDrawingEvidence} from './membrane-bom-evidence.mjs';
const directory=p=>path.join(projectDir(p.id),'step-one','process-drawings');
function records(p){const file=path.join(directory(p),'index.json');return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];}
const clean=(p,d)=>({id:d.id,name:d.name,size:d.size,sha256:d.sha256,createdAt:d.createdAt,source:'uploaded',url:`/api/preview/projects/${p.id}/process-drawing/${d.id}/original`});
const error=(message,status=409)=>Object.assign(Error(message),{status});
export function hasUploadedProcessDrawing(p){return records(p).length>0;}
export function uploadedDrawingSource(p,id){const list=records(p),d=id?list.find(d=>d.id===id):list.at(-1);if(!d)throw error('请先上传工艺流程图',400);if(d.id!==list.at(-1)?.id)throw error('工艺流程图已更新，请使用当前上传版本');const file=path.join(directory(p),d.id+d.extension);return{...d,path:file,buffer:checkedFile(file,d.sha256,d.name).buffer};}
function checkedFile(file,sha256,name){if(!fs.existsSync(file))throw error('已关联文件不存在，请重新上传或生成');const buffer=fs.readFileSync(file);if(fingerprint(buffer)!==sha256)throw error('已关联文件指纹变化，请重新上传或生成');return{buffer,originalname:name,size:buffer.length};}
// A prior pressure-zone or instrument rule may change the export without changing
// the user's inputs. Only the active, hash-verified adoption and its exact
// source may retain that old fingerprint. Never revive an unadopted draft.
function retainedExportPair(files,nodeId,previous){
 const accepted=files?.exports?.find(doc=>doc.id===files.activeScaleDocumentId);
 if(!accepted?.costWriteback?.listHash||accepted.kind!=='scale'||accepted.nodeId!==nodeId||!previous.has(accepted.fingerprint))return [];
 const root=files.exports.find(doc=>doc.kind==='scale'&&!doc.costWriteback&&doc.nodeId===nodeId&&
  doc.fingerprint===accepted.fingerprint&&doc.sha256===accepted.costWriteback.rootScaleSha256);
 if(!root)return [];
 const pair=[accepted,root];
 if(!pair.every(doc=>fingerprint(fs.readFileSync(doc.path))===doc.sha256))return [];
 return pair;
}
export function projectDocumentIsCurrent(p,d,expected=new Map()){
 if(!d||!['proposal','scale'].includes(d.kind))return false;
 // Legacy records without a fingerprint cannot be reused across revisions.
 if(!d.fingerprint)return d.sourceRevision===(p.stepOne?.revision||0);
 if(d.kind==='scale'&&p.stepOneSourceBackfills?.[d.nodeId]&&d.sourceRevision===p.stepOne?.revision){
  const draft=normalizeStepOne(p.stepOne.draft),node=draft.processRoutes.nodes.find(n=>n.id===d.nodeId);
  const prior=retainedSourceAcceptance(p,currentSourceBackfill(p,draft,node),SOURCE_BACKFILL_REVISION);
  if(prior&&(prior.accepted.id===d.id||prior.root.id===d.id))return true;
 }
 const key=d.kind+':'+d.nodeId;
 try{if(!expected.has(key)){
  const draft=normalizeStepOne(p.stepOne.draft),count=Number(draft.values.F5)||draft.processRoutes.nodes.length,node=draft.processRoutes.nodes.slice(0,count).find(n=>n.id===d.nodeId&&n.type);if(!node)return false;
  const templateHash=fingerprint(fs.readFileSync(new URL('./templates/membrane-step-one/'+d.kind+'.xlsx',import.meta.url))),compatibility={},ledger=buildProjectEquipment(draft,node,p.projectEquipmentPricing,currentSourceBackfill(p,draft,node),compatibility),requests=draft.processRoutes.nodes.filter(n=>n.type).length===1?[node.id,null]:[node.id];
  const fingerprints=(equipment,priorInstrumentFormat=false,priorBagFormat=false)=>new Set(requests.map(nodeId=>projectDocumentFingerprint({kind:d.kind,draft,templateHash,nodeId,ledger:equipment,priorInstrumentFormat,priorBagFormat})));
  expected.set(key,fingerprints(ledger));
  if(d.kind==='scale'){
   const previous=new Set([...fingerprints(ledger,false,true),...fingerprints(ledger,true,true)]);
   for(const oldId of [compatibility.priorSelectionId,compatibility.priorDutyId,compatibility.priorCommonId,compatibility.priorScopeId].filter(Boolean)){
    const prior={...ledger,id:oldId};
    for(const hash of [...fingerprints(prior),...fingerprints(prior,false,true),...fingerprints(prior,true,true)])previous.add(hash);
   }
   if(compatibility.previousId)for(const hash of fingerprints({...ledger,id:compatibility.previousId},true,true))previous.add(hash);
   for(const hash of expected.get(key))previous.delete(hash);
   try{if(previous.size)expected.set('retained:'+key,retainedExportPair(p.stepOneFiles,d.nodeId,previous));}
   catch{ /* An unreadable historical pair cannot invalidate a fresh export. */ }
  }
 }return expected.get(key).has(d.fingerprint)||(expected.get('retained:'+key)||[]).some(x=>x.id===d.id&&x.fingerprint===d.fingerprint&&x.sha256===d.sha256&&x.path===d.path);}catch{return false;}
}
// Cost confirmation revises the purchased list. Generated CAD keeps the design
// identity of the immutable scale export from which that list was derived.
export function designScaleForDrawing(project, scale) {
 if (!scale.costWriteback) return scale;
 const root = project.stepOneFiles?.exports?.find(doc =>
  doc.kind === 'scale' && !doc.costWriteback && doc.nodeId === scale.nodeId &&
  doc.fingerprint === scale.fingerprint && doc.sha256 === scale.costWriteback.rootScaleSha256);
 if (!root || !projectDocumentIsCurrent(project, root)) {
  throw error('已确认清单对应的原设计规模表缺失或已过期，请重新核对来源');
 }
 return root;
}
export function currentScaleDocument(p){
 const documents=p.stepOneFiles?.exports?.filter(d=>d.kind==='scale')||[],active=p.stepOneFiles?.activeNodeId,nodes=p.stepOne?.draft?.processRoutes?.nodes||[],count=Number(p.stepOne?.draft?.values?.F5)||nodes.length,expected=new Map();
 const selected=active&&nodes.slice(0,count).some(n=>n.id===active&&n.type)?documents.filter(d=>d.nodeId===active):documents;
 const current=selected.filter(d=>projectDocumentIsCurrent(p,d,expected));return current.find(d=>d.id===p.stepOneFiles?.activeScaleDocumentId)||current.at(-1)||null;
}

export function uploadedDrawingId(p){return records(p).at(-1)?.id||null;}
export function projectDrawingState(p,db){const uploads=records(p),latest=uploads.at(-1),scale=currentScaleDocument(p),generated=scale?db.jobs.filter(j=>j.projectId===p.id&&j.type==='flow-draft'&&j.status==='completed'&&[scale.sha256,scale.costWriteback?.rootScaleSha256].includes(j.sources?.scale?.sha256)&&j.files?.some(f=>f.key==='drawing.dwg')).at(-1):null;return{projectRevision:p.stepOne?.revision||0,uploaded:!!latest,uploads:uploads.map(d=>clean(p,d)),drawing:latest?clean(p,latest):generated?{id:generated.id,flowDraftId:generated.id,source:'generated',name:'工艺流程图初稿.dwg',sha256:generated.files.find(f=>f.key==='drawing.dwg').sha256}:null,scale:scale?{id:scale.id,name:'规模计算表.xlsx',sourceRevision:scale.sourceRevision,nodeId:scale.nodeId,sha256:scale.sha256,acceptedFromSha256:scale.costWriteback?.rootScaleSha256||null}:null};}
// Reuse only the actual native reopen output of this exact generated DWG.
// Uploaded drawings and legacy jobs without a complete receipt keep the normal
// native conversion path; an advertised file with a bad hash never falls back.
function verifiedFlowReadback(p,j,dwg){
 const dx=j.files?.find(f=>f.key==='drawing.dxf'),rp=j.files?.find(f=>f.key==='report.json');if(!dx||!rp)return null;
 const dir=path.join(projectDir(p.id),'flow-drafts',j.id),report=JSON.parse(checkedFile(path.join(dir,rp.key),rp.sha256,rp.name).buffer);
 if(!report.readback?.passed)return null;
 const dxf=checkedFile(path.join(dir,dx.key),dx.sha256,dx.name).buffer;
 if(report.readback.dxfSha256!==dx.sha256||report.sourceHashes?.scale!==j.sources.scale.sha256||report.sourceHashes?.proposal!==j.sources.proposal?.sha256)throw error('已生成图纸的回读版本不一致，请重新生成');
 const file=path.join(dir,'receipts.jsonl');if(!fs.existsSync(file))return null;
 const receipts=fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)),create=receipts.find(r=>r.operation==='native_cad_create'),read=receipts.find(r=>r.operation==='native_dwg_readback');
 if(!create||!read)return null;
 if(create.artifacts?.['drawing.dwg']?.sha256!==fingerprint(dwg.buffer)||!read.passed||read.dxfSha256!==dx.sha256||!/^cad-[a-f0-9-]{36}$/.test(read.jobId||''))throw error('已生成图纸的本机回读来源不一致，请重新生成');
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')),check=verifyReferenceReadback(dxf,manifest);
 if(!check.passed||check.dxfSha256!==dx.sha256)throw error('已生成图纸回读核对失败，请重新生成');
 return{buffer:dxf,flowDraftId:j.id,nativeJobId:read.jobId,originalDwgSha256:fingerprint(dwg.buffer),dxfSha256:dx.sha256,verified:check};
}
export function resolveProjectBomFiles(p,db,body){const sourceDraft=normalizeStepOne(p.stepOne?.draft||{}),sourceDocument=p.stepOneFiles?.exports?.find(d=>d.id===body.scaleDocumentId),sourceNode=sourceDraft.processRoutes.nodes.find(n=>n.id===sourceDocument?.nodeId),reconstruction=sourceNode?currentSourceBackfill(p,sourceDraft,sourceNode):null;if(!reconstruction&&(!p.stepOne||p.stepOne.confirmedHash!==fingerprint(Buffer.from(engineeringKey(sourceDraft)))))throw error('步骤一已修改，请先保存并确认');if(typeof body.scaleDocumentId!=='string')throw error('请先在步骤一生成规模计算表');const scale=p.stepOneFiles?.exports?.find(d=>d.id===body.scaleDocumentId&&d.kind==='scale');if(!scale)throw error('本项目规模计算表不存在',404);if(!projectDocumentIsCurrent(p,scale))throw error('步骤一已修改，请重新确认并生成规模计算表');const sources={scale:checkedFile(scale.path,scale.sha256,'规模计算表.xlsx')};
 const uploaded=records(p).at(-1);
 if(uploaded){if(body.drawingDocumentId!==uploaded.id||body.flowDraftId)throw error('本项目已上传流程图，请使用步骤一当前上传的图纸');sources.drawing=checkedFile(path.join(directory(p),uploaded.id+uploaded.extension),uploaded.sha256,uploaded.name);if(reconstruction&&uploaded.sha256===reconstruction.sources.drawingSha256&&uploaded.extension==='.dwg')sources.drawing.nativeReadback=sourceBackfillReadback(p,reconstruction);}
 else {if(body.drawingDocumentId||typeof body.flowDraftId!=='string')throw error('请先上传或生成工艺流程图');const j=db.jobs.find(j=>j.id===body.flowDraftId&&j.projectId===p.id&&j.type==='flow-draft'&&j.status==='completed'),f=j?.files?.find(f=>f.key==='drawing.dwg');if(!f)throw error('本项目已完成的工艺流程图不存在',404);if(![scale.sha256,scale.costWriteback?.rootScaleSha256].includes(j.sources.scale.sha256))throw error('流程图与当前规模表版本不一致，请重新生成流程图');sources.drawing=checkedFile(path.join(projectDir(p.id),'flow-drafts',j.id,f.key),f.sha256,f.name);sources.drawing.nativeReadback=verifiedFlowReadback(p,j,sources.drawing);
  if (scale.costWriteback && j.sources.scale.sha256 === scale.costWriteback.rootScaleSha256) {
   const root = designScaleForDrawing(p, scale);
   sources.scale.designBuffer = checkedFile(root.path, root.sha256, root.name).buffer;
  }
 }
 return sources;
}
export function installProjectDrawing(app,{db,idle}){const base='/api/preview/projects/:id/process-drawing',upload=multer({storage:multer.memoryStorage(),limits:{fileSize:30*1024*1024,files:1,fields:0,parts:1}}).single('file');
 app.get(base,(req,res)=>{const p=getProject(req.params.id);res.set('Cache-Control','private, no-store');res.json(projectDrawingState(p,db));});
 app.post(base,upload,(req,res)=>{const p=getProject(req.params.id);idle(p.id);const f=req.file,extension=path.extname(f?.originalname||'').toLowerCase();if(!f||!['.dwg','.dxf'].includes(extension))throw error('请上传 DWG 或 DXF 格式工艺流程图',400);if(extension==='.dwg'){if(!/^AC10\d{2}$/.test(f.buffer.subarray(0,6).toString()))throw error('DWG文件格式无效',400);}else readDrawingEvidence(f.buffer);
  const list=records(p),sha256=fingerprint(f.buffer),prior=list.find(d=>d.sha256===sha256);if(prior&&prior===list.at(-1))return res.json({...projectDrawingState(p,db),duplicate:true});if(list.length>=30)throw error('本项目已保留30版流程图，请另建项目管理后续版本');
  let name=f.originalname;const decoded=Buffer.from(name,'latin1').toString('utf8');if(!decoded.includes('\ufffd'))name=decoded;name=path.basename(name).replace(/[\x00-\x1f\x7f]/g,'').slice(0,180);const d={id:'process-drawing-'+randomUUID(),name,extension,sha256,size:f.buffer.length,createdAt:new Date().toISOString()};const folder=directory(p);fs.mkdirSync(folder,{recursive:true,mode:0o700});fs.writeFileSync(path.join(folder,d.id+extension),f.buffer,{flag:'wx',mode:0o400});list.push(d);const index=path.join(folder,'index.json');fs.writeFileSync(index+'.tmp',JSON.stringify(list),{mode:0o600});fs.renameSync(index+'.tmp',index);res.json({...projectDrawingState(p,db),duplicate:false});
 });
 app.get(base+'/:drawingId/original',(req,res)=>{const p=getProject(req.params.id),d=records(p).find(d=>d.id===req.params.drawingId);if(!d)throw error('流程图不存在',404);const file=path.join(directory(p),d.id+d.extension);checkedFile(file,d.sha256,d.name);res.set('Cache-Control','private, no-store');res.download(file,d.name);});
}
