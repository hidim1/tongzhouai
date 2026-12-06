import {installNetwork,assertNetworkVersion} from './membrane-network-routes.mjs';
import {tenderDocumentText} from './tender-document-language.mjs';
import {checkTenderClause} from './tender-engineering.mjs';
import {createTenderService,responseSchema,validateResponses,responseTable} from './tender-agent.mjs';
import {installMembraneRun} from './membrane-run.mjs';
import {storeProjectPrices} from './membrane-project-equipment.mjs';
import {technicalProjectContext} from './membrane-technical-context.mjs';
import {store,getProject,uid,save as saveWorkspace} from './store.mjs';
import {directionInput,detailedBudget,updateBudget,versionChanged,extraCategories,filesSnapshot} from './preview-workflow.mjs';
import {redact} from './provider.mjs';
import {estimateParameters,parameterKey,estimateReferences} from './preview-estimate.mjs';
import {recoverEstimate} from './preview-estimate-recovery.mjs';
import {installStepOne} from './membrane-step-one-routes.mjs';
import {hasCurrentQuantityAcceptance,canCompileTechnicalDraft} from '../shared/membrane-technical-eligibility.mjs';
import {adoptionResult,installBomAudit} from './membrane-bom-routes.mjs';
import {installFlowDraft} from './membrane-flow-routes.mjs';
import {installSourceBackfill} from './membrane-source-backfill-routes.mjs';
const string={type:'string'},strings={type:'array',items:string};
const schema={type:'object',additionalProperties:false,required:['summary','sections','issues'],properties:{summary:string,sections:{type:'array',items:{type:'object',additionalProperties:false,required:['title','body','fileIds'],properties:{title:string,body:string,fileIds:strings}}},issues:strings}};
export function installWorkflow(app,{db,save,askAI,tenderRun=askAI,tenderOcr,cancelAI,artifact,fileContext,imageInputs,exportScheme}){
 const tender=createTenderService({db,save,run:tenderRun,ocr:tenderOcr});
 const tenderPath='/api/preview/projects/:id/tender-review';
 app.get(tenderPath,(req,res)=>res.json(tender.describe(getProject(req.params.id))));
 app.post(tenderPath,(req,res)=>{const p=getProject(req.params.id);tender.start(p,true);res.json(tender.describe(p));});
 const version=id=>{const v=db.versions.find(v=>v.id===id);if(!v)throw Object.assign(new Error('方案不存在'),{status:404});getProject(v.projectId);return v;};
 const idle=id=>{if([...db.jobs,...store.jobs,...db.images].some(j=>j.type!=='tender-review'&&(j.projectId===id||db.versions.some(v=>v.id===j.versionId&&v.projectId===id))&&['running','queued','approval','awaiting_approval'].includes(j.status)))throw Object.assign(new Error('本项目有任务执行，请等待完成或停止后再调整'),{status:409});};
 installNetwork(app,{db,save,idle});
 const steps=installStepOne(app,{idle});
 const audit=installBomAudit(app,{db,save,idle,askAI,cancelAI});
 const draw=installFlowDraft(app,{db,save,idle,askAI,cancelAI});
 const sources=installSourceBackfill(app,{db,save,idle,askAI,cancelAI});
 app.post('/api/preview/projects/:id/estimate',(req,res)=>{
  const p=getProject(req.params.id);idle(p.id);const parameters=estimateParameters(req.body.parameters||{}),files=structuredClone(p.files);
  const j={id:uid('estimate'),projectId:p.id,type:'ai-estimate',parameters,status:'running',createdAt:new Date().toISOString(),phase:'AI 正在分析需求、配置档次与成本依据',files:[]};db.jobs.push(j);save();res.json(j);
  void(async()=>{try{
   const refs=estimateReferences(),context=files.map(({id,name,status,text})=>({id,name,status,text:text||''}));
   const result=await recoverEstimate({id:j.id,parameters,refs,context,fileIds:files.map(f=>f.id),images:imageInputs(files),askAI,cancelled:()=>j.status==='cancelled',onAttempt:detail=>{j.estimateDiagnostics={...detail,startedAt:new Date().toISOString()};save();},onRecovery:detail=>{j.phase=detail.reason==='connection'?'生成连接暂时中断，正在自动重试':'正在核对并纠正三档方案';j.estimateDiagnostics={...detail,updatedAt:new Date().toISOString()};save();console.info(JSON.stringify({event:'estimate-recovery',jobId:j.id,...detail}));}});if(j.status==='cancelled')return;
   const estimate={...result,id:uid('estimate-result'),jobId:j.id,createdAt:new Date().toISOString(),parameterKey:parameterKey(parameters),sourceFiles:filesSnapshot(files),referenceScope:'历史库中的代表性组件，不是完整供货范围；已提取文字由Agent分页读取；图像最多前3张，不代表完整原件或图纸审查。'};
   getProject(p.id);p.estimates||=[];p.estimates.push(estimate);saveWorkspace();j.estimateId=estimate.id;j.status='completed';j.completedAt=new Date().toISOString();save();
  }catch(e){if(j.status!=='cancelled'){j.status='failed';j.error=redact(e.message);j.completedAt=new Date().toISOString();console.warn(JSON.stringify({event:'estimate-failed',jobId:j.id,code:e.code||'ESTIMATE_FAILED'}));}save();}})();
 });
 app.post('/api/preview/projects/:id/direction',async(req,res)=>{
  const p=getProject(req.params.id);idle(p.id);const input=directionInput(req.body),estimate=p.estimates?.find(e=>e.id===req.body.estimateId);
  if(!estimate||estimate.kind!=='ai-assisted'||estimate.method!=='ai-only-v1')throw new Error('请先完成新的AI快速方案估算；旧规则结果不能使用');
  if(estimate.parameterKey!==parameterKey(input))throw new Error('项目参数已变化，请重新进行AI估算');
  if(JSON.stringify(estimate.sourceFiles)!==JSON.stringify(filesSnapshot(p.files)))throw new Error('项目资料已变化，请重新进行AI估算');
  const parameters=structuredClone(estimate.parameters);
  const option=estimate.options[req.body.tier];if(!option)throw new Error('估算未返回该档次');
  const targetCost=req.body.targetCost??option.total_cost;
  if(!Number.isFinite(targetCost)||targetCost<=0)throw new Error('成本依据不足，请先填写人工目标成本；不能把待确认金额当作零');
  const d={id:uid('direction'),createdAt:new Date().toISOString(),parameters,estimate:structuredClone(estimate),tier:req.body.tier,option:structuredClone(option),targetCost};
  p.directions||=[];p.directions.push(d);p.activeDirectionId=d.id;saveWorkspace();res.json(d);
 });
 app.put('/api/preview/versions/:id/budget',(req,res)=>{const v=version(req.params.id);idle(v.projectId);const next=updateBudget(v,req.body);storeProjectPrices(getProject(v.projectId),v,req.body);v.budget=next;versionChanged(v);saveWorkspace();save();res.json(detailedBudget(v));});
 app.get('/api/preview/versions/:id/budget',(req,res)=>res.json(detailedBudget(version(req.params.id))));
 app.post('/api/preview/versions/:id/revise',(req,res)=>{
  const old=version(req.params.id);idle(old.projectId);
  const next=structuredClone(old);next.id=uid('version');next.name=`${old.mode==='demo'?'演示':'真实AI'}方案 v${db.versions.filter(v=>v.projectId===old.projectId).length+1}`;
  next.createdAt=new Date().toISOString();next.status='draft';next.revision=0;next.outputs=[];delete next.technical;
  for(const row of next.rows)row.reviewed=false;
  for(const e of [...(next.budget?.lines||[]),...(next.budget?.extras||[])])e.reviewed=false;
  db.versions.push(next);save();res.json(next);
 });
 function compileBid(versionId,body){
  const v=version(versionId);idle(v.projectId);
  if(v.mode==='demo')throw new Error('演示方案不生成真实技术文件');
  if(!canCompileTechnicalDraft(v))throw new Error('请先采用当前部件数量清单，再编制技术初稿');
  const assertQuantitySource=()=>{if(v.bomAudit?.networkVersion)return assertNetworkVersion(getProject(v.projectId),v);if(hasCurrentQuantityAcceptance(v)){const audit=db.jobs.find(j=>j.id===v.bomAudit.auditId&&j.projectId===v.projectId&&j.type==='bom-audit');if(!audit)throw Error('核对记录不存在，请重新核对');adoptionResult(getProject(v.projectId),audit,db);}};assertQuantitySource();
  const message=body.message??'';if(typeof message!=='string'||message.length>4000)throw Error('投标材料补充要求不能超过4000字');
  const p=getProject(v.projectId),files=structuredClone(p.files),source=structuredClone(v),budget=detailedBudget(source),revision=v.revision||0;
  const j={id:uid('scheme-doc'),projectId:p.id,versionId:v.id,type:'scheme-documents',status:'running',createdAt:new Date().toISOString(),phase:'正在基于本方案编制投标材料',files:[]};const started={...j};db.jobs.push(j);save();
  void(async()=>{try{
   const audit=source.bomAudit;
   const provenance=audit?{auditId:audit.auditId,title:audit.title,frameRef:audit.frameRef,sources:audit.sources,counts:audit.counts,quantityAcceptance:audit.quantityAcceptance}:null;
   const analysis=await tender.forCompilation(p);
   if(j.status!=='running')return;
   const reviewKey=tender.currentKey(p);
   const context=technicalProjectContext(p,source);
   const clauses=analysis.clauses.map(c=>({...c,check:checkTenderClause(c,source.rows,context)}));
   // Upload review has no adopted BOM. Carry mandatory document gaps
   // forward, but re-evaluate its provisional questions against this revision.
   const missing=[...(analysis.unreadPages||[]),...files.filter(f=>!clauses.some(c=>c.fileId===f.id)).map(f=>f.name+' 尚无可核对条款，请人工复核原件。')];
   if(!files.length)missing.push(...analysis.clarifications);
   const bidSchema=clauses.length?{...schema,properties:{...schema.properties,responses:responseSchema},required:[...schema.required,'responses']}:schema;
   const validateTechnical=candidate=>{if(clauses.length)validateResponses(candidate.responses||[],clauses);if(!candidate.sections?.length||candidate.sections.some(s=>!s.title||!s.body||s.fileIds.some(id=>!files.some(f=>f.id===id))))throw Error('技术文件引用或内容校验失败');};
   const result=await tenderRun(j.id,`本次已按最新步骤一和已采用清单重新核验。招标条款与本次判定：${JSON.stringify({clauses,missing})}。以下仅为上传时的初审问题，不是现状。逐项用本次清单和参数复查，已补齐的不得再列缺失，仍缺的、附件冲突与无法读取的内容列入issues：${JSON.stringify(analysis.clarifications)}。工程核验结果在每条 check 中，状态必须一致；有冲突或待澄清的不得在正文承诺满足；引用核验依据中的文件名、页码、清单行和工程数值，保持原判定。面向工程师撰写正文、响应和待澄清事项。用自然中文说明缺少什么依据以及需要谁核实，对部分匹配的条款说明具体缺口。清单中的初选功率和量程不代表实测值或厂家确认，不写程序字段名、布尔值、内部任务编号、检索或工具调用过程。保留原始条款、位号、规格、偏差、审批状态和不确定性。${clauses.length?'逐项填写 responses，写明清单或工程参数依据，缺少依据选待澄清。':'没有已提取的招标条款，按项目资料编制方案初稿并保留限制。'}\n基于已采用的部件数量清单编制投标技术材料初稿。数量采用不等于规格选型、工程或价格已审批；保留所有待确认项；不得补造数量、型号、价格或承诺。并检查新招标要求、清单、预算之间的矛盾与遗漏。不要修改清单，不另起一套材料清单。引用文件的fileIds只能来自下列文件。没有依据的参数或合规承诺标待确认。缺失预算不能声称报价完整。新附件与方案生成时附件不同必须指出需要重新分析。不访问其他目录或网络。\n用户补充要求（仅限本轮投标材料）：${JSON.stringify(message)}\n步骤一已知工程字段、单位和独立公式结果：${JSON.stringify(context)}\n部件核对来源：${JSON.stringify(provenance)}\n方案方向：${JSON.stringify(source.direction||null)}\n方案清单：${JSON.stringify(source.rows.filter(r=>r.action!=='删除').map(({name,spec,material,quantity,unit,fileIds,reason})=>({name,spec,material,quantity,unit,fileIds,reason})))}\n预算核对：${JSON.stringify(budget)}\n应编制文件：${JSON.stringify(source.documents)}\n生成清单时的附件：${JSON.stringify(source.sourceFiles||[])}\n当前附件：${JSON.stringify(files.map(({id,name,status,text})=>({id,name,status,text:text||''})))}`,bidSchema,imageInputs(files),()=>{},'low',{agentValidate:validateTechnical});
   if(j.status==='cancelled')return;
   validateTechnical(result);
   if(clauses.length){
    for(const row of result.responses){
     const {check}=clauses.find(c=>c.id===row.clauseId);
     row.response=[check.explanation,...check.refs,row.response].filter(Boolean).join(' ');
    }
    result.sections.push({title:'招标条款响应与偏差表',body:responseTable(clauses,result.responses),fileIds:[...new Set(clauses.map(c=>c.fileId))]});
   }
   result.issues=[...new Set([...result.issues,...missing])];
   if((v.revision||0)!==revision)throw new Error('方案在生成中发生变更，请重新生成技术文件');assertQuantitySource();
   if(JSON.stringify(filesSnapshot(p.files))!==JSON.stringify(filesSnapshot(files)))throw Error('招标资料在编制期间发生变化，请按最新资料重新编制。');
   const documentText=tenderDocumentText({...result,tenderClauses:clauses},files);
   const body=[documentText.summary,...documentText.sections.map(s=>`${s.title}\n\n${s.body}\n\n依据：${s.fileIds.map(id=>files.find(f=>f.id===id)?.name).join('、')||'待补充依据'}`),'待确认与审查事项',...documentText.issues].join('\n\n');
   const f=await artifact(p.name+'_'+v.name+'_技术响应与标书初稿','docx',body,[],[],'本方案版本的AI技术初稿，需人工审批');
   if(j.status==='cancelled')return;
   if(tender.currentKey(p)!==reviewKey||(v.revision||0)!==revision||JSON.stringify(filesSnapshot(p.files))!==JSON.stringify(filesSnapshot(files)))throw Error('方案或招标资料已更新，请重新编制。');
   f.sourceRevision=revision;f.tenderBrief=message;f.tenderKey=reviewKey;f.tenderFileIds=files.map(f=>f.id);v.outputs||=[];v.outputs.push(f);v.technical={...result,brief:message,sourceKey:reviewKey,tenderClauses:clauses,sourceRevision:revision,sourceFiles:filesSnapshot(files),createdAt:new Date().toISOString()};j.files=[f];j.status='completed';j.phase='投标材料初稿已生成，待人工核对';save();
  }catch(e){if(j.status!=='cancelled'){j.status='failed';j.error=redact(e.message);}save();}})();
  return started;
 }
 installMembraneRun(app,{db,save,idle,...steps,...sources,audit,draw,compileBid,exportScheme,tenderKey:tender.currentKey,tenderCurrent:(p,v,brief)=>v?.technical?.sourceKey===tender.currentKey(p)&&v.technical.sourceRevision===(v.revision||0)&&v.technical.brief===brief});
 app.post('/api/preview/versions/:id/documents',(req,res)=>res.json(compileBid(req.params.id,req.body)));
 return tender;
}
