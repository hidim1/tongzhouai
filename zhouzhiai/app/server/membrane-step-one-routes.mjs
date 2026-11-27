import {installStepOneDocuments} from './membrane-step-one-document-routes.mjs';
import {createHash} from 'node:crypto';
import {normalizeStepOne,engineeringKey,stepOneIssues,describeStepOne} from '../shared/membrane-step-one.mjs';
import {getProject,uid,save as saveWorkspace} from './store.mjs';
export const stepOneHash=d=>createHash('sha256').update(engineeringKey(d)).digest('hex');
export function requireCurrentStepOne(p,direction){if(p.stepOne&&(!direction||direction.kind!=='project-input-v1'||direction.stepOneHash!==stepOneHash(p.stepOne.draft)))throw Object.assign(new Error('步骤一已修改，请重新确认后生成清单'),{status:409});}
export function installStepOne(app,{idle}){
 const view=p=>({revision:p.stepOne?.revision||0,draft:p.stepOne?.draft||{},confirmedHash:p.stepOne?.confirmedHash||null,confirmedAt:p.stepOne?.confirmedAt||null,confirmed:!!p.stepOne&&p.stepOne.confirmedHash===stepOneHash(p.stepOne.draft)});
 const revision=(p,body)=>{if(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision!==(p.stepOne?.revision||0))throw Object.assign(new Error('本项目已在其他页面或电脑更新。请保留当前内容，重新读取项目后再填写。'),{status:409});};
 installStepOneDocuments(app,{idle,view,revision});
 app.get('/api/preview/projects/:id/step-one',(req,res)=>res.json(view(getProject(req.params.id))));
 app.put('/api/preview/projects/:id/step-one',(req,res)=>{const p=getProject(req.params.id);idle(p.id);revision(p,req.body);const draft=normalizeStepOne(req.body.draft),changed=!p.stepOne||stepOneHash(normalizeStepOne(p.stepOne.draft))!==stepOneHash(draft);p.stepOne={...p.stepOne,revision:(p.stepOne?.revision||0)+(changed?1:0),draft,updatedAt:new Date().toISOString()};saveWorkspace();res.json(view(p));});
 app.post('/api/preview/projects/:id/step-one/confirm',(req,res)=>{
  const p=getProject(req.params.id);idle(p.id);revision(p,req.body);const draft=normalizeStepOne(req.body.draft),issues=stepOneIssues(draft);if(issues.length)return res.status(400).json({error:issues[0].message,issues});
  const hash=stepOneHash(draft),current=p.directions?.find(d=>d.id===p.activeDirectionId);let direction=current;
  // Reconfirming an unchanged, already confirmed draft must not invalidate files
  // and completed drawing/audit sources or force duplicate AI/CAD work.
  if(p.stepOne?.confirmedHash===hash&&stepOneHash(normalizeStepOne(p.stepOne.draft))===hash&&current?.kind==='project-input-v1'&&current.stepOneHash===hash)return res.json({...view(p),direction:current,idempotent:true});
  if(current?.kind!=='project-input-v1'||current.stepOneHash!==hash){const summary=describeStepOne(draft);direction={id:uid('direction'),kind:'project-input-v1',stepOneHash:hash,stepOne:summary,createdAt:new Date().toISOString(),parameters:{routes:summary.orderedModules.map(n=>n.type),capacity:null,requirements:[]},estimate:{method:'project-input-v1',kind:'manual-input',route_names:summary.orderedModules.map(n=>n.type),industry_name:'项目输入'},tier:'project-input',option:{name:'按项目参数选配',configuration:'按已确认的工艺路线、逐模块参数和供货边界选配',total_cost:null},targetCost:null};p.directions||=[];p.directions.push(direction);p.activeDirectionId=direction.id;}
  p.stepOne={...p.stepOne,revision:(p.stepOne?.revision||0)+1,draft,confirmedHash:hash,confirmedAt:new Date().toISOString()};saveWorkspace();res.json({...view(p),direction});
 });
}
