import {sharedFeedCleaningEvidence} from '../shared/membrane-case-workflow.mjs';
import {sourceBackfillNodeIds} from './membrane-source-backfill-store.mjs';
import {pumpCandidates} from './membrane-pump-evidence.mjs';
import {moduleConditions} from '../shared/membrane-step-one.mjs';
import {evaluateGuidelineSelection} from '../shared/membrane-guideline-selection.mjs';
import {installStepOneDocuments} from './membrane-step-one-document-routes.mjs';
import {createHash} from 'node:crypto';
import {normalizeStepOne,engineeringKey,stepOneIssues,describeStepOne} from '../shared/membrane-step-one.mjs';
import {getProject,uid,save as saveWorkspace} from './store.mjs';
export const stepOneHash=d=>createHash('sha256').update(engineeringKey(d)).digest('hex');
export function requireCurrentStepOne(p,direction){if(p.stepOne&&(!direction||direction.kind!=='project-input-v1'||direction.stepOneHash!==stepOneHash(p.stepOne.draft)))throw Object.assign(new Error('步骤一已修改，请重新确认后生成清单'),{status:409});}
export function installStepOne(app,{idle}){
 const view=p=>({sourceBackfillNodeIds:sourceBackfillNodeIds(p),revision:p.stepOne?.revision||0,draft:p.stepOne?.draft||{},confirmedHash:p.stepOne?.confirmedHash||null,confirmedAt:p.stepOne?.confirmedAt||null,confirmed:!!p.stepOne&&p.stepOne.confirmedHash===stepOneHash(p.stepOne.draft)});
 const revision=(p,body)=>{if(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision!==(p.stepOne?.revision||0))throw Object.assign(new Error('本项目已在其他页面或电脑更新。请保留当前内容，重新读取项目后再填写。'),{status:409});};
 const exportSheet=installStepOneDocuments(app,{idle,view,revision});
 app.post('/api/preview/projects/:id/step-one/pump-candidates',(req,res)=>{
  const p=getProject(req.params.id);if(!p.stepOne?.draft)throw Object.assign(Error('请先保存项目参数'),{status:400});
  const actual=req.body.nodeId?p.stepOne.draft.processRoutes?.nodes?.find(n=>n.id===req.body.nodeId):null;
  if(req.body.nodeId&&!actual)throw Object.assign(Error('工艺模块不属于本项目'),{status:400});
  const type=actual?.type||'卷式纳滤';
  const probe=normalizeStepOne({values:{},processRoutes:{nodes:[{id:'route-00000000-0000-0000-0000-000000000001',type,values:req.body.values,review:{values:req.body.review}}]}}).processRoutes.nodes[0];
  const r=probe.review.values||{},n=k=>typeof r[k]==='string'&&r[k].trim()&&Number.isFinite(Number(r[k]))?Number(r[k]):null;
  const pumps=[[0,'输料泵'],[1,'增压泵1'],[2,'增压泵2'],[3,'循环泵1'],[4,'循环泵2'],[5,'清洗泵'],[6,'补水泵']].map(([i,label])=>{
   const key='pump'+i,q=n(key+'Flow'),head=n(key+'Head'),requiredPressure=n(key+'CasingPressure');
   if(!['卷式纳滤','卷式反渗透'].includes(type))return{key,label,pending:'现有CDM/CDMF多级泵清水手册不能直接作为本膜型实料泵选型；保留本型流量扬程计算，厂家泵型曲线待补',candidates:[]};
   if(!(q>0&&head>0))return{key,label,pending:'缺明确的设计流量或扬程',candidates:[]};
   if(requiredPressure!==null&&requiredPressure<=0)throw Object.assign(Error('壳体耐压输入无效'),{status:400});
   const shared=i===0&&probe.values.C24==='不需要'&&sharedFeedCleaningEvidence(probe.values.processRequirement).confirmed,duties=shared&&n('cipFlow')>0&&n('cipFeedHead')>0?[{mode:'cip',q:n('cipFlow'),head:n('cipFeedHead')}]:[];
   return{key,label,head,unverifiedDuties:shared&&!duties.length?['共用泵实际清洗Q/H待确认']:[],pending:null,candidates:pumpCandidates(q,head,{requiredPressure,connection:r[key+'Connection']||'',duties}).map(({model,...candidate})=>({...candidate,designation:model}))};
  });res.json({pumps,engineeringApproved:false});
 });

 app.get('/api/preview/projects/:id/step-one/selection-review',(req,res)=>{const p=getProject(req.params.id),draft=p.stepOne?.draft;if(!draft)return res.json({revision:0,modules:[]});const d=normalizeStepOne(draft);res.json({revision:p.stepOne.revision,modules:d.processRoutes.nodes.slice(0,Number(d.values.F5)||0).map(n=>{const c=moduleConditions(n,d.values,d.notes);return {nodeId:n.id,...evaluateGuidelineSelection(n.type,{...n.values,...c.values},n.review?.values||{},{...n.notes,...c.notes})};})});});
 app.get('/api/preview/projects/:id/step-one',(req,res)=>res.json(view(getProject(req.params.id))));
 app.put('/api/preview/projects/:id/step-one',(req,res)=>{const p=getProject(req.params.id);idle(p.id);revision(p,req.body);const draft=normalizeStepOne(req.body.draft),changed=!p.stepOne||stepOneHash(normalizeStepOne(p.stepOne.draft))!==stepOneHash(draft);p.stepOne={...p.stepOne,revision:(p.stepOne?.revision||0)+(changed?1:0),draft,updatedAt:new Date().toISOString()};saveWorkspace();res.json(view(p));});
 function confirmStep(projectId,body){
  const p=getProject(projectId);idle(p.id);revision(p,body);const draft=normalizeStepOne(body.draft),issues=stepOneIssues(draft);if(issues.length)return {error:issues[0].message,issues};
  const hash=stepOneHash(draft),current=p.directions?.find(d=>d.id===p.activeDirectionId);let direction=current;
  // Reconfirming an unchanged, already confirmed draft must not invalidate files
  // and completed drawing/audit sources or force duplicate AI/CAD work.
  if(p.stepOne?.confirmedHash===hash&&stepOneHash(normalizeStepOne(p.stepOne.draft))===hash&&current?.kind==='project-input-v1'&&current.stepOneHash===hash)return {...view(p),direction:current,idempotent:true};
  if(current?.kind!=='project-input-v1'||current.stepOneHash!==hash){const summary=describeStepOne(draft);direction={id:uid('direction'),kind:'project-input-v1',stepOneHash:hash,stepOne:summary,createdAt:new Date().toISOString(),parameters:{routes:summary.orderedModules.map(n=>n.type),capacity:null,requirements:[]},estimate:{method:'project-input-v1',kind:'manual-input',route_names:summary.orderedModules.map(n=>n.type),industry_name:'项目输入'},tier:'project-input',option:{name:'按项目参数选配',configuration:'按已确认的工艺路线、逐模块参数和供货边界选配',total_cost:null},targetCost:null};p.directions||=[];p.directions.push(direction);p.activeDirectionId=direction.id;}
  p.stepOne={...p.stepOne,revision:(p.stepOne?.revision||0)+1,draft,confirmedHash:hash,confirmedAt:new Date().toISOString()};saveWorkspace();return {...view(p),direction};
 }
 app.post('/api/preview/projects/:id/step-one/confirm',(req,res)=>{const result=confirmStep(req.params.id,req.body);res.status(result.issues?400:200).json(result);});
 return {exportSheet,confirmStep};
}
