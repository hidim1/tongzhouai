import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';import multer from 'multer';
import {engineeringKey,normalizeStepOne} from '../shared/membrane-step-one.mjs';
import {getProject,projectDir} from './store.mjs';import {fingerprint,readDrawingEvidence} from './membrane-bom-evidence.mjs';
const directory=p=>path.join(projectDir(p.id),'step-one','process-drawings');
function records(p){const file=path.join(directory(p),'index.json');return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];}
const clean=(p,d)=>({id:d.id,name:d.name,size:d.size,sha256:d.sha256,createdAt:d.createdAt,source:'uploaded',url:`/api/preview/projects/${p.id}/process-drawing/${d.id}/original`});
const error=(message,status=409)=>Object.assign(Error(message),{status});
export function hasUploadedProcessDrawing(p){return records(p).length>0;}
function checkedFile(file,sha256,name){if(!fs.existsSync(file))throw error('已关联文件不存在，请重新上传或生成');const buffer=fs.readFileSync(file);if(fingerprint(buffer)!==sha256)throw error('已关联文件指纹变化，请重新上传或生成');return{buffer,originalname:name,size:buffer.length};}
export function currentScaleDocument(p){
 const current=p.stepOneFiles?.exports?.filter(d=>d.kind==='scale'&&d.sourceRevision===(p.stepOne?.revision||0))||[];
 const active=p.stepOneFiles?.activeNodeId,nodes=p.stepOne?.draft?.processRoutes?.nodes||[],count=Number(p.stepOne?.draft?.values?.F5)||nodes.length;
 return (active&&nodes.slice(0,count).some(n=>n.id===active&&n.type)?current.filter(d=>d.nodeId===active):current).at(-1)||null;
}
export function projectDrawingState(p,db){const uploads=records(p),latest=uploads.at(-1),scale=currentScaleDocument(p),generated=scale?db.jobs.filter(j=>j.projectId===p.id&&j.type==='flow-draft'&&j.status==='completed'&&j.sources?.scale?.sha256===scale.sha256&&j.files?.some(f=>f.key==='drawing.dwg')).at(-1):null;return{uploaded:!!latest,uploads:uploads.map(d=>clean(p,d)),drawing:latest?clean(p,latest):generated?{id:generated.id,flowDraftId:generated.id,source:'generated',name:'工艺流程图初稿.dwg',sha256:generated.files.find(f=>f.key==='drawing.dwg').sha256}:null,scale:scale?{id:scale.id,name:'规模计算表.xlsx',sourceRevision:scale.sourceRevision,nodeId:scale.nodeId,sha256:scale.sha256}:null};}
export function resolveProjectBomFiles(p,db,body){if(!p.stepOne||p.stepOne.confirmedHash!==fingerprint(Buffer.from(engineeringKey(normalizeStepOne(p.stepOne.draft)))))throw error('步骤一已修改，请先保存并确认');if(typeof body.scaleDocumentId!=='string')throw error('请先在步骤一生成规模计算表');const scale=p.stepOneFiles?.exports?.find(d=>d.id===body.scaleDocumentId&&d.kind==='scale');if(!scale)throw error('本项目规模计算表不存在',404);if(scale.sourceRevision!==(p.stepOne?.revision||0))throw error('步骤一已修改，请重新确认并生成规模计算表');const sources={scale:checkedFile(scale.path,scale.sha256,'规模计算表.xlsx')};
 const uploaded=records(p).at(-1);
 if(uploaded){if(body.drawingDocumentId!==uploaded.id||body.flowDraftId)throw error('本项目已上传流程图，请使用步骤一当前上传的图纸');sources.drawing=checkedFile(path.join(directory(p),uploaded.id+uploaded.extension),uploaded.sha256,uploaded.name);}
 else {if(body.drawingDocumentId||typeof body.flowDraftId!=='string')throw error('请先上传或生成工艺流程图');const j=db.jobs.find(j=>j.id===body.flowDraftId&&j.projectId===p.id&&j.type==='flow-draft'&&j.status==='completed'),f=j?.files?.find(f=>f.key==='drawing.dwg');if(!f)throw error('本项目已完成的工艺流程图不存在',404);if(j.sources.scale.sha256!==scale.sha256)throw error('流程图与当前规模表版本不一致，请重新生成流程图');sources.drawing=checkedFile(path.join(projectDir(p.id),'flow-drafts',j.id,f.key),f.sha256,f.name);}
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
