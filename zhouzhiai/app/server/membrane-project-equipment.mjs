import {matchedSchedule} from './membrane-design-intake.mjs';
import {equipmentLedger} from '../shared/membrane-equipment.mjs';
import {processModules} from '../shared/membrane-process-modules.mjs';
import {applyDutySelection} from './membrane-duty-selection.mjs';
import {motorPowerSpec} from './membrane-pump-evidence.mjs';
import {accessoryCostSpec} from './membrane-accessory-cost-spec.mjs';
import {contactMaterial} from './membrane-contact-material.mjs';
import {addCoilRequirements,addHighPressureProtection} from './membrane-coil-bom-requirements.mjs';
import {projectFluxBasis} from '../shared/membrane-case-design.mjs';
import {coilCostSpecs} from './membrane-coil-cost-spec.mjs';
import {coilDesignSpec,coilChannelDuty} from '../shared/membrane-coil-selection.mjs';
import {savedReviewInputs} from './membrane-review-inputs.mjs';
import {deriveCaseWorkflow,resolveCasePipes,resolveCaseReview,caseLinkKeys} from '../shared/membrane-case-workflow.mjs';
import {guidelineFields,evaluateGuidelineSelection} from '../shared/membrane-guideline-selection.mjs';
import {moduleProcessDescription} from '../shared/membrane-process-scope.mjs';
import {evaluateCoilSelection,selectionFieldKeys,selectionModelKeys} from '../shared/membrane-selection-engine.mjs';
import {equipmentTagContext} from '../shared/membrane-equipment-tags.mjs';
import {cipSourceKeys} from '../shared/membrane-flow-engineering.mjs';
import {pumpConnectionKeys} from '../shared/membrane-pump-connection.mjs';
import {knownPipeDesign,knownCableDesign,knownSelectionChecks} from '../shared/membrane-known-rules.mjs';
import {otherEquipmentCatalog} from '../shared/membrane-bom.mjs';
import {pressureResults,coilReviewResults,moduleMaterials} from '../shared/membrane-step-one.mjs';
import {buildReferenceGraph,validateReferenceDecision,referenceRules} from './membrane-flow-reference.mjs';
import {digest} from './membrane-ledger-package.mjs';
import {partKinds} from '../shared/membrane-part-kinds.mjs';
import {reviewProjectGap} from './membrane-bom-gap-review.mjs';
import {branchRatings,provisionalPermeateGrade} from './membrane-branch-ratings.mjs';
import {actualProjectEntries} from './membrane-actual-bom.mjs';
import {reconstructedLedger} from './membrane-source-backfill-ledger.mjs';
import {pipingLedger} from './membrane-piping.mjs';
import {moduleDeviceCount} from './membrane-module-quantities.mjs';
import {assertPipingCoverage} from '../shared/membrane-piping-coverage.mjs';
import {pressurePointDuties,productionHeadChecks} from '../shared/membrane-pressure-duty.mjs';
export const PROJECT_EQUIPMENT_REVISION='project-equipment-20261126-v78-temperature-span';
// The original cost sheet has only four pump positions. For undrawn layouts
// retain other explicitly selected duties without assigning fictitious tags.
function includeUndrawnPumps(entries,v,r){
 const duties=equipmentLedger(v,{},r).rows;
 const codeByIndex=['3','5','5','6','6','1',null,null,'0'];
 for(const p of duties){
  const i=p.index,required=i===5&&v.C24==='需要';
  let entry=i<4?entries.find(e=>e.row===[3,19,20,27][i]):null;
  if(entry?.configuration==='excluded')continue;
  const zero=p.running===0&&!(p.standby>0);
  if(zero&&!required){
   if(entry)entry.configuration='excluded';
   continue;
  }
  if(!required&&!(p.running>0||p.standby>0)&&!entry?.declaredDesign&&
     !(i>=4&&(p.model||p.flow>0||p.head>0||p.power>0)))continue;
  const conflict=i===5&&((required&&zero)||(v.C24==='不需要'&&(p.running>0||p.standby>0)));
  const code=codeByIndex[i]||(i===7&&/加药|酸|碱/.test(p.name)?'0':null);
  const section=processModules.find(m=>m.code===code)?.name||'工艺段待确认';
  if(!entry){
   entry={key:'declared-pump-'+i,row:null,name:p.name,unit:'台',partIds:[],tags:[],model:motorPowerSpec(p.power),
    material:p.material,brand:p.brand,power:p.power,unitPrice:null,priceSource:'',amount:null};
   entries.push(entry);
  }
  const quantity=conflict?null:p.installed??p.running;
  const basis=conflict?'独立清洗泵配置与台数冲突，需核对。':
   p.running===null?'运行台数待确认。':p.standby===null?'按已填运行台数列示，备用数量待确认。':'按已填运行与备用台数合计。';
  Object.assign(entry,{section,moduleCode:code,pumpIndex:i,configuration:'needs-design',declaredDesign:true,
   quantity,quantityMode:'declared-design',quantityBasis:basis,requirementBasis:basis+'未按图核实安装及供货范围。',
   inputDeclaration:{state:'待核对',quantity,source:'步骤一 '+(i===3?'groupsA':i===4?'groupsB':'pump'+i+'Count')+' / pump'+i+'Standby',
    model:entry.model,material:entry.material,brand:entry.brand},pumpDuty:{running:conflict?null:p.running,standby:p.standby,flow:p.flow,flowUnit:p.flowUnit,head:p.head,power:p.power,conflict}});
 }
}
const originalPumps=[{row:3,name:'输料泵（配变频电机）',group:'进料模块',unit:'台'},{row:19,name:'增压泵（配变频电机）',group:'增压模块',unit:'台'},{row:20,name:'增压泵（配变频电机）',group:'增压模块',unit:'台'},{row:27,name:'循环泵（配变频电机）',group:'膜过滤模块',unit:'台'}];
const num=x=>typeof x==='string'&&x.trim()!==''&&Number.isFinite(Number(x))?Number(x):null;
const mapping={3:['feedPump'],4:['feedPump-vfd'],5:['feedSelect'],6:['feedPI'],11:'bags',13:'vents',15:['filterPI'],19:['booster'],21:['booster-vfd'],27:['loopPump'],28:['loopPump-vfd'],29:'cores',30:'shells',33:['memInPI','memOutPI'],39:['retCV'],40:['retFeed','retCip','retDischarge'],43:['memTT'],45:['perProduct','perCip'],47:['perCheck'],48:['perFIT'],52:['cipTank'],53:['cipLevel'],54:['cipSelect'],56:['cipDrain']};
export function buildProjectEquipment(draft,node,pricing=null,sourceBackfill=null,compatibility=null,onGraph=null){
 const labFlux=projectFluxBasis(draft,node);
 const manualReview=node.review?.values||{};
 if (!String(manualReview.twofoldFlux??'').trim() && labFlux.twofold!=null) {
  node={...node,review:{...node.review,values:{...manualReview,twofoldFlux:String(labFlux.twofold)}}};
 }
 const v={...draft.values,...node.values},materials=moduleMaterials(node,draft.values,draft.notes),materialNotes={};for(const [key,value]of Object.entries(materials.values))if(value==='其他'){materialNotes[key]=materials.notes[key]||'';v[key]=materialNotes[key];}const linkedReview=resolveCaseReview(v,node.review||{},labFlux),pipingPlan=resolveCasePipes(v,linkedReview.values||{},node.review?.casePipes||[],{},node.review?.casePipeAuto===true,{standardName:linkedReview.standardName}),r=pipingPlan.review,technical={};for(const[k,value]of Object.entries({...v,...r}))if(/^(?:C[789]|C2[045]|F(?:10|11|14|19|20|21|22|23|24|25|26)|rawTankCount|cores|shells|groups[AB]|shells[AB]|loopFlowA|pump\d(?:Count|Flow|Head|Power|Model|Brand|Source)|bom11(?:State|Count|Model|Source)|designBasis)$/.test(k))technical[k]=value;
 technical.labProcess=moduleProcessDescription(draft,node);technical.pump3Count=r.groupsA||'';technical.pump4Count=r.groupsB||'';
 const facts=Object.entries(technical).filter(([,v])=>typeof v==='string'&&v.trim()).map(([key,value])=>({id:'project-'+key,document:'scale',key,value,usable:true,label:key,source:(caseLinkKeys(node.review?.caseLinks).includes(key)?'步骤一已关联计算（非厂家确认） / ':'步骤一明确填写 / ')+key}));
 const tagContext=equipmentTagContext(draft,node);
 const computed=pressureResults(node.values),review=coilReviewResults(computed,r),e={primary:'scale',facts,engineering:[{label:'计算膜壳数量',value:review.recommendedShells}],sourceHashes:{},projectContext:{designBasis:r.designBasis,tagContext,standardName:linkedReview.standardName},engineeringAudit:{inputs:num(r.cipFlow)!==null&&num(r.cipFlow)>0?{cipFlow:String(num(r.cipFlow))}:{}}};
 let graph=null,scopeIssue=null;try{if(sourceBackfill)throw Error('依据上传原图重建，不套用自动绘图模板');const decision=validateReferenceDecision(e,{application:'industrial-material',mode:'batch-one-loop',cipPump:'shared-feed',tankRole:'cip',sourceIds:facts.map(f=>f.id),ruleIds:['SCOPE','MODES','GUARD','CIPFILTER','BACKFLOW','TAGS','VERSIONS'],questions:[]});graph=buildReferenceGraph(decision,e);}catch(error){scopeIssue=error.message;}
 const parts=(graph?.nodes||[]).filter(n=>n.tag&&n.owner!=='customer').map(n=>({id:n.id,tag:n.tag,name:n.name,type:n.type,cores:n.cores??null,quantity:1,ruleIds:n.ruleIds,pumpIndex:n.pumpIndex??null}));
 const previousMetadata=compatibility&&!sourceBackfill&&graph?new Map():null;
 const priorScope=previousMetadata?new Map():null;
 const priorCommon=previousMetadata?new Map():null;
 const piping=pipingLedger(r,graph,v,previousMetadata,priorScope,priorCommon);piping.detail.autoLink={enabled:pipingPlan.autoEnabled,snapshots:pipingPlan.generated,status:pipingPlan.status,derived:pipingPlan.derived,missing:pipingPlan.missing,pending:pipingPlan.pending,engineeringApproved:false};parts.push(...piping.parts);
 const checklistOtherNotes=Object.fromEntries(['B55','B59'].map(key=>[key,draft.notes?.[key+'Other']||'']));
 const moduleMaterialInputs={version:1,values:materials.values,notes:materials.notes};
 const projectCoil=['卷式反渗透','卷式纳滤'].includes(node.type);
 const needsInletProtection=projectCoil&&!graph&&!sourceBackfill&&num(v.F14)>40;
 const importedSources=[11,35,47].map(i=>r['bom'+i+'Source']).filter(x=>/^SW8040-.* 同标准号/.test(x||''));
 if(importedSources.length){
  const current=matchedSchedule(v,r)?.match.name;
  if(!current||importedSources.some(x=>!x.startsWith(current+' ')))throw Error('当前工况与导入的研发清单不再匹配，请重新核对过滤器、换热器和透析止回阀的数量、规格及来源。');
 }
 const hasSchedule=/^研发标准号 /m.test(v.processRequirement||'');
 const revision=hasSchedule?PROJECT_EQUIPMENT_REVISION+'-intake1':PROJECT_EQUIPMENT_REVISION;
 // Without drawn parts the updated permeate duty is otherwise invisible to
 // the document fingerprint. Refresh only drafts affected by this rule.
 const refreshUndrawn=projectCoil&&!sourceBackfill&&!graph&&!needsInletProtection&&piping.detail.pipes.some(provisionalPermeateGrade);
 const undrawnCoil=projectCoil&&!graph&&!sourceBackfill;
 const identity={...(undrawnCoil?{undrawnPumpDuties:1}:{}),...(refreshUndrawn?{permeateZone:1}:{}),...(needsInletProtection?{highPressureInletProtection:1}:{}),...(linkedReview.standardName?{standardName:linkedReview.standardName}:{}),checklistOtherNotes,moduleMaterialInputs,labFlux,revision,caseLinks:caseLinkKeys(node.review?.caseLinks),...(pipingPlan.autoEnabled?{casePipeAuto:true}:{}),mapping,tagContext,nodeId:node.id,values:node.values,...(Object.keys(materialNotes).length?{materialNotes}:{}),global:Object.fromEntries(Object.entries(draft.values).filter(([k])=>!['B2','B3','B4','F2','F3','F4','B5','B6'].includes(k))),review:Object.fromEntries(Object.entries(r).filter(([k])=>!/(?:UnitPrice|PriceSource)$/.test(k))),parts};
 const useDutySelection=projectCoil&&!!graph&&!sourceBackfill;
 if(useDutySelection&&compatibility){
  compatibility.priorDutyId=digest(identity);
  compatibility.priorSelectionId=digest({...identity,dutySelection:1});
 }
 const id=digest(useDutySelection?{...identity,dutySelection:2}:identity);
 // Reconstruct the old hash only for checking a previously accepted export.
 // The old pressure values never enter the new ledger, sizing or drawing.
 const earlierId=map=>digest({...identity,parts:parts.map(p=>map.has(p.id)?{...p,metadata:map.get(p.id)}:p)});
 if(priorCommon?.size)compatibility.priorCommonId=earlierId(priorCommon);
 if(priorScope?.size)compatibility.priorScopeId=earlierId(new Map([...priorCommon,...priorScope]));
 if(previousMetadata?.size)compatibility.previousId=earlierId(new Map([...priorCommon,...priorScope,...previousMetadata]));
 const knownExclusions=new Map();if(r.pump2Count==='0'){knownExclusions.set(20,'步骤一明确增压泵2数量为0');knownExclusions.set(22,'增压泵2不配置，不另设其变频器');}if(/未配置换热|不配置换热|换热[^。；]{0,10}不配置/.test(technical.labProcess))knownExclusions.set(35,'本项目工艺说明明确不配置换热');
 const missingRows=new Set([36,37,58,59,60,61,62,64,65,66,67,68]);
 const semiAutomaticNames=graph?.controlMode==='触摸屏半自动'?{5:'手动阀门',6:'压力传感器',15:'压力传感器',39:'手动调节阀',40:'手动阀门',45:'手动阀门',54:'清洗供液手动切换阀'}:{};
 const channelDuty=coilChannelDuty(v,r,Boolean(graph),linkedReview.standardName);
 let entries=[...originalPumps,...otherEquipmentCatalog].sort((a,b)=>a.row-b.row).map(ref=>{const row=ref.row,key='cost-'+row,selector=({20:["booster2"],22:["booster2-vfd"]})[row]||mapping[row];let selected=selector==='bags'?parts.filter(p=>/^bag\d+$/.test(p.id)):selector==='vents'?parts.filter(p=>/^bag\d+Vent$/.test(p.id)):selector==='shells'||selector==='cores'?parts.filter(p=>/^shell\d+$/.test(p.id)):Array.isArray(selector)?parts.filter(p=>selector.includes(p.id)):[];
  const explicit=r['bom'+row+'State'],declared=num(r['bom'+row+'Count']);let configuration=selected.length?'design':missingRows.has(row)?'missing-data':'needs-design',quantity=selected.length?(selector==='cores'?selected.reduce((n,p)=>n+(p.cores||0),0):selected.length):null,basis=selected.length?(selector==='cores'?'同一膜壳明细逐壳装芯数求和；设计用量，不代表已实际装填':'本项目范式、位号与配置逐件列示；设计提案'):'未定义该项配置；不使用模板参考数量';
  const name=semiAutomaticNames[row]||(row===53?'液位测点（原理待选）':row===54?'清洗供液切换阀':row===56?'CIP罐排放阀':ref.name);
  if(selected.some(p=>!partKinds(name).includes(p.type)))throw Error('设备明细类型与实际图元不一致：'+ref.name);
  if(knownExclusions.has(row)){configuration='excluded';quantity=0;basis=knownExclusions.get(row);selected=[];}
  if(explicit==='不配置'){if(selected.length&&row!==53)throw Error('项目明细与明确不配置冲突：'+ref.name);if(!r['bom'+row+'Source']?.trim())throw Error('不配置需明确依据：'+ref.name);configuration='excluded';quantity=0;basis=r['bom'+row+'Source'];}
  if(explicit==='配置'&&declared!==null){if(quantity!==null&&quantity!==declared)throw Error('项目设备数量与绘图配置不一致：'+ref.name);if(!selected.length){configuration='needs-design';basis='已填写数量，但未接入本工艺图；需设计确认后绘图，不伪称已核对';} }
  if(hasSchedule&&!sourceBackfill&&[11,35,47].includes(row)&&explicit==='配置'&&declared>0&&r['bom'+row+'Source']?.trim()&&!selected.length){
   quantity=declared;basis=r['bom'+row+'Source'];
  }
  const pi=selected.find(p=>p.pumpIndex!==null)?.pumpIndex??(!graph?({3:0,19:1,20:2,27:3}[row]):undefined),prefix=pi===undefined?null:'pump'+pi;
  const vfdPump=({4:0,21:1,22:2,28:3})[row];
  const dutyPower=prefix?num(r[prefix+'Power']):vfdPump!==undefined?num(r['pump'+vfdPump+'Power']):null;
  const motorSpec=motorPowerSpec(dutyPower);
  const model=prefix?motorSpec:vfdPump!==undefined?r['bom'+row+'Model']||motorSpec:row===29?coilDesignSpec(v,r,channelDuty):row===30?r.cores?`每壳${r.cores}芯；型号/耐压/端口待选`:'':row===52?v.C7?`${v.C7} m³；结构/材质待选`:'':r['bom'+row+'Model']||'';
  const material=prefix?v.F19||'':row===30?v.F21||'':r['bom'+row+'Material']||'',brand=prefix?r[prefix+'Brand']||'':r['bom'+row+'Brand']||'';
  const givenPrice=num(r[(prefix||'bom'+row)+'UnitPrice']),givenSource=r[(prefix||'bom'+row)+'PriceSource']||'',override=pricing?.designId===id?pricing.lines?.find(p=>p.key===key):null;
  const unitPrice=override?.reviewed?override.unitPrice:givenSource.trim()?givenPrice:null,priceSource=override?.reviewed?override.source:givenSource;
  const declaredInput={state:r['bom'+row+'State']||'',quantity:declared,source:r['bom'+row+'Source']||'',model:r['bom'+row+'Model']||'',material:r['bom'+row+'Material']||'',brand:r['bom'+row+'Brand']||''},inputDeclaration=Object.values(declaredInput).some(v=>v!==''&&v!==null)?declaredInput:null;
  return{key,row,section:ref.group,name,unit:ref.unit,configuration,quantity,quantityBasis:basis,inputDeclaration,partIds:selected.map(p=>p.id),tags:selected.map(p=>p.tag),quantityMode:selector==='cores'?'sum-cores':'count-parts',model,material,brand,power:prefix?num(r[prefix+'Power']):null,unitPrice,priceSource,amount:configuration==='excluded'?0:configuration==='design'&&quantity!==null&&unitPrice!==null&&priceSource.trim()?Math.round(quantity*unitPrice*100)/100:null,referenceMaterial:ref.material||null,selectionStatus:'未完成厂家选型或工程审签'};
 });
 const y=parts.find(p=>p.id==='cipY');entries.push({key:'extra-cipY',row:70,section:'清洗模块',name:'CIP泵前Y型过滤器',unit:'个',configuration:y?'design':'needs-design',quantity:y?1:null,quantityBasis:y?'研发准则CIPFILTER；本项目进料泵兼清洗的泵前保护':'本项目清洗路径待确定',partIds:y?[y.id]:[],tags:y?[y.tag]:[],quantityMode:'count-parts',model:'',material:'',brand:'',unitPrice:null,priceSource:'',amount:null,selectionStatus:'设计提案，厂家规格待选'});
 if(!graph){for(const entry of entries){
   const i=({3:0,19:1,20:2,27:3}[entry.row]),prefix=i===undefined?null:'pump'+i;
   const explicitPump=prefix&&['Model','Flow','Head','Power','Count'].some(k=>typeof r[prefix+k]==='string'&&r[prefix+k].trim());
   const pumpCount=prefix?(i===3?num(r.groupsA):num(r[prefix+'Count'])):null;
   const membrane=entry.row===29&&Number.isSafeInteger(num(r.shells))&&num(r.shells)>0&&Number.isSafeInteger(num(r.cores))&&num(r.cores)>0;
   const housing=entry.row===30&&entry.configuration!=='excluded'&&Number.isSafeInteger(num(r.shells))&&num(r.shells)>0;
   const tank=entry.row===52&&v.C25==='需要';
   if((explicitPump&&entry.configuration!=='excluded')||membrane||housing||tank){
    entry.configuration='needs-design';entry.declaredDesign=true;entry.quantity=tank?Number.isSafeInteger(num(v.rawTankCount))&&num(v.rawTankCount)>0?num(v.rawTankCount):null:membrane?num(r.shells)*num(r.cores):housing?num(r.shells):Number.isSafeInteger(pumpCount)&&pumpCount>=0?pumpCount:null;
    entry.quantityMode='declared-design';entry.quantityBasis='步骤一明确填写/计算的设计数量；工艺拓扑或绘图尚未确认，不当作图示实装数量';entry.inputDeclaration={state:'待核对',quantity:entry.quantity,source:tank?'步骤一 rawTankCount / C25':prefix?'步骤一 '+prefix+'Count / 对应排列组数':housing?'步骤一 shells':'步骤一 shells / cores',model:entry.model,material:entry.material,brand:entry.brand};
    if(housing)entry.model=coilCostSpecs(v,r).housing;
   }
  }}
 if(undrawnCoil)includeUndrawnPumps(entries,v,r);
 // Retain this project option even if the current drawing has no matching valve.
 // Only dedicated drawing evidence establishes its location and count.
 const coilNodes=draft.processRoutes.nodes.filter(n=>['卷式纳滤','卷式反渗透'].includes(n.type));
 if(!sourceBackfill&&v.F40==='需要'&&coilNodes.length===1&&coilNodes[0].id===node.id){
  const isolation=entries.find(e=>e.key==='cost-31');
  if(isolation&&!isolation.partIds.length&&isolation.configuration!=='excluded'){
   isolation.name='内循环隔断阀';
   isolation.section='内循环与膜组模块';
   isolation.moduleCode='6';
   isolation.declaredDesign=true;
   isolation.quantityMode='declared-design';
   isolation.quantityBasis='项目明确需要内循环隔断阀；数量和连接位置待工艺图核对';
   isolation.model=isolation.model||'管径、承压及执行方式待确认';
   isolation.requirementBasis=isolation.quantityBasis;
   // Before the location is known, inherit only a material shared by both possible zones.
   const wetted=contactMaterial({id:'retCV'},isolation,null,[],v,true);
   isolation.material=wetted.material;
   isolation.materialScope=wetted.scope;
   isolation.specSources=wetted.sources;
  }
 }
 const last=entries.at(-1),price=pricing?.designId===id?pricing.lines?.find(p=>p.key===last.key&&p.reviewed):null;if(price){last.unitPrice=price.unitPrice;last.priceSource=price.source;last.amount=last.quantity===null?null:last.quantity*price.unitPrice;}
 entries.push(...piping.entries);
 const caseLinks=caseLinkKeys(node.review?.caseLinks);
 const pressureDuties=graph?pressurePointDuties(v,r,caseLinks,{autoProfile:useDutySelection,seriesBooster:!!graph.decision?.budget?.seriesBooster}):{};
 piping.detail.branchRatings=branchRatings(graph,piping.detail,r);
 const segmentPressures=productionHeadChecks(graph,r,pressureDuties,piping.detail.pipes);
 const coilValues={...v,sel_cipPipeMaterial:r.sel_cipPipeMaterial};
 const ruleModules=projectCoil&&!graph&&!sourceBackfill&&(num(v.C10)>0||num(r.pump0Flow)>0||['停机 CIP','不停机 CIP'].includes(v.C9))?addCoilRequirements(entries,coilValues,r,piping.detail):new Set();
 if(needsInletProtection)addHighPressureProtection(entries,r);
 const worksheetPipes=knownPipeDesign(v,r,node.type);
 entries=actualProjectEntries(entries,parts,graph,piping.detail,r,coilValues,pressureDuties,ruleModules,worksheetPipes.rows);
 const dutySelection=useDutySelection?applyDutySelection(entries,coilValues,r,graph,piping.detail.pipes,pressureDuties):null;
 const coilSpecs=projectCoil?coilCostSpecs(v,r):null;
 for(const entry of entries){
  // Keep the engineered duty separate from nameplate power and model.
  // Only the matching pump can use these values. Do not pass Q/H to its drive.
  const pumpIndex=({'cost-3':0,'cost-19':1,'cost-20':2,'cost-27':3})[entry.key];
  if(projectCoil&&pumpIndex!==undefined&&!entry.costSpec&&!entry.inputDeclaration?.model&&
     !entry.power&&(!entry.model||entry.model==='功率待确认')&&entry.configuration!=='excluded'){
   const q=num(r['pump'+pumpIndex+'Flow']),h=num(r['pump'+pumpIndex+'Head']);
   const duty=[];
   if(q>0)duty.push('Q='+q+'m³/h');
   if(h>0)duty.push('H='+h+'m');
   if(graph?.decision?.cipPump==='shared-feed'&&graph.decision.mode==='batch-one-loop'&&v.C9==='停机 CIP'){
    const cleaning=num(pumpIndex===0?r.cipFeedHead:pumpIndex===3?r.cipLoopHead:null);
    if(cleaning>0)duty.push('清洗H='+cleaning+'m');
   }
   if(duty.length)entry.costSpec=duty.join('；');
  }
  if(coilSpecs&&entry.name==='膜元件')entry.costSpec=coilSpecs.element;
  if(coilSpecs&&entry.name==='膜壳'){
   entry.costSpec=coilSpecs.housing;
   entry.model=coilSpecs.housing;
   (entry.specSources||=[]).push({source:'研发准则第四章第一节、实操案例膜壳选型；项目设计最高压力 F14；未定型时按用户口径向上取整至100 psi',designBar:num(v.F14)});
  }
  if(entry.costSpec===undefined){
   const display=accessoryCostSpec({name:entry.name,declared:entry.inputDeclaration?.model});
   if(display)entry.costSpec=display;
  }
 }
 const selectionReview=evaluateCoilSelection(v,r,materials.notes,{autoProfile:useDutySelection,moduleType:node.type,caseLinks,standardName:linkedReview.standardName,industrialGraph:Boolean(graph)});
 const meterRule=selectionReview.checks.find(check=>check.id==='flowmeter-type');
 if(projectCoil&&meterRule?.excludedTypes?.includes('电磁')){
  for(const meter of entries.filter(entry=>entry.configuration!=='excluded'&&(entry.partIds.includes('perFIT')||entry.key==='cost-48'&&entry.declaredDesign))){
   const restriction=meterRule.status==='conflict'?'所填型式冲突，低电导禁用电磁型':'排除电磁型';
   for(const key of ['model','costSpec']){
    const current=meter[key]==='按设计（待确认）'?'':meter[key]||'';
    if(!current.includes(restriction))meter[key]=[current,restriction].filter(Boolean).join('；');
   }
   (meter.specSources||=[]).push({source:meterRule.source,selectionRule:true,conductivity:r.permeateConductivity,conductivitySource:r.permeateConductivitySource});
  }
 }
 for(const entry of entries){const selected=entry.partIds.map(id=>parts.find(p=>p.id===id)).filter(Boolean),requirements=(selectionReview.requirements||[]).filter(q=>q.role==='cipDrain'?selected.some(p=>p.id==='cipDrain'):selected.some(p=>['feedSelect','retCV','retFeed','retDischarge'].includes(p.id)));for(const requirement of requirements){if(!entry.model.includes(requirement.text))entry.model=[entry.model,requirement.text+'（准则要求）'].filter(Boolean).join('；');(entry.specSources||=[]).push({source:requirement.source,selectionRule:true});}}
 for(const entry of entries){const price=pricing?.designId===id?pricing.lines?.find(p=>p.key===entry.key&&p.reviewed):null;if(price){entry.unitPrice=price.unitPrice;entry.priceSource=price.source;}entry.amount=entry.configuration==='design'&&entry.quantity!==null&&entry.unitPrice!==null&&entry.priceSource?.trim()?Math.round(entry.quantity*entry.unitPrice*100)/100:null;}
 const value={...(dutySelection?{dutySelection}:{}),savedProjectInputs:{version:1,moduleMaterials:moduleMaterialInputs,checklistOtherNotes,checklists:Object.fromEntries(['B55','B59'].map(key=>[key,draft.values[key]||''])),specialRequirements:draft.values.B31||'',designCapacity:node.values.designCapacity||''},savedReviewInputs:{...savedReviewInputs(r,node.review?.caseLinks),...(linkedReview.standardName?{standardName:linkedReview.standardName}:{}),...(node.review?.productArea?{productArea:node.review.productArea}:{})},caseWorkflow:deriveCaseWorkflow(v,r,node.review?.caseLinks,labFlux,linkedReview.standardName),piping:piping.detail,version:1,revision,id,nodeId:node.id,moduleType:node.type,moduleDeviceCount:moduleDeviceCount(v),tagContext,profile:graph?'industrial-coil-batch-one-loop':'unconfirmed',scopeIssue,designBasis:r.designBasis||null,context:Object.fromEntries(['C20','C21','C23','F22','F23','F24','F25'].map(k=>[k,v[k]||''])),parts,entries,labFlux,pressureDuties,segmentPressures,configurationRules:referenceRules.rules.filter(r=>['BAGS','CIPFILTER','INSTRUMENT','MODES'].includes(r.id)),design:{feed:num(v.C10),hours:num(v.C11),recovery:num(v.C12),concentrationFactor:num(v.concentrationFactor),water:num(v.C15),flux:num(v.F7),elementArea:num(v.F11),shells:num(r.shells),cores:num(r.cores),elements:num(r.shells)!==null&&num(r.cores)!==null?Number(r.shells)*Number(r.cores):null,cipVolume:num(v.C7),cipTankCount:num(v.rawTankCount),tankRole:graph?'cip':'unconfirmed'},selectionReview,guidelineSelection:evaluateGuidelineSelection(node.type,v,r,materials.notes),selectionInputs:{...Object.fromEntries(['bom11State','bom11Count','bom11Source',...pumpConnectionKeys,...cipSourceKeys,...selectionFieldKeys,...selectionModelKeys,...guidelineFields(node.type).map(f=>f.key)].filter(k=>typeof r[k]==='string'&&r[k].trim()).map(k=>[k,r[k]])),permeateConductivity:r.permeateConductivity||'',permeateConductivitySource:r.permeateConductivitySource||''},engineeringApproved:false};for(const e of entries)if(e.quantity===null)e.gapReview=reviewProjectGap(e,value);value.knownRules={pipes:worksheetPipes,cables:knownCableDesign(value,r),selection:knownSelectionChecks(v,r)};value.commercialRevision=digest(entries.map(({key,unitPrice,priceSource,amount})=>({key,unitPrice,priceSource,amount})));if(onGraph&&graph)onGraph(assertGraphEquipment(graph,value),e);return sourceBackfill?reconstructedLedger(value,draft,node,sourceBackfill):value;
}
export function assertGraphEquipment(graph,ledger){assertPipingCoverage(ledger);if(!ledger||ledger.profile==='unconfirmed')throw Error('本项目设备明细尚未确定适用工艺，不能绘图');const actual=graph.nodes.filter(n=>n.tag&&n.owner!=='customer').map(n=>({id:n.id,tag:n.tag,cores:n.cores??null})),expected=ledger.parts.filter(n=>n.origin!=='piping').map(n=>({id:n.id,tag:n.tag,cores:n.cores}));if(digest(actual)!==digest(expected))throw Error('CAD配置与项目设备明细不一致，停止交付');graph.projectEquipment=ledger;return graph;}
export function storeProjectPrices(project,version,body){const ledger=version.bomAudit?.projectEquipment;if(!ledger)return;const node=project.stepOne?.draft?.processRoutes?.nodes?.find(n=>n.id===ledger.nodeId);if(!node||buildProjectEquipment(project.stepOne.draft,node).id!==ledger.id)throw Error('步骤一设备配置已变化，请重新核对清单；旧核价不能沿用');project.projectEquipmentPricing={designId:ledger.id,lines:body.lines.map(l=>{const row=version.rows.find(r=>r.id===l.rowId);return{key:row.bomSource.ledgerKey,unitPrice:l.unitPrice,source:l.source,reviewed:l.reviewed&&row.reviewed&&row.action!=='待确认'};})};}
