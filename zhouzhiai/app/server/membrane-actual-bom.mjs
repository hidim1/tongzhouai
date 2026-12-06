import {branchByPart,branchSourceKnown,provisionalPermeateGrade,retentateRatingText} from './membrane-branch-ratings.mjs';
import {accessoryCostSpec,hasDeclaredTemperatureSpan} from './membrane-accessory-cost-spec.mjs';
import {partModule,pipeModule,groupByProcessModule} from '../shared/membrane-process-modules.mjs';
import {pipingSets} from './membrane-piping-sets.mjs';
import {assertPipingCoverage} from '../shared/membrane-piping-coverage.mjs';
import {digest} from './membrane-ledger-package.mjs';
import {coilModelSelection,filterPrecisionMatches,feedFilterRating} from '../shared/membrane-coil-selection.mjs';
import {contactMaterial} from './membrane-contact-material.mjs';
import {hasPressureMeasurementRange,pressureInstrumentTypes} from './membrane-pressure-instrument.mjs';
import {applyModuleQuantities} from './membrane-module-quantities.mjs';
const valveTypes=new Set(['VP','VB','VC','VG','VS','VR','SV','VE']);
const cipValveIds=new Set(['perCip','retCip','cipSelect','cipDrain']);
const eligiblePipe=p=>p.source&&p.owner!=='待确认'&&p.graphPresent!==false&&p.linkInfo;
const oldCipReference=p=>p.source?.includes('CIP工况参考选径；')&&p.source.includes('连接与实际承压待确认');
const fallbackNames={PK:'泵',FC:'变频器',PI:'压力表',PIT:'压力传感器',TIT:'温度传感器',LIT:'液位传感器',FIT:'流量测点',FB:'过滤器',TK:'罐',FM:'膜壳',VP:'自动阀门',VB:'手动阀门',VC:'调节阀',VR:'止回阀',VE:'排气阀'};
export function feedBagPrecision(membraneModel, declaredSpec) {
 const selection=coilModelSelection(membraneModel);
 if(!selection.filterMicron)return null;
 const rating=feedFilterRating(declaredSpec,selection.filterMicron);
 return {
  appendRequirement:!rating.declared||!rating.micron,
  requirement:'滤袋精度'+selection.filterMicron+'μm（准则要求）',
  source:{source:selection.source.filter,sourceSha256:selection.source.sha256,membraneModel,requiredMicron:selection.filterMicron,declaredMicron:rating.declared,designMicron:rating.micron},
  conflict:filterPrecisionMatches(declaredSpec,selection.filterMicron)===false
   ? '所填滤袋精度不符合已选膜流道的准则范围，需核实，不视为选型通过' : rating.micron?null:'滤袋精度未唯一确定，待确认'
 };
}
function linkedPipes(part,graph,detail){
 const ids=new Set([part.id]);
 // An instrument branch may inherit the main line's pressure requirement, never its DN.
 if(graph?.nodes.find(n=>n.id===part.id)?.kind==='instrument')for(const e of graph.connections.filter(e=>e.measurement&&e.to===part.id))ids.add(e.from);
 return detail.pipes.filter(p=>eligiblePipe(p)&&(ids.has(p.linkInfo.from)||ids.has(p.linkInfo.to))
  &&(!['perCip','retCip'].includes(part.id)||!oldCipReference(p)));
}
// Read only standalone explicit connection labels, never model-number digits,
// actual bore in mm, or nominal equivalences between inch and DN series.
function declaredConnectionSizes(model){
 const text=String(model||'').replace(/[″＂]/g,'"').normalize('NFKC'),sizes=[];
 for(const m of text.matchAll(/(?<![A-Za-z0-9_.])DN\s*(\d+)(?![\d.A-Za-z_])/gi))if(Number(m[1])>0)sizes.push('DN'+Number(m[1]));
 for(const m of text.matchAll(/(?:^|[^A-Za-z0-9_.-])(\d+(?:\.\d+)?)\s*["″](?=$|[^A-Za-z0-9_.])/g)){
  // Slash-separated inch alternatives are distinct, but 1/2" is a fraction
  // outside this exact-label parser, not a declared 2-inch connection.
  if(m[0].startsWith('/')&&/\d\s*$/.test(text.slice(0,m.index)))continue;
  if(Number(m[1])>0)sizes.push(Number(m[1])+'"');
 }
 return [...new Set(sizes)];
}
// Only mapped through-flow valves use the worksheet velocity reference. Drain,
 // tapping and customer connections cannot acquire a size by proximity.
const valveDuties = {
 feedSelect:['J'], retCV:['O','R'], retFeed:['O'], perProduct:['K'],
 perCheck:['K','Q'], cipSelect:['P'], retCip:['R'], perCip:['Q']
};
function worksheetValveSize(part, graph, rows, explicit, linkedSizes) {
 const columns = valveDuties[part.id];
 // A pressure or trim description supplies no flange size. Keep other
 // manually supplied specifications authoritative (including inch/thread sizes).
 const clauses=String(explicit||'').normalize('NFKC').split(/[;,。\n]/).map(c=>c.trim()).filter(Boolean);
 const onlyValveDuty=part.id==='retCV'&&clauses.every(c=>
  /^(?:本阀|该阀|比例调节阀|调节阀|阀门)?选型压力\s*[:=]?\s*\d+(?:\.\d+)?\s*(?:bar|MPa|kPa)$/i.test(c)||
  /^(?:已选(?:用)?|已确认)?(?:单级|两级|二级|多级)?(?:降噪型?)?(?:电动)?比例调节阀$/.test(c)||
  /^(?:单级|两级|二级|多级)降噪(?:型|款)?$/.test(c));

 if (!columns || !graph?.nodes.some(n=>n.id===part.id&&n.kind==='valve') ||
     (clauses.length && !onlyValveDuty) || linkedSizes.length || !rows) return null;
 const duties = columns.map(column=>rows.find(r=>r.column===column));
 const valid = duties.filter(r=>r?.status==='reference' && r.candidate);
 if (!valid.length || duties.some(r=>r && ['invalid','out-of-range'].includes(r.status))) return null;
 const row = valid.reduce((a,b)=>a.candidate.innerDiameter>=b.candidate.innerDiameter?a:b);
 const missing = duties.some(r=>!r || r.status==='pending');
 const label = row.candidate.size;
 return {label,source:row.candidate.sourceRef,flow:row.flow,velocity:row.candidate.velocity,
  limit:row.limit,incompleteDuty:missing,scope:'原表系列参考；实际内径、连接、阀内通径及温压适用性另核'};
}
// A housing vent sees the pressure of its own filter. The two headers
// establish a common design rating only in this parallel filter arrangement.
function filterVentPressure(part, graph, pipes) {
 const bag=/^(bag\d+)Vent$/.exec(part.id)?.[1];
 if(!bag)return [];
 const connects=(a,b)=>graph?.connections.some(e=>e.from===a&&e.to===b);
 if(!connects(bag,part.id)||!connects('guardIn',bag)||!connects(bag,'guardOut'))return [];
 const sides=['feed-pump','booster-in'].map(link=>pipes.filter(p=>p.link===link&&eligiblePipe(p)&&p.pressure));
 if(sides.some(side=>!side.length))return [];
 return sides.flat();
}
export function partSpecification(part,base,graph,detail,values={},duty=null,worksheetRows){
 const pipes=linkedPipes(part,graph,detail),specSources=[],issues=[];
 const unique=(rows,k)=>[...new Set(rows.map(p=>p[k]).filter(Boolean))];
 const sizes=unique(pipes,'size');
 // The regulation valve is supplied from the retentate header. Borrow only
 // the header pressure requirement on that side, never its recirculation DN.
 const header=part.id==='retCV'&&graph?.connections.some(e=>e.from==='retHeader'&&e.to==='retCV')
  ?detail.pipes.find(p=>eligiblePipe(p)&&p.link==='loop-return'&&p.pressure):null;
 const pressurePipes=(header&&!pipes.some(p=>p.pressure&&p.linkInfo.to===part.id)?[...pipes,header]:pipes).filter(p=>!provisionalPermeateGrade(p));
 const ratings=detail.branchRatings||{}, branch=ratings[branchByPart[part.id]];
 const scopedPipes=detail.branchRatings&&branchByPart[part.id]?pressurePipes.filter(branchSourceKnown):
  part.id==='retCV'&&ratings.retBefore?pressurePipes.filter(p=>p===header||p.linkInfo.to==='retCV'):pressurePipes;
 const housing=filterVentPressure(part,graph,detail.pipes);
 const pressures=[...new Set([...unique(scopedPipes,'pressure'),...unique(housing,'pressure'),...(branch?.sources||[]).map(p=>p.pressure)])];
 for(const p of housing)specSources.push({link:p.link,pipeId:p.id,pressure:p.pressure,source:p.source});
 if(branch)specSources.push(...branch.sources);
 const valveSides=part.id==='retCV'?retentateRatingText(ratings):'';
 if(valveSides)for(const key of ['retBefore','retAfter','retBoundary'])specSources.push(...(ratings[key]?.sources||[]));
 const isValve=valveTypes.has(part.type),instrument=graph?.nodes.find(n=>n.id===part.id)?.kind==='instrument',filter=part.type==='FB',pressureComponent=isValve||instrument||filter||part.id==='cipY',pressureLabel=isValve?'阀门':instrument?'仪表':'过滤器';
 let inherited=[],connectionCheck=null;
 if((isValve||filter||part.id==='cipY')&&sizes.length){
  const declared=declaredConnectionSizes(base.model),sources=pipes.map(p=>({pipeId:p.id,source:p.source}));
  if(declared.length){const same=declared.length===1&&sizes.length===1&&declared[0]===sizes[0];
   const reason=same?'已填连接尺寸与关联管段标签一致；不代表实际通径、温压适用性或厂家接口已确认':'已填部件连接尺寸'+declared.join(' / ')+'与关联管段'+sizes.join(' / ')+'不同或无法唯一对应；异径连接及厂家接口图待确认，不能自动换算或覆盖';
   connectionCheck={status:same?'reference':'pending',declared,required:sizes,sources,reason};if(!same)issues.push(reason);
  }
 }
 // A filter's known process-line connection requirements follow its actual
 // adjacent pipes just as a valve's do. Instrument take-off sizes stay separate.
 if(isValve||filter){
  if(sizes.length===1)inherited.push(connectionCheck?.status==='pending'?'关联管路接口'+sizes[0]+'（连接待确认）':sizes[0]);
  else if(sizes.length>1)issues.push(isValve?'相邻管径不同，阀门实际通径待确认':'相邻管径不同，过滤器进出口接口待确认');
 }
 const pressureMeter=instrument&&pressureInstrumentTypes.has(part.type),headerReference=Boolean(header&&pressurePipes.includes(header));
 const explicit=base.model||'',knownRange=pressureMeter&&hasPressureMeasurementRange(explicit);
 if(pressureComponent){
  if(pressures.length===1){
   const reference=headerReference||pressurePipes.some(p=>p.source.startsWith('自动参考选径；')||p.source.startsWith('CIP工况参考选径；'));
   inherited.push((reference?'承压参考':'承压要求')+pressures[0]+(pressureMeter?'（测点耐压）':headerReference?'（阀前浓液总管）':''));
   if(pressureMeter)issues.push('按测点承压等级核对过程接口及仪表允许工作压力和短时过载');
  }
  else if(pressures.length>1)issues.push('相邻压力等级不同，需核对压力分区与阀件额定等级');
  for(const p of pipes.filter(provisionalPermeateGrade))specSources.push({pipeId:p.id,link:p.link,size:p.size,sizingGrade:p.pressure,source:p.source});
  for(const p of pressurePipes)specSources.push({pipeId:p.id,link:p.link,size:p===header&&headerReference?undefined:p.size,pressure:p.pressure,source:p.source});
 }
 // Compare explicit PN labels with this line, never with model digits or system pressure.
 if(pressureComponent&&pressures.length===1){
  const required=/^PN\s*(\d+)$/i.exec(pressures[0].trim());
  const declared=[...new Set([...String(base.model||'').matchAll(/(?:^|[^A-Za-z0-9_])PN\s*(\d+(?:\.\d+)?)(?![\d.A-Za-z_])/gi)].map(m=>Number(m[1])))];
  if(required&&declared.length>1)issues.push('所填'+pressureLabel+'包含多个PN等级，实际额定等级及厂家温压适用性待确认');
  else if(required&&declared.length===1&&Number.isInteger(declared[0])&&declared[0]>0&&declared[0]<Number(required[1]))issues.push('所填'+pressureLabel+'额定PN'+declared[0]+'低于相邻管段承压要求PN'+required[1]+'，需核对厂家温压适用性，不视为选型通过');
 }
 if(isValve&&part.type==='VC')issues.push('调节阀需核对实际通径和物料/清洗两种工况，法兰DN不等于实际通径');
 if(pressureMeter){
  if(!knownRange&&!duty?.range)issues.push('量程待按本测点工况确认');
  issues.push('仪表取压/安装接口待确认，不能照抄主管DN');
 }else if(instrument)issues.push('量程及仪表取压/安装接口待确认，不能照抄主管DN');
 if(part.id==='cipY')inherited.unshift('过滤精度1mm；滤篮卡口式');
 const semiAutomatic=graph?.controlMode==='触摸屏半自动';
 const symbol=graph?.nodes.find(n=>n.id===part.id)?.symbol;
 if(semiAutomatic&&part.id==='retCV'&&!base.model)inherited.unshift('手动调节阀；结构/型号待确认');
 const inlineFlow=['FI','FT','FIT'].includes(part.type)&&
  graph?.connections.some(edge=>edge.to===part.id&&!edge.measurement)&&
  graph.connections.some(edge=>edge.from===part.id&&!edge.measurement);
 if(inlineFlow&&sizes.length===1)inherited.push(sizes[0]);
 const worksheetSize=worksheetValveSize(part,graph,worksheetRows,explicit,sizes);
 if(cipValveIds.has(part.id)||isValve&&graph?.controlMode||part.id==='cipY'){
  if(symbol&&!base.model&&(cipValveIds.has(part.id)||semiAutomatic&&part.type==='VB'))inherited.unshift(symbol);
  const missing=[sizes.length!==1&&!worksheetSize?'管径':null,pressures.length!==1?'承压':null].filter(Boolean);
  if(missing.length){
   issues.push('缺少该支路的'+missing.join('、')+'依据');
   if(!base.model)inherited.push(missing.join('/')+'待确认');
  }
 }
 if(/^bag\d+$/.test(part.id)){
  const precision=feedBagPrecision(values.F10,base.model);
  if(precision){
   if(precision.appendRequirement)inherited.unshift(precision.requirement);
   specSources.push(precision.source);
   if(precision.conflict){issues.push(precision.conflict);inherited.push(precision.conflict);}
  }
 }
 if(pressureMeter&&pressures.length!==1)inherited.push('测点耐压待确认');
 const contact=contactMaterial(part,base,graph,pipes,values,pressureComponent,detail.pipes);
 if(contact.reference)inherited.push('接液材质按共用供液段参考，清洗介质相容性待确认');
 const referenceRange=pressureMeter&&duty?.type===part.type&&duty.range&&!explicit.trim()&&
  (!base.brand||/^wika$/i.test(base.brand.trim()))?duty.range:null;
 if(pressureMeter&&duty?.workingBar!==null&&duty?.workingBar!==undefined){
  inherited.push('生产工况计算表压 '+Number(duty.workingBar.toFixed(3))+' bar(g)');
 }
 if(pressureMeter&&duty){
  specSources.push(part.type==='PI'
    ? {source:'GB/T 1226-2017 一般压力表',url:'https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=BDA8F81995096DD8F9F1C3FF27E934AF',scope:'一般压力表产品标准。测点工作区间、峰值及所选仪表允许负荷另行核对。'}
    : {source:'GB/T 42567.2-2023 压力变送器试验程序',url:'https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=1D993C648F83771902F94DC600E1BA16',scope:'用于压力变送器试验。量程及过载仍按测点工况和产品数据选取。'});
  specSources.push(...duty.sources);
  if(duty.status==='conflict')issues.push(duty.reason);
 }
 if(worksheetSize){inherited.push(worksheetSize.label);specSources.push(worksheetSize);if(worksheetSize.incompleteDuty)issues.push('另一个设计工况的流量待确认，须复核共用阀通径');}
 if(/^bag\d+$/.test(part.id)&&graph?.decision?.budget?.bags>0){
  inherited.push('单袋生产流量20 m³/h');
  specSources.push({source:'研发准则正文第9页，单袋生产通量标准；按本图单袋结构'});
 }
 const leading=pressureMeter&&!knownRange?[referenceRange?referenceRange.text+(duty.status==='recommendation'?'（初设量程）':'（量程候选）'):'量程待确认',explicit]:[explicit];
 const remaining=pressureMeter||hasDeclaredTemperatureSpan(part.type,explicit)?['安装接口待确认']:instrument?['量程/安装接口待确认']:part.type==='VC'?['实际通径待确认']:[];
 const model=[...new Set([...leading,valveSides,...inherited.filter(x=>!explicit.includes(x)),...remaining].filter(Boolean))].join('；');
 specSources.push(...contact.sources);issues.push(...contact.issues.filter(i=>i.includes('不同')));
 const costSpec=accessoryCostSpec({type:part.type,name:base.name,declared:explicit,range:duty?.status==='recommendation'?referenceRange?.text:undefined,candidate:duty?.status==='recommendation'?undefined:referenceRange?.text,
  pendingValvePressure:isValve,size:(isValve||inlineFlow)&&sizes.length===1?sizes[0]:worksheetSize?.label||'',pressure:pressures.length===1?pressures[0]:'',
  reference:headerReference||pressurePipes.some(p=>p.source.startsWith('自动参考选径；')||p.source.startsWith('CIP工况参考选径；')),
  conflict:connectionCheck?.status==='pending'||pressures.length>1||issues.some(s=>s.includes('低于相邻管段'))});
 return{...(costSpec?{costSpec:[costSpec,valveSides].filter(Boolean).join('，')}:{}),model,material:contact.material,materialScope:contact.scope,materialIssues:contact.issues,specSources,specIssues:issues,connectionCheck,engineeringSelected:false};
}
export function actualProjectEntries(catalog,parts,graph,detail,review,values,pressureDuties={},ruleModules=new Set(),worksheetRows){
 const output=[],covered=new Set();
 for(const original of catalog){
  if(original.piping)continue;
  if(original.configuration==='excluded')continue;
  const selected=original.partIds.map(id=>parts.find(p=>p.id===id)).filter(Boolean);
  if(selected.length){
   const groups=new Map();for(const part of selected){const module=partModule(part);if(!module)throw Error('部件位号缺少有效工艺段，不能按模板行猜归属：'+part.id);const spec=partSpecification(part,original,graph,detail,values,pressureDuties[part.id],worksheetRows);const name=graph?.controlMode==='触摸屏半自动'&&part.id==='perCip'?'透析回清洗罐手动阀门':graph?.controlMode==='触摸屏半自动'&&part.id==='retCip'?'浓液回清洗罐手动阀门':original.name;const key=JSON.stringify([module.code,spec.model,spec.material,original.brand,...(name===original.name?[]:[name])]);if(!groups.has(key))groups.set(key,{module,spec,name,parts:[]});groups.get(key).parts.push(part);covered.add(part.id);}
   for(const [key,g]of groups){const quantity=original.quantityMode==='sum-cores'?g.parts.reduce((n,p)=>n+p.cores,0):g.parts.length;output.push({...original,key:groups.size===1?original.key:original.key+'-'+digest(key).slice(0,10),row:null,legacyRow:original.row,moduleCode:g.module.code,section:g.module.name,name:g.name,quantity,partIds:g.parts.map(p=>p.id),tags:g.parts.map(p=>p.tag),...g.spec,referenceMaterial:null,catalogReference:false});}
  }else if(original.key==='cost-37'){
   // A structural item has no PFD equipment tag. Keep the requirement visible;
   // a template's one set / 304 is not evidence of this project's frame design.
   output.push({...original,row:null,legacyRow:original.row,section:'内循环与膜组模块',moduleCode:'6',name:'框架',model:original.model||'结构尺寸待确认',configuration:'needs-design',quantity:null,quantityMode:'declared-structure',quantityBasis:'结构件不以工艺流程图位号计数；框架拆分、材质、尺寸和供货数量待结构设计确认',referenceMaterial:null,catalogReference:false});
  }else if(original.key==='cost-61')output.push({...original,row:null,legacyRow:original.row,section:'电气与控制模块',name:'控制系统',quantity:null,configuration:'needs-design',quantityBasis:'项目明确选择控制方式；控制柜数量、配置及供货边界尚待确认',model:values.C20||'控制方式待确认',referenceMaterial:null,catalogReference:false});
  else if(original.declaredDesign===true||original.inputDeclaration?.state==='配置'){
   // A declared additional part is retained as pending until there is drawing evidence.
   output.push({...original,row:null,legacyRow:original.row,section:original.section==='其他模块'?'其他已确认需求':original.section,referenceMaterial:null,catalogReference:false});
  }
 }
 // New graph components are not limited by the old workbook's material rows.
 for(const p of parts.filter(p=>p.origin!=='piping'&&!covered.has(p.id))){const module=partModule(p);if(!module)throw Error('新增部件缺少工艺段：'+p.id);const base={model:'',material:''},spec=partSpecification(p,base,graph,detail,values,pressureDuties[p.id],worksheetRows);output.push({key:'part-'+p.id,row:null,section:module.name,moduleCode:module.code,name:fallbackNames[p.type]||p.name,unit:['TK','PK','FC','FM'].includes(p.type)?'台':'个',configuration:'design',quantity:1,quantityBasis:'本项目真实设计图元；未沿用模板行数量',partIds:[p.id],tags:[p.tag],quantityMode:'count-parts',...spec,brand:'',referenceMaterial:null,catalogReference:false,unitPrice:null,priceSource:'',amount:null});}
 output.push(...pipingSets(detail,parts,graph,values,ruleModules));
 if(catalog.length&&!output.some(e=>e.name==='管路'))output.push({key:'module-piping-set',row:null,piping:true,partType:'PIPESET',moduleCode:'6',section:'内循环与膜组模块',name:'管路',unit:'套',model:'按本模块工艺设计',material:'',brand:'',partIds:[],tags:[],referenceMaterial:null,catalogReference:false,unitPrice:null,priceSource:'',amount:null,drawingBasis:{pipeIds:[],internalPartIds:[],scope:'pending'}});
 const result=groupByProcessModule(applyModuleQuantities(output,values));
 if(graph)assertPipingCoverage({profile:'industrial-coil-batch-one-loop',parts,piping:detail,entries:result});
 return result;
}
