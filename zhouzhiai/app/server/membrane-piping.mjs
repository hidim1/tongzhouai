import {closedCipCircuit,sharedCipFlows,projectedCip,headerConflicts} from './membrane-common-duty.mjs';
import {exclusiveDuty,scopedDutyResult} from './membrane-exclusive-duty.mjs';
import {cipFlowsAgree} from '../shared/membrane-known-rules.mjs';
import {provisionalPermeateGrade} from './membrane-branch-ratings.mjs';
import {derivePiping,normalizePiping,pipeDutyOptions,pipeSizeCandidates} from '../shared/membrane-piping.mjs';
import sizingBasis from '../shared/membrane-known-basis.json' with {type:'json'};

const returnClasses={
 'perSelector__perCip':'Q','perCip__cipTank':'Q',
 'retSelector__retCip':'R','retCip__cipTank':'R',
};
const positive=value=>Number.isFinite(Number(value))&&Number(value)>0?Number(value):null;

function sizeRatedCipReturns(input,review,graph,values){
 const pipes=structuredClone(input);
 if(graph?.decision?.cipPump!=='shared-feed')return pipes;
 const supply=positive(review.cipFlow),area=positive(values.F11);
 const elements=graph.decision.budget.elements;
 const entered=x=>x!=null&&String(x).trim()!==''&&Number.isFinite(Number(x))?Number(x):null;
 const actual=entered(review.cipPermeateFlow),waterFlux=entered(review.cipWaterFlux);
 const byArea=waterFlux!==null&&area&&elements>0?waterFlux*area*elements/1000:null;
 if(actual!==null&&byArea!==null&&!cipFlowsAgree(actual,byArea))return pipes;
 if(entered(review.cipFlow)!==null&&(actual??byArea)!==null&&Number(review.cipFlow)<=(actual??byArea))return pipes;
 const permeate=actual??byArea;
 const balanced=permeate&&(!supply||supply>permeate);
 const flowByClass={Q:balanced?permeate:null,R:balanced&&supply?supply-permeate:null};
 const family=review.casePipeSeries==='英制卫生管'?'inch':review.casePipeSeries==='DN'||
  (!review.casePipeSeries&&sizingBasis.sizes.every(row=>/^DN\d+$/.test(row.size)))?'DN':null;
 for(const pipe of pipes.pipes){
  const category=returnClasses[pipe.link];
  if(!category||pipe.size||!pipe.pressure||pipe.owner!=='我方'||!pipe.source||!family||
     (pipe.productionFlow&&Number(pipe.productionFlow)!==0))continue;
  const expected=flowByClass[category],declared=positive(pipe.cipFlow);
  if(pipe.cipClass&&pipe.cipClass!==category||pipe.cipFlow&&declared===null||
     declared&&expected&&Math.abs(declared-expected)>0.10000001)continue;
  const flow=declared??expected;
  if(!flow)continue;
  const duty={...pipe,productionFlow:'0',cipFlow:String(Math.ceil((flow-1e-9)*10)/10),cipClass:category};
  const match=pipeSizeCandidates(duty,{family}).candidates[0];
  if(!match)continue;
  const source=declared?'该段已填清洗流量':category==='Q'?'清洗透析量或清洗压力下纯水通量×设计膜面积':'清洗供液量减透析回洗量（规模计算表!R71）';
  const basis='；按本段已填PN和'+source+'筛选，规模计算表!'+category+'70流速限制；推荐管径，型号与厂家温压适用性待确认';
  Object.assign(pipe,duty,{size:match.size,source:pipe.source.slice(0,300-basis.length)+basis});
 }
 return pipes;
}

export function pipingLedger(review,graph,values={},previousMetadata=null,priorScope=null,priorCommon=null){
 const scopeLabels=new Map();
 const inputs=normalizePiping(review.pipeDetails);
 const detail=derivePiping(sizeRatedCipReturns(inputs,review,graph,values),review),parts=[],entries=[];
 detail.inputs=inputs;
 const budget=graph?.decision?.budget;
 const closed=closedCipCircuit(graph)&&budget.shells===Number(review.shells)&&budget.cores===Number(review.cores)&&budget.cipFlow===Number(review.cipFlow);
 const balance=closed?sharedCipFlows(values,review,detail.pipes):null;
 const conflicts=closed?headerConflicts(values,review,detail.pipes):[];
 if(conflicts.length)detail.cipHeaderConflicts=conflicts;
 const commonLabels=new Map();
 const entry=(record,type,quantity,name,unit,model,material,source,row,sheet)=>{const id=`piping-${type}-${record.id}`,tag=null,internalId=id,known=quantity!==null&&quantity>0||type==='PP'&&record.graphPresent===true,metadata={PIPE_ID:record.pipeId||record.id,DN:record.size||'',PN:record.pressure||'',WALL:record.wall?String(record.wall.thickness):'',MATERIAL:material||'',BASIS:source||'',OWNER:record.owner||'',LINK:record.link||record.endpoint||''};
  const pipe=type==='IF'?detail.pipes.find(p=>p.id===record.pipeId):record;
  if(pipe&&provisionalPermeateGrade(pipe)){
   if(known&&previousMetadata)previousMetadata.set(id,{...metadata});
   // Preserve the hydraulic lookup in the basis, outside the rated CAD attributes.
   metadata.BASIS=['选径试算 '+metadata.PN+(metadata.WALL?' / '+metadata.WALL+' mm':'')+'，透析侧承压和壁厚待确认',metadata.BASIS].join('；');
   metadata.PN='';metadata.WALL='';
  }
  if(known&&type==='PP'&&scopeLabels.has(record.id)){
   const {old,label}=scopeLabels.get(record.id);
   if(!metadata.BASIS.endsWith(old))throw Error('管段工况依据不一致');
   priorScope?.set(id,{...metadata});
   metadata.BASIS=metadata.BASIS.slice(0,-old.length)+label;
  }
  if(known&&type==='PP'&&commonLabels.has(record.id)){
   priorCommon?.set(id,{...metadata});
   const {old,label}=commonLabels.get(record.id);
   if(old&&!metadata.BASIS.endsWith(old))throw Error('共用清洗管段依据不一致');
   metadata.BASIS=old?metadata.BASIS.slice(0,-old.length)+label:[metadata.BASIS,label].filter(Boolean).join('；');
  }
  if(known)parts.push({id,tag,internalId,name,type,cores:null,quantity:1,measure:quantity,origin:'piping',metadata,ruleIds:['PROJECT-PIPING'],link:record.link||record.endpoint});
  entries.push({key:id,row:null,piping:true,partType:type,section:type==='IF'?'客户接口（接口点）':'逐段管路与连接件',name,unit,configuration:quantity===null?'missing-data':quantity===0?'excluded':'design',quantity,quantityBasis:source||'缺少本项目明确依据，不采用原示例值',partIds:known?[id]:[],tags:[],quantityMode:'sum-measure',model,material,brand:'',unitPrice:null,priceSource:'',amount:null,referenceMaterial:null,selectionStatus:'设计提案；不是客户设备供货数量'});
 };
 for(const [index,p]of detail.pipes.entries()){p.graphPresent=!!p.linkInfo&&!!graph&&graph.connections.some(e=>e.from===p.linkInfo.from&&e.to===p.linkInfo.to);if(p.linkInfo&&graph&&!p.graphPresent){p.quantity=p.flangeQuantity=p.clampQuantity=null;p.pending.push('所选管段不在当前已明确的工艺图配置中，数量暂不计入');}
  if(provisionalPermeateGrade(p))p.pending.push('透析侧承压和壁厚待确认，整机压力档位仅用于选径试算');
  const dutyLabel=()=>pipeDutyOptions.some(d=>p[d.key+'Flow']||p[d.key+'Class'])?'工况参考 '+pipeDutyOptions.map(d=>{const r=p.dutyReview[d.key];if(r.inactiveByDesign)return r.reason;return `${d.key}[${r.category?r.category+'70':'?'}] Q=${r.flow??'?'}m3/h ID=${r.innerDiameter??'?'}mm v=${r.velocity===null?'?':r.velocity.toFixed(3)}/${r.limit??'?'}m/s ${r.status}${r.boundaryLimit?'；外围对接参考规模计算表!J90≤'+r.boundaryLimit+'m/s':''}`;}).join('；'):null;
  const duty=dutyLabel(),scope=exclusiveDuty(p,graph,values,detail.pipes);
  if(scope){
   p.exclusiveDuty=scope;
   p.dutyReview[scope.mode]=scopedDutyResult(p.dutyReview[scope.mode],scope);
   scopeLabels.set(p.id,{old:duty,label:dutyLabel()});
  }
  const common=projectedCip(p,balance);
  if(common&&!scope){
   p.dutyReview.cip=common;
   const label=[dutyLabel(),'停机清洗共用管 '+common.category+'71，Q='+common.flow+'m³/h，v='+
    (common.velocity==null?'待确认':common.velocity.toFixed(3)+'m/s，上限'+common.limit+'m/s')+'，停机过流与阻力待核'].filter(Boolean).join('；');
   commonLabels.set(p.id,{old:duty,label});
  }
  const row=index+5,model=[p.size,p.pressure,p.wall?`壁厚${p.wall.thickness}mm`:null].filter(Boolean).join(' / '),name=p.linkInfo?.label||'位置待确认',source=[p.source,p.wall?.sources?.join('、'),p.wall?'原表壁厚查取，适用性待工程复核':null,duty].filter(Boolean).join('；');entry(p,'PP',p.quantity,'管路（'+name+'）','m',model,p.material,source,row,'管段明细');entry(p,'FL',p.flangeQuantity,'法兰（'+name+'）','片',model,p.material,p.source,row,'管段明细');entry(p,'CP',p.clampQuantity,'卡箍（'+name+'）','个',model,p.material,p.clampRule==='shells-x4'?p.source+'；规模计算表!N100:N107：本次明确单组膜壳数×4':p.source,row,'管段明细');}
 for(const[index,i]of detail.interfaces.entries()){const p=i.pipe||{};entry({...i,size:p.size,pressure:p.pressure,wall:p.wall},'IF',i.quantity,'客户接口 '+i.id+' '+i.equipment,'处',[p.size,p.pressure,i.connectionType,i.direction].filter(Boolean).join(' / '),p.material||'',i.source,index+5,'客户接口');}
 return{detail,parts,entries};
}
