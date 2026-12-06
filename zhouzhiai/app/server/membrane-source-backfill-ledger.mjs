import {motorPowerSpec} from './membrane-pump-evidence.mjs';
import {accessoryCostSpec,hasDeclaredTemperatureSpan} from './membrane-accessory-cost-spec.mjs';
import {feedBagPrecision} from './membrane-actual-bom.mjs';
import {coilCostSpecs} from './membrane-coil-cost-spec.mjs';
import {coilChannelDuty,coilDesignSpec} from '../shared/membrane-coil-selection.mjs';
import {createHash} from 'node:crypto';
import {normalizeStepOne,moduleConditions,stepOneIssues} from '../shared/membrane-step-one.mjs';
import {deriveCaseWorkflow,caseLinkKeys} from '../shared/membrane-case-workflow.mjs';
import {processModules,parseEquipmentTag,groupByProcessModule} from '../shared/membrane-process-modules.mjs';
import {qualifiedPipeWall} from '../shared/membrane-piping.mjs';
import {connectionType,connectedTag} from './membrane-bom-geometry.mjs';
import {eligibleSourceComponents,SOURCE_BACKFILL_REVISION} from './membrane-source-backfill-evidence.mjs';
import {contactMaterial} from './membrane-contact-material.mjs';
import {hasPressureMeasurementRange,pressureInstrumentTypes} from './membrane-pressure-instrument.mjs';

export const SOURCE_BACKFILL_PROFILE='source-reconstructed-pressure-membrane';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const present=v=>v!==undefined&&v!==null&&String(v).trim()!=='';
const num=v=>present(v)&&Number.isFinite(Number(v))?Number(v):null;
function effectiveValues(draft,node){const scope=moduleConditions(node,draft.values,draft.notes),values={...draft.values,...node.values,...scope.values};for(const key of Object.keys(scope.values))if(values[key]==='其他')values[key]=scope.notes[key]||'';return values;}
const attr=(c,keys)=>[...new Set((c.technicalAttributes||[]).filter(a=>keys.includes(a.key.toUpperCase())).map(a=>a.value.trim()).filter(Boolean))];
const one=a=>a.length===1?a[0]:'';
const names={FC:'变频器',VP:'自动阀门',VB:'手动阀门',VC:'电动比例调节阀',VR:'止回阀',VS:'取样阀',VE:'手动排气阀',PI:'压力表',PT:'压力传感器',PIT:'压力传感器',TI:'温度计',TT:'温度传感器',TIT:'温度传感器',FIT:'流量传感器',FI:'流量计',FT:'流量传感器',LT:'液位传感器',LIT:'液位传感器',LI:'液位计',FB:'过滤器',FM:'膜壳',TK:'储罐',HZ:'换热器',HE:'电加热器',ST:'搅拌器',ZN:'蓄能器/阻尼器（型式待确认）',SG:'视镜',LM:'管道混合器',CIT:'电导率传感器',YIT:'pH传感器',DIT:'密度计',NIT:'浊度计',ORP:'氧化还原电位计',VG:'截止阀',SV:'安全阀'};
const roles={'2':'feedSelect','3':'feedPI','4':'filterPI','5':'memInPI','6':'memInPI','7':'retCV','8':'perCheck'};
function info(c){const parsed=c.tags.map(parseEquipmentTag);if(parsed.length&&parsed.every(Boolean)&&new Set(parsed.map(t=>t.type)).size===1&&new Set(parsed.map(t=>t.section)).size===1&&new Set(parsed.map(t=>t.owner)).size===1)return{type:parsed[0].type,code:parsed[0].section,owner:parsed[0].owner,valid:!c.rangeInvalid};const connected=parseEquipmentTag(connectedTag(c));if(connectionType(c)&&connected)return{type:connectionType(c),code:connected.section,owner:connected.owner,valid:!c.connectionAmbiguity};return{type:null,code:null,owner:c.tags.length&&c.tags.every(t=>t[1]==='0')?'customer':null,valid:false};}
function coreCount(c){const values=attr(c,['CORES','装芯数']).map(num).filter(n=>Number.isSafeInteger(n)&&n>0);if(c.cores!==null&&c.cores!==undefined)values.push(c.cores);return new Set(values).size===1?values[0]:null;}
function pumpIndex(code){return({'3':0,'5':1,'6':3,'1':5})[code];}
const motorPowerKeys=['MOTOR_RATED_POWER_KW','电机额定功率','电机铭牌功率','POWER','功率'];
function sourceMotorPower(component,reviewed){
 const declared=attr(component,motorPowerKeys);
 if(present(reviewed))declared.push(String(reviewed));
 const powers=declared.map(raw=>{
  const match=raw.match(/^(\d+(?:\.\d+)?)\s*(?:kW)?$/i);
  return match&&Number.isFinite(Number(match[1]))&&Number(match[1])>0?Number(match[1]):null;
 });
 const unique=new Set(powers);
 const valid=unique.size===1&&!unique.has(null);
 return {power:valid?powers[0]:null,conflict:declared.length>0&&!valid};
}
export function backfillDraft(input,nodeId,matched,view){
 const draft=normalizeStepOne(input),node=draft.processRoutes.nodes.find(n=>n.id===nodeId);if(!node||!['卷式纳滤','卷式反渗透'].includes(node.type))throw Error('请选择卷式压力膜工艺节点');
 node.review||={};node.review.values||={};const applied=[],pending=[...matched.pending];
 const put=(scope,key,value,sources)=>{
  const target=scope==='global'?draft.values:scope==='node'?node.values:scope==='nodeNote'?node.notes:node.review.values;
  if(!present(value))return;if(present(target[key])&&target[key]!==String(value)){pending.push({key:scope+':'+key,reason:'已有填写与资料或规则结果不同，保留原值待确认',current:target[key],proposed:String(value),sources});return;}
  if(!present(target[key])){target[key]=String(value);applied.push({targetId:scope+':'+key,value:String(value),sources});if(scope==='review')node.review.caseLinks=caseLinkKeys(node.review.caseLinks).filter(k=>k!==key);}
 };
 for(const p of matched.proposed)if(!p.conflict)put(p.targetId.split(':')[0],p.targetId.split(':')[1],p.value,[{source:p.source,ref:p.sourceRef,value:p.value}]);
 const components=eligibleSourceComponents(view).filter(c=>info(c).owner==='supplier'),fm=components.filter(c=>info(c).type==='FM'),tags=fm.flatMap(c=>c.tags);
 if(fm.length&&new Set(tags).size===tags.length&&!fm.some(c=>!info(c).valid))put('review','shells',tags.length,[{source:'drawing',viewId:view.id,sourceIds:fm.map(c=>c.id),rule:'唯一膜壳位号计数'}]);
 const cores=fm.map(coreCount);if(cores.length&&cores.every(n=>n!==null)&&new Set(cores).size===1)put('review','cores',cores[0],[{source:'drawing',sourceIds:fm.map(c=>c.id),rule:'各膜壳明确CORES/装芯数属性一致'}]);
 for(const [code,index]of Object.entries({'3':0,'5':1,'6':3,'1':5})){
  const pumps=components.filter(c=>info(c).type==='PK'&&info(c).code===code),all=pumps.flatMap(c=>c.tags);if(!pumps.length||new Set(all).size!==all.length)continue;
  put('review','pump'+index+'Count',all.length,[{source:'drawing',sourceIds:pumps.map(c=>c.id),rule:'唯一泵位号计数；未假定备用配置'}]);
  const powers=pumps.map(c=>sourceMotorPower(c));
  if(powers.some(m=>m.conflict)||new Set(powers.map(m=>m.power).filter(present)).size>1){
   pending.push({key:'review:pump'+index+'Power',reason:'图示泵功率数值或单位未能归为同一额定功率，需按位号核实',sources:pumps.map(c=>({source:'drawing',id:c.id,tags:c.tags,values:attr(c,motorPowerKeys)}))});
  }
  for(const [suffix,keys]of [['Model',['MODEL','型号']],['Flow',['FLOW','流量']],['Head',['HEAD','扬程']],['Power',motorPowerKeys],['Material',['MATERIAL','材质']],['Brand',['BRAND','品牌']]]){
   const values=pumps.map(c=>suffix==='Power'?sourceMotorPower(c).power:one(attr(c,keys)));
   if(!values.every(present)||new Set(values).size!==1)continue;
   let value=String(values[0]);
   if(suffix==='Flow'||suffix==='Head'){
    const unit=suffix==='Flow'?'m[³3]/(?:h|hr)':'m';
    const match=value.match(new RegExp('^(\\d+(?:\\.\\d+)?)\\s*(?:'+unit+')?$','i'));
    if(!match)continue;
    value=match[1];
   }
   const sources=pumps.map(c=>{
    const actual=c.technicalAttributes.filter(a=>keys.includes(a.key.toUpperCase()));
    return {source:'drawing',sourceIds:[c.id],attribute:actual[0].key,attributes:actual};
   });
   put('review','pump'+index+suffix,value,sources);
  }
 }
 // Apply only executable, already documented rules. Incomplete conditions do
 // not select a core count, brand, actual pressure or a pump model.
 const v=effectiveValues(draft,node),plan=deriveCaseWorkflow(v,node.review.values);
 for(const [key,value]of Object.entries(plan.proposals))put('review',key,value,[{source:'case/guideline',rule:plan.sources[key]}]);
 pending.push(...plan.pending.map(reason=>({key:'selection',reason})),...plan.conflicts.map(reason=>({key:'selection-conflict',reason})));
 const output=normalizeStepOne(draft);pending.push(...stepOneIssues(output).map(i=>({key:i.key,reason:i.message+'；原资料缺少明确填写值，保留待确认'})));
 return{draft:output,applied,pending,issues:matched.issues};
}
const onLine=(p,l,epsilon)=>Math.abs(Math.hypot(p.x-l.a.x,p.y-l.a.y)+Math.hypot(p.x-l.b.x,p.y-l.b.y)-Math.hypot(l.a.x-l.b.x,l.a.y-l.b.y))<=epsilon;
function pipeInputs(c,view){
 const epsilon=Math.max(view.bounds[2]-view.bounds[0],view.bounds[3]-view.bounds[1],1)*1e-6;
 const ports=(c.portConnections||[]).map(p=>p.position),tagSet=new Set(c.tags);
 return view.components.filter(p=>p.id!==c.id&&(p.technicalAttributes||[]).some(a=>/^(DN|管径)$/i.test(a.key))&&((p.technicalAttributes||[]).some(a=>/^(FROM_TAG|TO_TAG)$/i.test(a.key)&&tagSet.has(a.value))||ports.some(point=>(p.geometry||[]).some(l=>l.type==='line'&&onLine(point,l,epsilon)))));
}
// Drawing attributes belong to the tagged component. Nominal ratings, system
// design pressure and differential pressure do not supply a valve sizing duty.
function valveAttribute(component, field, chineseLabel, defaultUnit){
 const values=[];
 for(const a of component.technicalAttributes||[]){
  if(a.key.toUpperCase()!==field&&a.key!==chineseLabel)continue;
  const match=a.value.trim().match(/^(\d+(?:\.\d+)?)\s*(bar|MPa|kPa|dB)?$/i);
  const unit=match&&(match[2]||(a.key.toUpperCase()===field?defaultUnit:'')).toLowerCase();
  const factor=defaultUnit==='bar'?{bar:1,mpa:10,kpa:0.01}[unit]:unit==='db'?1:undefined;
  if(!match||!factor)return null;
  values.push(Number(match[1])*factor);
 }
 return values.length&&values.every(v=>Number.isFinite(v)&&Math.abs(v-values[0])<1e-9)?values[0]:null;
}
function sourceValveNoise(component,declared){
 const pressure=valveAttribute(component,'VALVE_SIZING_PRESSURE_BAR','比例调节阀选型压力','bar');
 const noise=valveAttribute(component,'MANUFACTURER_NOISE_DB','厂家噪声指标','dB');
 const source={source:'研发准则正文32页第3项、37页第11–12项',componentId:component.id,sizingPressureBar:pressure,manufacturerNoiseDb:noise};
 const pieces=[],issues=[];
 if(noise!==null)pieces.push('厂家噪声指标'+noise+'dB');
 if(pressure===null){
  issues.push('比例调节阀降噪适用条件待核：缺本阀唯一明确的选型压力');
 }else{
  pieces.push('本阀选型压力'+pressure+'bar');
  if(pressure>40){
   pieces.push('要求两级或多级降噪，噪声<80dB');
   const specifiedSingle=declared.split(/[，,；;。\n]/).some(p=>/单级/.test(p)&&!/不|非|禁|候选|待|拟|或|是否|要求|建议|两级|二级|多级/.test(p));
   if(specifiedSingle)issues.push('图示单级与降噪级数要求冲突');
   if(noise===null)issues.push('本阀厂家噪声指标待确认');
   else if(noise>=80)issues.push('本阀厂家噪声指标未达到小于80dB的要求');
  }
 }
 return {source,pieces,issues,conflict:pressure>40&&issues.some(i=>i.includes('冲突')||i.includes('未达到'))};
}

export function sourceComponentSpec(c,view,values,reviewedPower){
 const i=info(c),connected=pipeInputs(c,view),direct=key=>one(attr(c,key)),inherited=key=>one([...new Set(connected.flatMap(p=>attr(p,key)))]);
 const model=direct(['MODEL','型号']),spec=direct(['SPEC','规格','规格型号','SIZE']),tokens=model+'；'+spec;
 const ownDN=direct(['DN','管径'])||one([...new Set(tokens.match(/\bDN\s*\d+(?:\.\d+)?\b/gi)||[])]).replace(/\s/g,''),ownPN=direct(['PN','压力等级'])||one([...new Set(tokens.match(/\bPN\s*\d+(?:\.\d+)?\b/gi)||[])]).replace(/\s/g,'');
 const size=value=>/^\d+(?:\.\d+)?$/.test(value)?'DN'+value:/^DN\s*\d+(?:\.\d+)?$/i.test(value)?value.toUpperCase().replace(/\s/g,''):/^\d+(?:\.\d+)?\s*(?:[\"″]|in)$/i.test(value)?value.replace(/\s/g,'').replace(/″|in$/i,'\"'):'';const rating=value=>/^(?:PN\s*)?\d+(?:\.\d+)?$/i.test(value)?'PN'+value.replace(/^PN\s*/i,''):'';
 const sourceDN=ownDN||inherited(['DN','管径']),sourcePN=ownPN||inherited(['PN','压力等级']),dn=size(sourceDN),pn=rating(sourcePN);
 const valve=['VP','VB','VC','VR','VS','VE','VG','SV','FB'].includes(i.type),instrument=['PI','PT','PIT','TI','TT','TIT','FI','FT','FIT','LT','LIT','LI','CIT','YIT','DIT','NIT','ORP'].includes(i.type),pressureInstrument=pressureInstrumentTypes.has(i.type),pieces=[model,spec],issues=[];
 const ruleSources=[];
 if(i.valid&&i.owner==='supplier'&&i.type==='FB'&&i.code==='4'){
  const precision=feedBagPrecision(values.F10,[model,spec].join('；'));
  if(precision){
   if(precision.appendRequirement)pieces.unshift(precision.requirement);
   ruleSources.push(precision.source);
   if(precision.conflict)issues.push(precision.conflict);
   if(/芯式|滤芯式|篮式|Y型|Y形/i.test(model+' '+spec))issues.push('图示型式与进料袋式过滤器要求不一致，待确认');
  }
 }
 const range=instrument?direct(['RANGE','量程','测量范围']):'';
 if(range)pieces.push(range);
 if(pressureInstrument){
  if(!hasPressureMeasurementRange(spec,model,range))pieces.unshift('量程待确认');
  else if(hasPressureMeasurementRange(spec))pieces.reverse();
 }
 if(['PK','FM','FB'].includes(i.type)&&!model)issues.push('厂家型号待确认');
 if(i.type==='FM'){const cores=coreCount(c)??num(values.selectedCores);if(Number.isSafeInteger(cores)&&cores>0)pieces.push('每壳'+cores+'芯');else issues.push('装芯数待确认');}
 if((valve||i.type==='PK'||i.type==='FM')&&dn)pieces.push(dn);
 if(pn)pieces.push('承压要求'+pn);else if(valve||instrument||['PK','FM'].includes(i.type))issues.push('本区段承压待确认');
 if(valve&&ownDN&&inherited(['DN','管径'])&&size(ownDN)!==size(inherited(['DN','管径'])))issues.push('部件管径与相连管段不一致，待确认');if(ownPN&&inherited(['PN','压力等级'])&&rating(ownPN)!==rating(inherited(['PN','压力等级'])))issues.push('部件承压与相连管段不一致，待确认');if(valve&&!dn)issues.push('管径待确认');if(instrument)issues.push(pressureInstrument||hasDeclaredTemperatureSpan(i.type,range,spec)?'安装接口待确认':'量程/安装接口待确认');if(i.type==='VC')issues.push('实际通径及两工况适用性待确认');
 const valveNoise=i.valid&&i.owner==='supplier'&&i.type==='VC'?sourceValveNoise(c,tokens):null;
 if(valveNoise){pieces.push(...valveNoise.pieces);issues.push(...valveNoise.issues);ruleSources.push(valveNoise.source);}
 // This rule uses the equipment design pressure. Component PN and the
 // instrument's measurement range are separate characteristics.
 if(i.valid&&i.owner==='supplier'&&i.type==='PI'&&num(values.F14)>=40){
  if(!/径向/.test(tokens))pieces.push(/轴向/.test(tokens)?'图示轴向，按高压压力表径向优先要求复核安装':'优先径向安装（安装形式待确认）');
  ruleSources.push({source:'研发准则正文37页第21项',field:'F14',designPressureBar:num(values.F14)});
 }
 if(i.valid&&i.owner==='supplier'&&['PT','PIT'].includes(i.type)&&values.selectionMedium==='发酵液'){
  if(!(/平齐膜片|齐平膜片/.test(tokens)&&/螺纹/.test(tokens)))pieces.push('优先平齐膜片螺纹接口（具体接口待确认）');
  ruleSources.push({source:'研发准则正文37页第22项',field:'selectionMedium',medium:'发酵液'});
 }
 const directMaterial=direct(['MATERIAL','材质']),lineMaterial=inherited(['MATERIAL','材质']),scopeRole=i.code==='1'&&valve?'cipSelect':roles[i.code],scoped=scopeRole?contactMaterial({id:scopeRole},{},null,[],values,true):null;
 const material=directMaterial||lineMaterial||((valve||instrument&&i.code!=='1')?scoped?.material:'')||'',materialSources=directMaterial?[c.id]:lineMaterial?connected.map(p=>p.id):scoped?.sources||[];
 if(directMaterial&&lineMaterial&&directMaterial!==lineMaterial)issues.push('部件材质与相连管段材质不同，待确认');
 const wall=dn&&pn?qualifiedPipeWall({size:dn,pressure:pn,material}):null;
 if(wall&&connected.length)pieces.push('关联管路壁厚'+wall.thickness+'mm（原表参考）');
 const brand=direct(['BRAND','品牌']);
 const motor=i.type==='PK'?sourceMotorPower(c,reviewedPower):null;
 if(motor?.conflict)issues.push('泵功率来源数值或单位不一致，待确认');
 if(motor?.power)pieces.push(motorPowerSpec(motor.power));
 const costSpec=motor?motorPowerSpec(motor.power):accessoryCostSpec({type:i.type,declared:[...new Set([model,spec].filter(Boolean))].join('，'),range:instrument?range:'',
  size:valve?dn:instrument&&ownDN?size(ownDN):'',pressure:pn,pressureLabel:ownPN?'图示耐压':'管段耐压',pendingValvePressure:valve,conflict:issues.some(s=>s.includes('不一致'))});
 return{...(motor?{power:motor.power}:{}),...(costSpec?{costSpec:valveNoise?.conflict?costSpec+'，降噪选型待核':costSpec}:{}),model:[...new Set([...pieces.filter(Boolean),...issues])].join('；')||'规格型号待确认',material,brand,specIssues:issues,specSources:[...ruleSources,{source:'drawing',componentId:c.id,attributes:c.technicalAttributes||[]},...connected.map(p=>({source:'connected-pipe-attributes',componentId:p.id,attributes:p.technicalAttributes}))],materialSources,wallReference:wall,engineeringSelected:false};
}
export function reconstructedLedger(base,draft,node,result){
 if(result.nodeId!==node.id)throw Error('回填工艺节点不一致');
 const view=result.view,values={...effectiveValues(draft,node),selectedCores:node.review?.values?.cores,selectionMedium:node.review?.values?.selectionMedium,sel_cipPipeMaterial:node.review?.values?.sel_cipPipeMaterial},components=eligibleSourceComponents(view),own=components.filter(c=>info(c).owner!=='customer'),allTags=own.flatMap(c=>c.tags),duplicates=new Set(allTags.filter((t,i)=>allTags.indexOf(t)!==i)),entries=[],parts=[];
 const coil=['卷式纳滤','卷式反渗透'].includes(node.type);
 const review=node.review?.values||{};
 const groups=new Map();
 // A role-wide value can identify an individual pump only when a single
 // unambiguous supplier tag occupies that role in this drawing view.
 const roleCounts=new Map();
 for(const c of own){
  const part=info(c);
  if(part.type==='PK')roleCounts.set(part.code,(roleCounts.get(part.code)||0)+Math.max(1,c.tags.length));
 }
 for(const c of own){const i=info(c),module=processModules.find(m=>m.code===i.code),uniquePump=i.type==='PK'&&i.valid&&i.owner==='supplier'&&c.tags.length===1&&!duplicates.has(c.tags[0])&&roleCounts.get(i.code)===1,reviewedPower=uniquePump?node.review?.values?.['pump'+pumpIndex(i.code)+'Power']:undefined,spec=sourceComponentSpec(c,view,values,reviewedPower),name=i.type==='PK'?({'3':'输料泵','5':'增压泵','6':'循环泵','1':'清洗泵'}[i.code]||'泵'):c.connectionProof?.kind==='instrument-isolation'?'仪表检修阀':names[i.type]||'待确认部件';
  if(coil&&i.type==='FM'){
   const declared=[...new Set(attr(c,['MODEL','型号','SPEC','规格','规格型号','SIZE']))];
   const drawingConnections=spec.specIssues.some(issue=>issue.includes('不一致'))||/承压要求PN|(?:^|；)DN\d/.test(spec.model);
   spec.costSpec=drawingConnections?spec.model:declared.join('，')||coilCostSpecs(values,{...review,cores:coreCount(c)??review.cores}).housing;
  }
  if (['LI','LT','LIT'].includes(i.type)) {
   const scope=one(attr(c,['SUPPLY_SCOPE','供货范围']));
   spec.levelSupplyScope=i.valid&&i.owner==='supplier'&&['separate','我方独立供货','独立供货'].includes(scope)?'separate':'signal-only';
  }
  const valid=i.valid&&!c.tags.some(t=>duplicates.has(t)),qty=valid?(c.tags.length||1):null,key=JSON.stringify([module?.code||'?',name,spec.model,spec.material,spec.brand,...(spec.levelSupplyScope?[spec.levelSupplyScope]:[])]);
  if(!groups.has(key))groups.set(key,{module,name,spec,components:[],quantity:0,valid:true});const g=groups.get(key);g.components.push(c);g.valid&&=valid;g.quantity+=qty||0;
  for(const tag of c.tags.length?c.tags:[null])parts.push({id:c.tags.length>1?c.id+'@'+tag:c.id,tag,type:i.type,pumpIndex:i.type==='PK'?pumpIndex(i.code):null,cores:coreCount(c),metadata:c.metadata||{},sourceIds:[c.id],origin:'uploaded-drawing'});
 }
 for(const [key,g]of groups){const sourceIds=g.components.map(c=>c.id),tags=g.components.flatMap(c=>c.tags);entries.push({key:'source-'+hash(key).slice(0,18),row:null,section:g.module?.name||'工艺归属待确认',moduleCode:g.module?.code||null,name:g.name,unit:['PK','FC','FB','TK','HZ','HE','ST'].includes(info(g.components[0]).type)?'台':info(g.components[0]).type==='FM'?'根':'个',...g.spec,quantity:g.valid?g.quantity:null,configuration:g.valid?'design':'missing-data',quantityMode:'source-drawing-count',quantityBasis:g.valid?'本视图唯一图元、位号及明确连接证明独立计数；不是实装或采购批准':'重复位号、范围或工艺归属不明确，数量待确认',partIds:parts.filter(p=>p.sourceIds.some(id=>sourceIds.includes(id))).map(p=>p.id),tags,sourceIds,sourceEvidence:{viewId:view.id,sourceIds,tags,dxfSha256:result.sources.dxfSha256},unitPrice:null,priceSource:'',amount:null,referenceMaterial:null,catalogReference:false});}
 const fm=own.filter(c=>info(c).type==='FM'),cores=num(node.review?.values?.cores),coreValues=fm.map(c=>coreCount(c)??(Number.isSafeInteger(cores)&&cores>0?cores:null));
 if(fm.length){const valid=coreValues.every(n=>n!==null)&&fm.every(c=>info(c).valid&&!c.tags.some(t=>duplicates.has(t))),quantity=valid?fm.reduce((sum,c,i)=>sum+coreValues[i]*c.tags.length,0):null;
  entries.push({key:'source-membrane-cores',row:null,section:'内循环与膜组模块',moduleCode:'6',name:'膜元件',...(coil?{costSpec:coilCostSpecs(values,review).element}:{}),model:coilDesignSpec(values,node.review?.values||{},coilChannelDuty(values,node.review?.values||{})),material:'',brand:'',unit:'支',quantity,configuration:valid?'design':'missing-data',quantityMode:'source-drawing-cores',quantityBasis:'逐壳明确装芯数，或本项目有条件依据的选用装芯数×本视图膜壳数；仅设计用量，非实装证明',partIds:fm.map(c=>c.id),tags:fm.flatMap(c=>c.tags),sourceIds:fm.map(c=>c.id),sourceEvidence:{viewId:view.id,sourceIds:fm.map(c=>c.id),cores:coreValues,dxfSha256:result.sources.dxfSha256},unitPrice:null,priceSource:'',amount:null});
 }
 const count=num(values.deviceCount),validCount=Number.isSafeInteger(count)&&count>0,codes=new Set(own.filter(c=>['PK','FM','FB','TK','VP','VB','VC','VR','VS','VE','VG','SV'].includes(info(c).type)).map(c=>info(c).code));
 for(const module of processModules.filter(m=>codes.has(m.code))){const role=module.code==='1'?'cipSelect':roles[module.code],material=role?contactMaterial({id:role},{},null,[],values,true).material:'';entries.push({key:'source-piping-'+module.code,row:null,name:'管路',section:module.name,moduleCode:module.code,piping:true,partType:'PIPESET',model:'按本模块工艺设计；未明确管径、壁厚、长度及连接件仍待确认',material,brand:'',quantity:validCount?count:null,unit:'套',configuration:validCount?'design':'missing-data',quantityMode:'module-device-count',quantitySource:{key:'deviceCount',value:validCount?count:null},quantityBasis:'按已确认用户规则，本工艺模块管路套数等于台数；不将图长、法兰、卡箍累加为套数',partIds:[],tags:[],sourceIds:[],unitPrice:null,priceSource:'',amount:null});}
 for(const [key,name,section,model]of [['source-frame','框架','内循环与膜组模块','结构尺寸、材质待确认'],['source-control','控制系统','电气与控制模块',draft.values.C20||'控制配置待确认']])entries.push({key,row:null,name,section,moduleCode:name==='框架'?'6':null,model,material:'',brand:'',quantity:validCount?count:null,unit:'套',configuration:validCount?'design':'missing-data',quantityMode:'module-device-count',quantitySource:{key:'deviceCount',value:validCount?count:null},quantityBasis:'按已确认用户规则，数量等于本工艺模块台数；型号和制造条件独立待确认',partIds:[],tags:[],sourceIds:[],unitPrice:null,priceSource:'',amount:null});
 const context={id:result.id,nodeId:node.id,sources:result.sources,viewId:view.id,fieldProvenance:result.applied,pending:result.pending,issues:result.issues};
 return{...base,revision:SOURCE_BACKFILL_REVISION,id:'equipment-source-'+hash([base.id,context,entries]),profile:SOURCE_BACKFILL_PROFILE,parts,entries:groupByProcessModule(entries),piping:{...base.piping,pipes:(base.piping?.pipes||[]).filter(p=>!p.source?.startsWith('自动参考选径；')),scope:'source-reconstruction'},moduleDeviceCount:validCount?count:null,sourceBackfill:context,commercialRevision:hash(entries.map(e=>[e.key,null])),engineeringApproved:false};
}
