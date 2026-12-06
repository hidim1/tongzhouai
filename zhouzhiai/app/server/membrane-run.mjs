import {randomUUID} from 'node:crypto';
import {getProject} from './store.mjs';
import {uploadedDrawingId} from './membrane-project-drawing.mjs';
import {currentSourceBackfill} from './membrane-source-backfill-store.mjs';
import {hasCurrentQuantityAcceptance} from '../shared/membrane-technical-eligibility.mjs';
import {publicError} from './member-policy.mjs';

const conflict = message => Object.assign(Error(message), {status:409});
const coilTypes = ['卷式纳滤', '卷式反渗透'];
const activeStates = ['running','checklist'];
const latestProposal = p => p.stepOneFiles?.uploads?.filter(f=>f.kind==='proposal').at(-1);
const projectNode = (p,id) => p.stepOne?.draft?.processRoutes?.nodes?.slice(0,Number(p.stepOne.draft.values?.F5)||0).find(n=>n.id===id&&n.type);
const conflictItems = rows => rows.filter(row=>row.key==='selection-conflict'||/不同|冲突|不一致/.test(row.reason||''))
  .map(row=>[row.key,row.reason,...(row.sources||[]).filter(s=>s.value!=null).map(s=>String(s.value))].join(' · '));

export function installMembraneRun(app, services) {
  const {db,save,idle}=services, base='/api/preview/projects/:id/membrane-run';
  const tasks=db.membraneRuns??={}, timers=new Map(), working=new Set();
  const currentAcceptance=(p,r)=>db.versions.filter(v=>v.projectId===p.id&&v.bomAudit?.auditId===r.auditId&&hasCurrentQuantityAcceptance(v)&&v.bomAudit.costWriteback?.documentId&&v.bomAudit.costWriteback.revision===(v.revision||0)&&(!r.viewId||v.bomAudit.viewId===r.viewId));
  function change(run,values){Object.assign(run,values,{updatedAt:new Date().toISOString()});save();}
  function pause(run,status,message,extra={}){change(run,{status,message,...extra});}
  function schedule(run,delay=0){
    if(timers.has(run.id))return;
    const timer=setTimeout(async()=>{
      timers.delete(run.id);
      if(tasks[run.projectId]!==run||!activeStates.includes(run.status)||working.has(run.id))return;
      working.add(run.id);
      try{await advance(getProject(run.projectId),run);}
      catch(e){if(activeStates.includes(run.status))pause(run,'attention',publicError(e.message));}
      finally{working.delete(run.id);if(activeStates.includes(run.status))schedule(run,run.status==='checklist'?2500:1200);}
    },delay);
    timer.unref?.();timers.set(run.id,timer);
  }
  function assertInputs(p,r){
    if((p.stepOne?.revision||0)!==r.revision||latestProposal(p)?.id!==r.proposalId||uploadedDrawingId(p)!==r.drawingId)
      throw conflict('项目参数或来源已更新，请按当前资料继续全流程。');
  }
  async function advance(p,r){
    assertInputs(p,r);
    const node=projectNode(p,r.nodeId);
    if(!node)throw Error('请在步骤一选择本次工艺节点。');
    const opts=()=>({nodeId:node.id,expectedRevision:r.revision});
    const child=id=>db.jobs.find(j=>j.id===id&&j.projectId===p.id);
    async function result(key,start){
      if(!r[key]){const j=await start();change(r,{[key]:j.id});}
      const j=child(r[key]);
      if(!j)throw Error('任务记录已变化，请重新核对。');
      if(j.status==='running'||j.status==='queued')return null;
      if(j.status==='needs-view'){
        pause(r,'view','请选择本次采用的图纸视图。',{views:j.views});return null;
      }
      if(j.status!=='completed')throw Error(j.error||j.phase||'任务未完成，请核对资料。');
      return j;
    }
    if(r.stage==='sources'){
      if(r.drawingId&&r.proposalId&&coilTypes.includes(node.type)){
        const j=await result('sourceJob',()=>services.backfill(p.id,{...opts(),...(r.viewId?{viewId:r.viewId}:{})}));
        if(!j)return;
        const applied=services.applyBackfill(p.id,j.id,opts());
        const recovered=currentSourceBackfill(p,p.stepOne.draft,projectNode(p,r.nodeId));
        const issues=conflictItems(applied.issues||recovered?.pending||[]);
        change(r,{stage:'design',revision:applied.revision,savedRevision:applied.revision});
        if(issues.length){pause(r,'conflict','请核对资料差异。继续时沿用当前项目值，未定项保留待确认。',{issues});return;}
      }else{
        if(r.proposalId&&!latestProposal(p).applied)throw Error('请先在开发建议书预览中核对并填入选中参数。');
        change(r,{stage:'design'});
      }
    }
    if(r.stage==='design'){
      const actual=projectNode(p,r.nodeId);
      if(coilTypes.includes(actual.type)&&actual.values?.C12&&actual.values?.concentrationFactor&&!['回收率','浓缩倍率'].includes(actual.review?.values?.designBasis)){
        pause(r,'input','回收率和浓缩倍率都已填写，请在设计核对中选定本次设计依据。');return;
      }
      const sourced=r.sourceJob&&currentSourceBackfill(p,p.stepOne.draft,actual);
      if(!sourced){
        const step=services.confirmStep(p.id,{expectedRevision:r.revision,draft:p.stepOne.draft});
        if(step.issues){pause(r,'input',step.error,{issues:step.issues.map(x=>x.message)});return;}
        change(r,{revision:step.revision,savedRevision:step.revision});
      }
      change(r,{stage:'scale',message:'正在生成规模计算书',issues:[]});
    }
    if(r.stage==='scale'){
      const scale=await services.exportSheet(p.id,{...opts(),kind:'scale',originalSheetsOnly:true});assertInputs(p,r);
      change(r,{scaleId:scale.id,stage:r.drawingId?'audit':'drawing',message:r.drawingId?'正在核对上传图纸与规模计算书':'正在生成并回读工艺流程图'});
    }
    if(r.stage==='drawing'){
      const j=await result('drawingJob',async()=>{
        const proposal=await services.exportSheet(p.id,{...opts(),kind:'proposal',originalSheetsOnly:true});assertInputs(p,r);
        return services.draw(p.id,{proposalDocumentId:proposal.id,scaleDocumentId:r.scaleId,primary:'scale'});
      });
      if(!j)return;
      change(r,{stage:'audit',message:'正在核对部件与数量'});
    }
    if(r.stage==='audit'){
      const j=await result('auditId',()=>services.audit(p.id,{scaleDocumentId:r.scaleId,...(r.drawingId?{drawingDocumentId:r.drawingId}:{flowDraftId:r.drawingJob})}));
      if(!j)return;
      change(r,{status:'checklist',stage:'adoption',message:'请核对步骤二清单，点击「使用此清单」后自动编制投标材料。'});return;
    }
    if(r.stage==='adoption'){
      const accepted=currentAcceptance(p,r);
      if(!accepted.length)return;
      if(accepted.length>1)throw Error('存在多份已采用清单，请明确本次方案版本。');
      const v=accepted[0];
      change(r,{status:'running',stage:'bid',versionId:v.id,versionRevision:v.revision||0,message:'成本表已回写，正在编制投标材料'});
    }
    if(r.stage==='bid'||r.stage==='export'){
      const v=db.versions.find(v=>v.id===r.versionId&&v.projectId===p.id);
      if(!hasCurrentQuantityAcceptance(v)||(v.revision||0)!==r.versionRevision)throw Error('已采用清单发生变化，请重新核对。');
      if(r.stage==='bid'){
        const j=await result('bidId',()=>services.compileBid(v.id,{message:r.brief}));
        if(!j)return;
        change(r,{stage:'export',message:'正在导出方案资料'});
      }
      if(services.tenderCurrent&&!services.tenderCurrent(p,v,r.brief)){change(r,{stage:'bid',bidId:null,message:'资料已更新，正在重新编制投标材料'});return;}
      const file=await services.exportScheme(v.id,'docx');
      assertInputs(p,r);
      if(services.tenderCurrent&&!services.tenderCurrent(p,v,r.brief)){change(r,{stage:'bid',bidId:null});return;}
      if((v.revision||0)!==r.versionRevision)throw Error('导出期间清单已更新，请重新核对。');
      change(r,{status:'completed',stage:'completed',message:'投标材料和方案资料已生成，可在步骤三下载。',outputId:file.id,tenderKey:services.tenderKey?.(p)});
    }
  }
  // An interrupted child is never retried at service startup without user input.
  for(const r of Object.values(tasks)){
    if(r.status==='checklist')schedule(r);
    else if(r.status==='running')pause(r,'attention','服务已重启，请核对状态后继续。');
  }
  app.get(base,(req,res)=>{const p=getProject(req.params.id);res.set('Cache-Control','no-store');res.json(tasks[p.id]||null);});
  app.post(base+'/stop',(req,res)=>{
    const p=getProject(req.params.id),run=tasks[p.id];
    if(!run||run.id!==req.body?.runId||run.status==='running'||working.has(run.id))throw conflict('全流程状态已变化，请刷新后重试。');
    const timer=timers.get(run.id);if(timer){clearTimeout(timer);timers.delete(run.id);}
    pause(run,'stopped','全流程已结束，可继续手动办理或重新运行。');
    res.json(run);
  });
  app.post(base,(req,res)=>{
    const p=getProject(req.params.id),body=req.body||{},old=tasks[p.id];
    if(old&&activeStates.includes(old.status)){
      if(body.nodeId&&body.nodeId!==old.nodeId)throw conflict('本项目已有其他工艺节点正在执行全流程。');
      return res.json(old);
    }
    if((old?.id||null)!==(body.runId||null)||body.expectedRevision!==(p.stepOne?.revision||0))throw conflict('项目或全流程状态已更新，请刷新后重试。');
    idle(p.id);
    const node=projectNode(p,body.nodeId);
    if(!node)throw Error('请先选择工艺节点并保存项目参数。');
    const proposalId=latestProposal(p)?.id, drawing=uploadedDrawingId(p);
    if(typeof body.brief!=='string'||body.brief.length>4000)throw Error('投标补充要求过长或格式错误。');
    const same=old&&old.nodeId===node.id&&old.revision===body.expectedRevision&&old.proposalId===proposalId&&old.drawingId===drawing;
    if(same&&old.status==='completed'){
      const accepted=currentAcceptance(p,old);
      if(accepted.length!==1){
        change(old,{status:'checklist',stage:'adoption',brief:body.brief,bidId:null,outputId:null,message:'请核对并采用本次清单。'});schedule(old);return res.json(old);
      }
      const v=accepted[0];
      const sameVersion=v.id===old.versionId&&(v.revision||0)===old.versionRevision;
      if(sameVersion&&body.brief===old.brief&&(!services.tenderCurrent||(services.tenderCurrent(p,v,old.brief)&&old.tenderKey===services.tenderKey(p))))return res.json(old);
      change(old,{stage:'bid',status:'running',versionId:v.id,versionRevision:v.revision||0,brief:body.brief,bidId:null,outputId:null,message:'正在按当前清单、附件和补充要求重新编制'});
      schedule(old);return res.json(old);
    }
    let r;
    if(same&&old.status==='view'){
      if(!old.views.some(v=>v.id===body.viewId))throw Error('请选择有效的设备视图。');
      r=old;change(r,{sourceJob:null,viewId:body.viewId,views:[]});
    }else if(same&&old.status==='conflict'){
      if(body.acknowledge!==true)throw Error('请先核对资料差异。');
      r=old;
    }else if(same&&old.status==='attention'&&['bid','export','audit','drawing','sources'].includes(old.stage)){
      r=old;
      const key={bid:'bidId',audit:'auditId',drawing:'drawingJob',sources:'sourceJob'}[r.stage];
      if(['bid','export'].includes(r.stage)&&body.brief!==r.brief)change(r,{stage:'bid',brief:body.brief,bidId:null,outputId:null});
      if(key&&db.jobs.find(j=>j.id===r[key])?.status!=='completed')r[key]=null;
    }else{
      r={id:randomUUID(),projectId:p.id,nodeId:node.id,revision:body.expectedRevision,proposalId,drawingId:drawing,stage:'sources',brief:body.brief};
      tasks[p.id]=r;
    }
    change(r,{status:'running',message:'正在核对本项目设计资料',issues:[]});
    schedule(r);res.json(r);
  });
}
