import {inactiveLoopSelection} from './membrane-review-inputs.mjs';
import {declaredDuplexGrade,needsDuplexGrade} from '../shared/membrane-duplex-grade.mjs';
import {projectDocumentIsCurrent} from './membrane-project-drawing.mjs';
import {currentSourceBackfill} from './membrane-source-backfill-store.mjs';
import {projectDocumentFingerprint} from './membrane-project-document-version.mjs';
import fs from 'node:fs';import path from 'node:path';import {createHash,randomUUID} from 'node:crypto';import multer from 'multer';
import {getProject,projectDir,save as saveWorkspace} from './store.mjs';
import {analyzeStepOneFile,previewImport,applyImport,documentKinds,STEP_ONE_ANALYSIS_REVISION} from './membrane-step-one-files.mjs';
import {buildProjectEquipment} from './membrane-project-equipment.mjs';
import {fillStepOneTemplate} from './membrane-step-one-template.mjs';
import {normalizeStepOne,engineeringKey,stepOneIssues} from '../shared/membrane-step-one.mjs';
const downloadName=kind=>({proposal:'开发建议书.xlsx',scale:'规模计算表.xlsx'}[kind]);
const hash=b=>createHash('sha256').update(b).digest('hex');
const clean=d=>({id:d.id,name:d.id.startsWith('step-export-')?downloadName(d.kind):d.name,kind:d.kind,version:d.version,size:d.size,sha256:d.sha256,createdAt:d.createdAt,sourceRevision:d.sourceRevision,native:d.analysis?.native,pending:d.pending,originalFormat:d.originalFormat,templateVersion:d.templateVersion,nodeId:d.nodeId,externalFormulas:d.externalFormulas});
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:20*1024*1024,files:1,fields:4,parts:5}}).single('file');
function nameOf(raw){let s=raw;try{const decoded=Buffer.from(raw,'latin1').toString('utf8');if(!decoded.includes('\ufffd'))s=decoded;}catch{}return path.basename(s).replace(/[\x00-\x1f\x7f]/g,'').slice(0,180);}
function document(p,id,collection='uploads'){const d=p.stepOneFiles?.[collection]?.find(d=>d.id===id);if(!d)throw Object.assign(Error('文件不存在'),{status:404});return d;}
// Bid drafting may start before the browser receives the adoption result.
// Reuse only the current immutable file. All writes retain the project lock.
export function adoptedScaleForDownload(project,body){
 if(body.kind!=='scale'||body.originalSheetsOnly!==true||!body.nodeId)return null;
 const files=project.stepOneFiles,doc=files?.exports?.find(d=>d.id===files.activeScaleDocumentId);
 if(!doc?.costWriteback?.listHash||doc.kind!=='scale'||doc.nodeId!==body.nodeId||
    files.activeNodeId!==body.nodeId||(body.adoptedOnlyId&&body.adoptedOnlyId!==doc.id))return null;
 if(project.stepOneSourceBackfills?.[body.nodeId]){
  const draft=normalizeStepOne(project.stepOne?.draft||{}),node=draft.processRoutes.nodes.find(n=>n.id===body.nodeId);
  if(!node||!currentSourceBackfill(project,draft,node))return null;
 }
 if(!projectDocumentIsCurrent(project,doc))return null;
 if(!fs.existsSync(doc.path)||hash(fs.readFileSync(doc.path))!==doc.sha256)
  throw Object.assign(Error('已采用的规模计算书缺失或内容变化，请核对文件版本'),{status:409});
 return doc;
}
export function installStepOneDocuments(app,{idle,view,revision}){
 const base='/api/preview/projects/:id/step-one/documents';
 const analysisOf=async(p,doc,body)=>{
  if(doc.analysis?.analysisRevision===STEP_ONE_ANALYSIS_REVISION)return doc.analysis;
  const bytes=fs.readFileSync(doc.path);if(hash(bytes)!==doc.sha256)throw Error('上传原件指纹变化，不能沿用识别结果');
  const analysis=await analyzeStepOneFile(bytes,doc.kind);getProject(p.id);revision(p,body);doc.analysis=analysis;saveWorkspace();return analysis;
 };

 app.get(base,(req,res)=>{const p=getProject(req.params.id);res.json({activeNodeId:p.stepOneFiles?.activeNodeId||null,uploads:(p.stepOneFiles?.uploads||[]).map(clean),exports:(p.stepOneFiles?.exports||[]).map(clean)});});
 app.post(base+'/upload',upload,async(req,res)=>{
  const p=getProject(req.params.id);idle(p.id);const expectedRevision=Number(req.body.expectedRevision);revision(p,{expectedRevision});const kind=req.body.kind;
  if(!req.file||!documentKinds[kind]||!req.file.originalname.toLowerCase().endsWith('.xlsx'))throw Error('请上传 .xlsx 格式的开发建议书或规模计算书');
  const bytes=req.file.buffer,sha256=hash(bytes),prior=p.stepOneFiles?.uploads?.find(d=>d.sha256===sha256&&d.kind===kind);if(prior){await analysisOf(p,prior,{expectedRevision});return res.json({...clean(prior),analysis:{native:prior.analysis.native,warnings:prior.analysis.warnings},duplicate:true});}
  if((p.stepOneFiles?.uploads?.length||0)>=30)throw Error('本项目已保留30份来源文件，请新建项目管理后续版本');
  const analysis=await analyzeStepOneFile(bytes,kind);getProject(p.id);idle(p.id);revision(p,{expectedRevision});
  const id='step-upload-'+randomUUID(),dir=path.join(projectDir(p.id),'step-one','originals');fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,id+'.xlsx');fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});
  p.stepOneFiles||={uploads:[],exports:[]};const entry={id,kind,name:nameOf(req.file.originalname),path:file,size:bytes.length,sha256,version:p.stepOneFiles.uploads.filter(d=>d.kind===kind).length+1,createdAt:new Date().toISOString(),analysis};p.stepOneFiles.uploads.push(entry);saveWorkspace();res.json({...clean(entry),analysis:{native:analysis.native,warnings:analysis.warnings},duplicate:false});
 });
 app.post(base+'/:documentId/preview',async(req,res)=>{const p=getProject(req.params.id);revision(p,req.body);const doc=document(p,req.params.documentId),analysis=await analysisOf(p,doc,req.body);res.json({...previewImport(analysis,p.stepOne?.draft||{},req.body.config),revision:p.stepOne?.revision||0});});
 app.post(base+'/:documentId/apply',async(req,res)=>{
  const p=getProject(req.params.id);idle(p.id);const doc=document(p,req.params.documentId),requestHash=hash(JSON.stringify({selectedIds:req.body.selectedIds,config:req.body.config,replaceRoute:req.body.replaceRoute}));
  if(doc.applied?.requestHash===requestHash&&doc.applied.revision===p.stepOne?.revision&&req.body.expectedRevision===doc.applied.fromRevision)return res.json({...view(p),idempotent:true});
  revision(p,req.body);const analysis=await analysisOf(p,doc,req.body);idle(p.id);revision(p,req.body);const before=normalizeStepOne(p.stepOne?.draft||{}),draft=applyImport(analysis,before,req.body.config,req.body.selectedIds,req.body.replaceRoute===true),fromRevision=p.stepOne?.revision||0;
  // Import changes the draft only. Existing confirmed directions and old generated versions stay intact.
  p.stepOne={...p.stepOne,revision:fromRevision+1,draft,updatedAt:new Date().toISOString()};doc.applied={requestHash,fromRevision,revision:p.stepOne.revision,at:new Date().toISOString(),selectedIds:req.body.selectedIds,previousDraft:before};saveWorkspace();res.json({...view(p),idempotent:false});
 });
 app.get(base+'/:documentId/original',(req,res)=>{const d=document(getProject(req.params.id),req.params.documentId);res.set('Cache-Control','private, no-store');res.download(d.path,d.name);});
 async function exportSheet(projectId,body){
  const p=getProject(projectId);idle(p.id);revision(p,body);const checkedDraft=normalizeStepOne(p.stepOne?.draft||{}),checkedNode=checkedDraft.processRoutes.nodes.find(n=>n.id===body.nodeId)||checkedDraft.processRoutes.nodes[0];if(p.stepOneSourceBackfills?.[checkedNode?.id]&&!currentSourceBackfill(p,checkedDraft,checkedNode))throw Object.assign(Error('建议书或流程图来源已更新，请重新点击生成并下载规模计算书'),{status:409});const kind=body.kind;if(!documentKinds[kind])throw Error('文件类型无效');const draft=normalizeStepOne(p.stepOne?.draft||{}),template=fs.readFileSync(new URL('./templates/membrane-step-one/'+kind+'.xlsx',import.meta.url)),templateHash=hash(template),nodeId=body.nodeId||null,originalSheetsOnly=body.originalSheetsOnly!==false,selectedNode=draft.processRoutes.nodes.find(n=>n.id===nodeId)||draft.processRoutes.nodes[0],ledger=selectedNode?buildProjectEquipment(draft,selectedNode,p.projectEquipmentPricing,currentSourceBackfill(p,draft,selectedNode)):null,fingerprint=projectDocumentFingerprint({kind,draft,templateHash,nodeId,originalSheetsOnly,ledger}),sourceRevision=p.stepOne?.revision||0;
  // Refresh pre-fix draft exports for this particular layout. An adopted list
  // remains the current immutable deliverable until the project inputs change.
  const hasSeparateSuction=kind==='scale'&&ledger?.piping?.pipes?.some(pipe=>pipe.eligible&&pipe.graphPresent&&pipe.link==='suction__feedPump'&&pipe.productionClass==='J');
  const materials=ledger?.savedProjectInputs?.moduleMaterials;
  const gradeInputs=Object.entries(materials?.values||{}).map(([key,value])=>value==='其他'?materials.notes?.[key]:value);
  gradeInputs.push(...(ledger?.piping?.pipes||[]).map(pipe=>pipe.material),ledger?.selectionInputs?.sel_cipPipeMaterial);
  const usesDuplex=gradeInputs.some(value=>declaredDuplexGrade(value)||needsDuplexGrade(value));
  const hasMeterExclusion=ledger?.selectionReview?.checks?.some(c=>c.id==='flowmeter-type'&&c.excludedTypes?.includes('电磁'));
  const hasValveReview=ledger?.selectionReview?.checks?.some(c=>c.id==='high-pressure-valve');
  const checkClamps=kind==='scale'&&ledger?.piping?.pipes?.some(pipe=>pipe.clampRule==='shells-x4'&&pipe.clampQuantity===null);
  const checkInactive=kind==='scale'&&originalSheetsOnly&&inactiveLoopSelection({...draft.values,...selectedNode?.values},ledger);
  const checkSplit=kind==='scale'&&ledger?.knownRules?.pipes?.rows?.some(r=>r.splitIssue);
  const showBasis=kind==='scale'&&originalSheetsOnly&&['回收率','浓缩倍率'].includes(selectedNode?.review?.values?.designBasis);
  const prior=p.stepOneFiles?.exports?.filter(e=>(e.fingerprint===fingerprint&&(kind!=='scale'||!originalSheetsOnly||e.quantityCache===1||e.costWriteback)&&(!checkInactive||e.inactiveLoopChecked||e.costWriteback)&&(!checkClamps||e.groupClampsChecked||e.costWriteback)&&(!checkSplit||e.splitChecked===2||e.costWriteback)&&(!showBasis||e.basisRemarks||e.costWriteback)&&(!hasValveReview||e.valveDutyReviewed||e.costWriteback)&&(!hasSeparateSuction||e.separateSuctionHeader===true||e.costWriteback)&&(!usesDuplex||e.duplexGradeReviewed||e.costWriteback)&&(!hasMeterExclusion||e.permeateMeterReviewed||e.costWriteback)||e.costWriteback&&e.kind===kind&&e.nodeId===selectedNode?.id&&projectDocumentIsCurrent(p,e))&&fs.existsSync(e.path)).at(-1);if(prior){if(p.stepOneFiles.activeNodeId!==prior.nodeId||kind==='scale'&&p.stepOneFiles.activeScaleDocumentId!==prior.id){p.stepOneFiles.activeNodeId=prior.nodeId;if(kind==='scale')p.stepOneFiles.activeScaleDocumentId=prior.id;saveWorkspace();}return {...clean(prior),url:base.replace(':id',p.id)+'/'+prior.id+'/download',duplicate:true};}
  const rendered=await fillStepOneTemplate(template,draft,kind,{nodeId,originalSheetsOnly,projectEquipmentPricing:p.projectEquipmentPricing,sourceBackfill:currentSourceBackfill(p,draft,selectedNode)}),bytes=rendered.bytes;getProject(p.id);idle(p.id);revision(p,body);
  const id='step-export-'+randomUUID(),dir=path.join(projectDir(p.id),'step-one','exports');fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,id+'.xlsx');fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});p.stepOneFiles||={uploads:[],exports:[]};
  const entry={id,kind,path:file,name:downloadName(kind),size:bytes.length,sha256:hash(bytes),fingerprint,sourceRevision,quantityCache:1,...(showBasis?{basisRemarks:true}:{}),...(checkInactive?{inactiveLoopChecked:true}:{}),...(checkClamps?{groupClampsChecked:true}:{}),...(checkSplit?{splitChecked:2}:{}),...(hasValveReview?{valveDutyReviewed:true}:{}),...(hasMeterExclusion?{permeateMeterReviewed:true}:{}),...(usesDuplex?{duplexGradeReviewed:true}:{}),...(hasSeparateSuction?{separateSuctionHeader:true}:{}),version:p.stepOneFiles.exports.filter(e=>e.kind===kind).length+1,createdAt:new Date().toISOString(),pending:stepOneIssues(draft).length,originalFormat:true,templateVersion:templateHash.slice(0,12),nodeId:rendered.nodeId,externalFormulas:rendered.externalFormulas};p.stepOneFiles.exports.push(entry);p.stepOneFiles.activeNodeId=rendered.nodeId;if(kind==='scale')p.stepOneFiles.activeScaleDocumentId=entry.id;saveWorkspace();return {...clean(entry),url:base.replace(':id',p.id)+'/'+id+'/download',duplicate:false,pending:entry.pending};
 }
 app.post(base+'/export',async(req,res)=>{
  const p=getProject(req.params.id),body=req.body;
  revision(p,body);
  const adopted=adoptedScaleForDownload(p,body);
  if(adopted)return res.json({...clean(adopted),url:base.replace(':id',p.id)+'/'+adopted.id+'/download',duplicate:true,adopted:true});
  if(body.adoptedOnlyId)throw Object.assign(Error('已采用的文件版本已变化，请刷新项目后重新下载'),{status:409});
  return res.json(await exportSheet(p.id,body));
 });
 app.get(base+'/:documentId/download',(req,res)=>{const d=document(getProject(req.params.id),req.params.documentId,'exports');res.set('Cache-Control','private, no-store');res.download(d.path,downloadName(d.kind));});
 return exportSheet;
}
