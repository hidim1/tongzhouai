import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {getProject,projectDir,save as saveProject} from './store.mjs';
import {normalizeStepOne,engineeringKey,stepOneIssues} from '../shared/membrane-step-one.mjs';
import {currentSourceBackfill} from './membrane-source-backfill-store.mjs';
import {hasUploadedProcessDrawing,uploadedDrawingId} from './membrane-project-drawing.mjs';
import {planProject,fail,hash,linkLabel,moduleLabel} from './membrane-network-plan.mjs';
import {networkBook,verifyNetworkBook} from './membrane-network-book.mjs';
import {networkCad} from './membrane-network-cad.mjs';
import {submitCad} from './autocad/client.mjs';
import {versionFromBomAudit} from './membrane-bom-version.mjs';
function snapshot(p,patch){
 const d=normalizeStepOne(p.stepOne?.draft||{}),sources=new Map();
 for(const n of d.processRoutes.nodes.slice(0,+d.values.F5)){
  const source=currentSourceBackfill(p,d,n);
  if(source)sources.set(n.id,source);
  else if(p.stepOneSourceBackfills?.[n.id])fail('流程图来源已变化，请先在单模块中重新核对。');
 }
 const drawing=uploadedDrawingId(p);
 const base=planProject(d,{},sources);
 if(drawing)base.key=hash([base.key,drawing]);
 const saved=p.networkList?.key===base.key?p.networkList:null;
 const edits={...(saved?.edits||{})};
 if(patch){
  if(!Array.isArray(patch))fail('清单修改无效');
  const ids=new Set(base.rows.map(r=>r.id));
  for(const r of patch){
   if(!ids.has(r.id))fail('物料已变化，请重新核对');
   edits[r.id]={...edits[r.id],...Object.fromEntries(['qty','material','spec','brand'].filter(k=>Object.hasOwn(r,k)).map(k=>[k,r[k]]))};
  }
 }
 const plan=Object.keys(edits).length?planProject(d,edits,sources):base;
 if(drawing){plan.key=base.key;plan.version=hash([plan.version,drawing])}
 if(p.stepOne?.confirmedHash!==hash(engineeringKey(d))){
  const issues=stepOneIssues(d);
  plan.warnings.push('步骤一尚未确认，当前为初步清单。'+(issues.length?'仍缺或需核实 '+issues.length+' 项，包括'+issues.slice(0,3).map(x=>x.message).join('、')+'。':'请在步骤一确认参数。'));
 }
 if(p.networkList&&!saved)plan.warnings.push('设计已改变，旧版清单的人工调整未自动套用，请复核。');
 if(hasUploadedProcessDrawing(p))plan.warnings.push('已有上传图纸。项目汇总按明确的模块数据生成，外图须在单模块中核对归属。');
 return {d,plan,edits,sources};
}
export function assertNetworkVersion(p,v){
 if(!p.stepOne?.draft||p.stepOne.confirmedHash!==hash(engineeringKey(p.stepOne.draft)))fail('请先确认步骤一，再编制投标材料。',409);
 if(snapshot(p).plan.version!==v.bomAudit.networkVersion)fail('项目路线或清单已变化，请重新核对并采用。',409);
}
export async function dwg(cad,convert=submitCad){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zh-route-'));
 try{
  const id=randomUUID(),source=path.join(dir,'input.dxf'),target=path.join(dir,'drawing.dwg');
  fs.writeFileSync(source,cad.bytes);
  const first=await convert(source,{requestId:id+'-create',timeoutMs:180000});
  const bytes=await first.download('drawing.dwg');fs.writeFileSync(target,bytes);
  const second=await convert(target,{requestId:id+'-read',timeoutMs:180000});
  cad.verify(await second.download('drawing.dxf'));return bytes;
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
function adopted(p,plan,db){
 return db.versions.find(v=>v.projectId===p.id&&v.bomAudit?.networkVersion===plan.version&&v.bomAudit.quantityAcceptance?.revision===(v.revision||0));
}
function makeVersion(p,plan,db,hashes){
 const title='项目部件与数量',id='network-'+randomUUID(),viewId='project';
 const rows=plan.rows.filter(r=>r.qty!==0).map(r=>({id:r.id,name:r.name,spec:r.spec||'按设计',brand:r.brand,material:r.material,unit:r.unit,section:r.section,quantity:r.qty,status:r.qty===null?'pending':'identified',reason:r.manual?'人工核对':'项目设计清单',sourceRef:r.section,tags:[],sourceIds:[r.id],issues:[]}));
 if(!rows.length)fail('没有可采用的物料');
 const result={sourceHashes:hashes,views:[{viewId,title,frameRef:title,rows,issues:plan.warnings}]};
 const v=versionFromBomAudit({project:p,audit:{id,status:'completed',sources:{scale:{name:'规模计算表.xlsx',sha256:hashes.scale},drawing:{name:'项目连接示意.dxf',sha256:hashes.drawing}}},result,viewId,index:db.versions.filter(v=>v.projectId===p.id).length+1});
 v.summary=plan.modules.map(moduleLabel).join('，')+'。项目清单 '+rows.length+' 项，按共用范围计量。';
 Object.assign(v.bomAudit,{networkVersion:plan.version,networkContext:{modules:plan.modules.map(m=>({label:moduleLabel(m),params:m.params,conditions:m.conditions})),connections:plan.links.map(e=>linkLabel(plan,e)),shared:plan.assets.map(a=>a.scope+' '+a.name)},quantityAcceptance:{at:new Date().toISOString(),revision:0}});
 return v;
}
export function installNetwork(app,{db,save,idle}){
 const base='/api/preview/projects/:id/step-one/network';
 app.post(base,async(req,res)=>{
  const p=getProject(req.params.id),{action,expectedRevision,version,changes,unit}=req.body;
  const check=()=>{if(getProject(p.id)!==p||expectedRevision!==p.stepOne?.revision)fail('项目已更新，请按当前参数重新核对。',409)};
  check();idle(p.id);
  const initial=snapshot(p);
  if(version&&version!==initial.plan.version)fail('清单已在其他页面更新，请重新核对。',409);
  if(['save','adopt'].includes(action)&&!version)fail('请先核对当前清单');
  const {d,plan,edits,sources}=action==='save'?snapshot(p,changes):initial;
  const current=()=>{check();if(snapshot(p).plan.version!==initial.plan.version)fail('生成期间清单已更新，请重试。',409)};
  res.set('Cache-Control','no-store');
  if(action==='save'){p.networkList={key:plan.key,edits};saveProject()}
  else if(action==='book'){
   const accepted=adopted(p,plan,db);
   const bytes=accepted?fs.readFileSync(path.join(projectDir(p.id),'network',accepted.id,'规模计算表.xlsx')):await networkBook(d,plan,sources);
   if(accepted&&hash(bytes)!==accepted.bomAudit.sourceHashes.scale)fail('已采用文件与记录不一致，请重新核对');
   await verifyNetworkBook(bytes,plan);current();return res.attachment('规模计算表.xlsx').send(bytes);
  }else if(action==='dxf'||action==='dwg'){
   if(hasUploadedProcessDrawing(p))fail('已有上传图纸，请沿用原图并逐模块核对');
   const cad=networkCad(d,plan,unit);cad.verify(cad.bytes);
   const bytes=action==='dwg'?await dwg(cad):cad.bytes;current();
   return res.attachment((unit||'项目')+'工艺流程图.'+action).send(bytes);
  }else if(action==='adopt'){
   if(!adopted(p,plan,db)){
    const book=await networkBook(d,plan,sources),cad=networkCad(d,plan);await verifyNetworkBook(book,plan);cad.verify(cad.bytes);current();idle(p.id);
    const v=makeVersion(p,plan,db,{scale:hash(book),drawing:hash(cad.bytes)});
    const folder=path.join(projectDir(p.id),'network',v.id);
    fs.mkdirSync(folder,{recursive:true});
    fs.writeFileSync(path.join(folder,'规模计算表.xlsx'),book);
    fs.writeFileSync(path.join(folder,'项目连接示意.dxf'),cad.bytes);
    db.versions.push(v);save();
   }
  }else if(action==='review'){
   const book=await networkBook(d,plan,sources),cad=networkCad(d,plan);
   await verifyNetworkBook(book,plan);cad.verify(cad.bytes);current();
  }else fail('未知项目操作');
  res.json({...plan,accepted:adopted(p,plan,db)?.id||null,uploaded:hasUploadedProcessDrawing(p)});
 });
}
