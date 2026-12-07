import {coilClass,trialHousing} from '../shared/membrane-pressure-class.mjs';
import {networkEditor} from './membrane-network-editor.mjs';
import {unusedBalanceInput} from '../shared/membrane-step-one.mjs';
import {compareStandard} from '../shared/membrane-standard-design.mjs';
import {syncProductArea,productCheck} from '../shared/membrane-research.mjs';
import {deriveCaseWorkflow,caseLinkedKeys,refreshCasePipes,resolveCasePipes} from '../shared/membrane-case-workflow.mjs';
import {mountCaseWorkflowPanel} from './membrane-case-workflow-panel.mjs';
import {coilCaseDesign,projectFluxBasis} from '../shared/membrane-case-design.mjs';
import {projectModuleOptions} from './membrane-module-options.mjs';
import {moduleTypes as acceptedModuleTypes} from '../shared/membrane-step-one.mjs';
import {bindReviewValues} from '../shared/membrane-review-state.mjs';
import {mountGuidelinePanel} from './membrane-guideline-panel.mjs';
import {pumpConnectionOptions,pumpConnectionIndexes} from '../shared/membrane-pump-connection.mjs';
import {mountSelectionPanel} from './membrane-selection-panel.mjs';
import {mountModuleConditions} from './membrane-module-materials.mjs';
import {knownPipeDesign,knownSelectionChecks} from '../shared/membrane-known-rules.mjs';
import {coilModelSelection,shellFlowRating} from '../shared/membrane-coil-selection.mjs';
import {mountPipingEditor} from './membrane-piping-editor.mjs';
import {otherEquipmentCatalog} from '../shared/membrane-bom.mjs';
import {catalog} from "../shared/membrane-step-one-catalog.mjs";
import {coilReviewResults,moduleScopedFields,moduleConditions} from "../shared/membrane-step-one.mjs";
import {equipmentLedger,equipmentExtraFields,pipeKinds} from "../shared/membrane-equipment.mjs";
const EQUIPMENT_CATALOG=catalog.equipmentCatalog;
function calculateEquipmentReview(profile,values,state,computed={}){
 const number=x=>typeof x==='string'&&x.trim()!==''&&Number.isFinite(Number(x))?Number(x):null;
 const n=k=>number(state[k]),v=k=>n('v_'+k),l=k=>number(values['pub_'+k]??values[k]);
 const ok=x=>x!==null&&Number.isFinite(x),pos=x=>ok(x)&&x>0,nn=x=>ok(x)&&x>=0,int=x=>Number.isSafeInteger(x)&&x>=0;
 const mul=(...xs)=>xs.every(nn)?xs.reduce((a,b)=>a*b,1):null,div=(a,b)=>nn(a)&&pos(b)?a/b:null;
 const c=k=>ok(computed[k])?computed[k]:null;
 const req={...Object.fromEntries(Object.entries(values).map(([k,x])=>[k.replace(/^pub_/,''),number(x)])),...computed};
 const findings=[],special=[],field=(key,message)=>findings.push({key,message}),show=(label,value,unit)=>special.push({label,value,unit});
 const r=(id,key)=>n('r_'+id+'_'+key);
 const k=profile.kind;
 if(k==='ceramic'){
  const basis=state.areaBasis;req.requiredArea=basis==='factor'?c('factorArea'):basis==='recovery'?c('F15'):basis==='manual'?v('manualArea'):null;
  if(!['factor','recovery','manual'].includes(basis))field('areaBasis','请选择本次采用的面积需求口径');
  const per=v('perHousing'),housings=r('membrane','running'),series=v('series'),groups=v('groups'),count=mul(per,housings),area=mul(count,l('F11'));
  req.selectedArea=area;req.ceramicCapacity=mul(per,l('F11'));
  const paths=div(count,series),perGroup=div(paths,groups);
  if(pos(count)&&pos(series)&&!int(paths))field('v_series','元件数量不能按填写的串联支数组成完整流路');
  if(pos(paths)&&pos(groups)&&!int(perGroup))field('v_groups','流路不能平均分配到填写的循环组数；不同组请分节点核对');
  const single=div(mul(v('channels'),v('channelArea'),v('velocity'),3600),1e6);
  req.circulation=int(perGroup)&&pos(perGroup)?mul(single,paths):null;req.groups=groups;
  const elementLoss=mul(v('elementDP'),series),otherLoss=v('otherDP');
  req.circulationHead=div(nn(elementLoss)&&nn(otherLoss)?(elementLoss+otherLoss)*1000:null,mul(v('rho'),9.81));
  req.feedDuty=v('feedDuty');req.cipFlow=div(mul(v('cipVolume'),60),v('cipMinutes'));
  const pin=v('pin'),pout=v('pout'),pp=v('permeateP'),tmp=[pin,pout,pp].every(ok)?(pin+pout)/2-pp:null;
  show('本次采用所需膜面积',req.requiredArea,'m²');show('运行陶瓷元件数量',count,'支');show('配置有效膜面积',area,'m²');show('每组并联流路数',int(perGroup)?perGroup:null,'路');show('单流路错流循环量',single,'m³/h');show('每组循环泵需求流量',div(req.circulation,groups),'m³/h');show('循环回路需求扬程',req.circulationHead,'m');show('计算TMP',tmp,'bar');
  if(ok(tmp)&&tmp<0)field('v_permeateP','TMP为负，请核对压力口径与运行方式');
  if(ok(tmp)&&pos(v('allowedTMP'))&&tmp>v('allowedTMP'))field('v_allowedTMP','计算TMP超过填写的陶瓷膜允许值');
  if(nn(pin)&&nn(pout)&&pos(v('shellRating'))&&Math.max(pin,pout)>v('shellRating'))field('v_shellRating','膜组压力超过填写的膜壳允许压力');
  if(nn(pin)&&nn(pout)&&pout>pin)field('v_pout','膜组出口压力高于入口，请核对测点');
 }else if(k==='hollow'){req.requiredArea=v('manualArea');}
 else if(k==='media'){req.bwDuty=mul(c('bwFlow'),v('bwSimultaneous'));req.bwStorage=mul(c('bwVolume'),v('bwSimultaneous'),v('storedBackwashes'));}
 else if(k==='resin'){req.regenDuty=div(mul(c('regenLiquid'),60),v('regenMinutes'));req.rinseDuty=div(mul(c('rinseLiquid'),60),v('rinseMinutes'));}
 else if(k==='freeze'){
  const rate=l('crystalRate');const salt=rate===0?0:pos(rate)?div(mul(rate,v('crystalHeat')),3600):null;
  req.fullCold=[c('coldSubtotal'),salt,v('extraCold')].every(nn)?c('coldSubtotal')+salt+v('extraCold'):null;
  if(pos(rate)&&!pos(v('crystalHeat')))field('v_crystalHeat','析出晶体时需要实际物系的结晶释热数据');
  show('盐/溶质结晶热负荷',salt,'kW');show('计入补充项的设计冷负荷',req.fullCold,'kW');
 }else if(k==='mbr'){
  req.bioAir=div(l('oxygen'),v('effectiveOxygen'));
  req.scourAir=mul(r('membrane','capacity'),r('membrane','running'),v('sad'));
  show('生化供氧折算风量',req.bioAir,'Nm³/h');show('按选用膜面积的擦洗风量',req.scourAir,'Nm³/h');
 }else if(k==='clarifier'){
  req.rapidVolume=div(mul(l('peak'),l('mixTime')),60);
  const eff=div(v('mixEfficiency'),100);
  req.rapidMixerPower=div(mul(v('mu'),v('rapidG'),v('rapidG'),req.rapidVolume),mul(1000,eff));
  req.flocMixerPower=div(mul(v('mu'),v('flocG'),v('flocG'),c('flocVolume')),mul(1000,eff));
  show('快速混合有效容积',req.rapidVolume,'m³');show('快速混合估算输入功率下限',req.rapidMixerPower,'kW');show('絮凝估算输入功率下限',req.flocMixerPower,'kW');
 }else if(k==='press'){
  req.chamberTotal=div(c('cakeVolume'),c('cycles'));
  req.pressFeed=div(mul(l('feedDaily'),60),mul(c('cycles'),v('fillMinutes')));
  req.cakeConveyor=div(c('wetDaily'),v('dischargeHours'));
  if(pos(v('fillMinutes'))&&pos(l('cycle'))&&v('fillMinutes')>l('cycle')*60)field('v_fillMinutes','进料时间不能超过完整压滤周期');
 }
 for(const f of profile.variables){
  if(f.key==='manualArea'&&k==='ceramic'&&state.areaBasis!=='manual')continue;
  if(f.key==='crystalHeat'&&k==='freeze'&&l('crystalRate')===0)continue;
  const x=v(f.key);if(!ok(x))field('v_'+f.key,'请填写'+f.label);
  else if(f.integer&&(!int(x)||x===0))field('v_'+f.key,f.label+'应为正整数');
  else if(f.key!=='permeateP'&&x<0)field('v_'+f.key,f.label+'不能为负数');
  else if(['rho','series','groups','channels','channelArea','velocity','allowedTMP','shellRating','effectiveOxygen','mixEfficiency','regenMinutes','rinseMinutes','cipMinutes','fillMinutes','dischargeHours'].includes(f.key)&&x<=0)field('v_'+f.key,f.label+'应大于0');
  if(f.key==='mixEfficiency'&&ok(x)&&x>100)field('v_mixEfficiency','效率不能超过100%');
 }
 const rows=[];let knownInstalled=0,knownRunning=0,missingPower=0;
 for(const spec of profile.rows){
  const id=spec.key,p='r_'+id+'_',issues=[],bad=(f,msg)=>issues.push({key:p+f,message:spec.label+'：'+msg});
  const installed=r(id,'installed'),running=r(id,'running');
  if(state[p+'excluded']==='yes'){if(!(state[p+'reason']||'').trim())bad('reason','请填写不配置或共用设备的理由及引用位号');rows.push({id,excluded:true,issues});continue;}
  for(const f of ['model','evidence','condition'])if(!(state[p+f]||'').trim())bad(f,'请填写'+({model:'型号/厂家',evidence:'选型数据表或曲线依据',condition:'材质、介质相容性及工况核对说明'}[f]));
  if(!int(installed)||installed<=0)bad('installed','安装数量应为正整数');
  if(!int(running)||running<=0)bad('running','本工况运行数量应为正整数');
  if(int(installed)&&int(running)&&running>installed)bad('running','运行数量不能超过安装数量');
  const linkedCount=(['ed','bmed'].includes(k)&&id==='stack')?l('stacks'):(k==='edi'&&id==='module')?l('parallel'):(k==='media'&&id==='filter'||k==='resin'&&id==='column'||k==='clarifier'&&id==='clarifier')?l('online'):null;
  if(pos(linkedCount)&&int(running)&&running!==linkedCount)bad('running','选用运行数量与左侧设计数量不一致，请同步核对上游工况和配套设备');
  if(k==='ceramic'&&id==='circulation'&&pos(v('groups'))&&int(running)&&running!==v('groups'))bad('running','当前按每个相同循环组一台运行泵核对，泵数应等于循环组数；其他配置需单独计算');
  const minimum=spec.minimum?req[spec.minimum]:null;
  if(pos(minimum)&&int(running)&&running<minimum)bad('running','运行数量少于本工艺要求的 '+minimum);
  let duty=spec.requirement?(ok(req[spec.requirement])?req[spec.requirement]:null):r(id,'duty');
  let capacity=k==='ceramic'&&id==='membrane'?req.ceramicCapacity:r(id,'capacity');
  let theoreticalPower=null,requiredHead=null,voltageNeed=null,currentNeed=null;
  if(spec.kind==='rectifier'){
   const ser=r(id,'series'),par=r(id,'parallel'),cv=r(id,'voltage'),ci=r(id,'current');
   const loadV=l('voltage'),loadI=k==='edi'?l('current'):c('current'),loads=k==='edi'?l('parallel'):l('stacks');
   voltageNeed=mul(loadV,ser);currentNeed=mul(loadI,par);capacity=div(mul(cv,ci),1000);
   for(const [f,x]of [['series',ser],['parallel',par]])if(!int(x)||x<=0)bad(f,'串并联负载数量应为正整数');
   for(const [f,x]of [['voltage',cv],['current',ci]])if(!pos(x))bad(f,'请填写有效额定电压/电流');
   if(pos(voltageNeed)&&pos(cv)&&cv<voltageNeed)bad('voltage','额定电压不足');
   if(pos(currentNeed)&&pos(ci)&&ci<currentNeed)bad('current','额定电流不足；总功率足够不能代替电流校核');
   const coverage=mul(ser,par,running);if(pos(loads)&&pos(coverage)&&coverage!==loads)bad('parallel','实际串并联连接数与运行负载数不一致，需核对接线分配');
   const efficiency=r(id,'efficiency');if(!pos(efficiency)||efficiency>100)bad('efficiency','整流效率应在0–100%之间且大于0');theoreticalPower=pos(efficiency)&&efficiency<=100?div(duty,div(efficiency,100)):null;
  }
  if(spec.kind==='pump'){
   requiredHead=k==='ceramic'&&id==='circulation'?req.circulationHead:r(id,'dutyHead');
   const ratedHead=r(id,'head'),ep=r(id,'pumpEfficiency'),em=r(id,'motorEfficiency');
   if(!pos(requiredHead))bad('dutyHead','需要有效的工况扬程/回路压降');if(!pos(ratedHead))bad('head','请填写厂家曲线在所选流量处的可用扬程');
   if(pos(requiredHead)&&pos(ratedHead)&&ratedHead<requiredHead)bad('head','同一工作点的可用扬程不足');
   for(const [f,x]of [['pumpEfficiency',ep],['motorEfficiency',em]])if(!pos(x)||x>100)bad(f,'效率应在0–100%之间且大于0');
   theoreticalPower=pos(ep)&&ep<=100&&pos(em)&&em<=100?div(mul(v('rho'),9.81,duty,requiredHead),mul(3600000,div(ep,100),div(em,100))):null;
  }else if(spec.kind==='refrigerator'){
   const cop=r(id,'cop');if(!pos(cop))bad('cop','请填写实际工况COP');theoreticalPower=div(duty,cop);
  }else if(k==='clarifier'&&['rapidMixer','flocMixer'].includes(id))theoreticalPower=req[id+'Power'];
  if(!nn(duty))bad('duty',spec.requirement?'上游设计条件未完整，无法计算设备需求':'请填写本工况需要的总能力');
  if(!pos(capacity))bad('capacity','请填写有效的单机能力');
  const validCounts=int(installed)&&installed>0&&int(running)&&running>0&&running<=installed;
  const available=validCounts?mul(capacity,running):null,needed=div(duty,capacity),minimumCount=nn(needed)?Math.max(Math.ceil(needed-1e-10),pos(minimum)?Math.ceil(minimum):0):null;
  if(nn(duty)&&nn(available)&&available+1e-9<duty)bad('capacity','运行设备总能力不足');
  const electric=spec.kind!=='static',power=r(id,'power');
  if(electric){
   if(!pos(power)){bad('power','请填写单机额定电输入功率；不能把空白当0');missingPower++;}
   else {if(int(installed)&&installed>0)knownInstalled+=power*installed;else missingPower++;if(validCounts)knownRunning+=power*running;else missingPower++;}
   if(pos(theoreticalPower)&&pos(power)&&pos(running)&&power*running+1e-9<theoreticalPower)bad('power','所选输入功率低于当前条件的计算下限');
  }
  if(spec.unit==='Nm³/h'&&!pos(r(id,'gasPressure')))bad('gasPressure','请填写厂家额定供气压力，并核对Nm³/h的基准状态');
  rows.push({id,duty,capacity,available,minimumCount,standby:validCounts?installed-running:null,margin:nn(available)&&nn(duty)?available-duty:null,theoreticalPower,requiredHead,voltageNeed,currentNeed,installedPower:electric&&int(installed)&&installed>0?mul(power,installed):null,runningPower:electric&&validCounts?mul(power,running):null,issues});
 }
 return{special,findings,rows,knownInstalled,knownRunning,missingPower,issues:[...findings,...rows.flatMap(x=>x.issues)]};
}

const PUBLIC_MODULE_CATALOG=catalog.publicCatalog;
import {calculatePublicModule} from "../shared/membrane-step-one-public-math.mjs";
function createProcessRoutes(root,saved,fields,globalValues,globalNotes,legacyReview,onChange,points){
 'use strict';
 const library=projectModuleOptions;
 const membranes=new Set(['中空超滤','陶瓷超滤','管式膜','DTRO','卷式纳滤','卷式反渗透']),coils=new Set(['卷式纳滤','卷式反渗透']);
 const processFields=fields.filter(f=>['process','factor-results','recovery-results'].includes(f.group));
 const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 // getRandomValues also works on the existing HTTP demonstration origin.
 const uid=()=>{const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');return 'route-'+[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');};
 const cleanStrings=v=>Object.fromEntries(Object.entries(v&&typeof v==='object'?v:{}).filter(([k,x])=>/^[a-zA-Z0-9_-]+$/.test(k)&&typeof x==='string'));
 const ids=new Set();
 function cleanNode(m={}){let id=/^route-[a-f0-9-]{36}$/.test(m.id)&&!ids.has(m.id)?m.id:uid();ids.add(id);return{id,type:acceptedModuleTypes.includes(m.type)?m.type:'',values:{...(!m.id?Object.fromEntries(moduleScopedFields.map(f=>[f.cell,''])):{}),...cleanStrings(m.values)},notes:cleanStrings(m.notes),review:m.review&&typeof m.review==='object'?m.review:{},drafts:m.drafts&&typeof m.drafts==='object'?m.drafts:{}};}
 const previous=Array.isArray(saved?.nodes)?saved.nodes:Array.isArray(saved?.sets)?saved.sets.flatMap(s=>(s.modules||[]).filter(m=>m.active!==false)):[];
 const network=structuredClone(saved?.network||{groups:[],links:[],assets:[]});
 const nodes=previous.slice(0,100).map(cleanNode),removed=[];
 const routeRoot=root.querySelector('#m-routes'),parameterRoot=root.querySelector('#m-module-parameters');
 const cards=new Map(),routeViews=new Map();let renderedCount=-1,validCount=0;
 const finite=n=>n!==null&&Number.isFinite(n),positive=n=>finite(n)&&n>0,nonnegative=n=>finite(n)&&n>=0,divide=(a,b)=>nonnegative(a)&&positive(b)?a/b:null;
 function number(values,key){const s=values[key];return typeof s==='string'&&s.trim()&&Number.isFinite(Number(s))?Number(s):null;}
 function count(){const n=number(globalValues,'F5');return Number.isInteger(n)&&n>0&&n<=100?n:0;}
 function sequenceName(m){return '流程'+(nodes.indexOf(m)+1)+' · '+m.type;}
 function error(key,element,focus,label){const hint=make('p','m-error m-validation-hint');hint.id=key+'-error';hint.hidden=true;element.append(hint);focus.setAttribute('aria-describedby',[focus.getAttribute('aria-describedby'),hint.id].filter(Boolean).join(' '));return{key,element,focus,hint,label};}
 function inputField(f,m,card,views){
  const label=make('label','m-field'+(f.full?' m-full':'')+(f.auto?' m-auto-field':'')),caption=make('span','',f.label);if(f.required)caption.append(make('span','m-required',' *'));if(f.auto)caption.append(make('b','m-auto-tag','自动计算'));label.append(caption);
  const input=make(f.textarea?'textarea':'input');input.id=m.id+'-'+f.cell;input.dataset.moduleField=f.cell;input.setAttribute('aria-label',f.label);input.placeholder=f.auto?'待填写':f.placeholder||'请填写';input.value=m.values[f.cell]||'';
  if(!f.textarea)input.type=f.auto?'text':f.type||'text';if(f.auto){input.readOnly=true;input.setAttribute('aria-readonly','true');}
  else if(f.type==='number'){input.step=f.integer?'1':String(f.step||.1);if(f.min!==undefined)input.min=f.min;if(f.max!==undefined)input.max=f.max;}
  if(f.textarea)label.append(input);else{const control=make('div','m-control');control.append(input);if(f.unit)control.append(make('span','m-unit',f.unit));label.append(control);}
  if(f.hint)label.append(make('small','',f.hint));
  const view={f,input,...(!f.auto?error(input.id,label,input,f.label):{})};views.set(f.cell,view);
  if(!f.auto){input.addEventListener('input',()=>{if(f.cell==='F11'&&m.review)delete m.review.productArea;m.values[f.cell]=input.value;onChange();});input.addEventListener('blur',()=>{if(f.type==='number'&&input.value!==''&&Number.isFinite(Number(input.value))){if(!f.preservePrecision)input.value=String(Math.round((Number(input.value)+Number.EPSILON)*10)/10);m.values[f.cell]=input.value;}onChange();});}
  return label;
 }
 const extraFields=[{cell:'deviceCount',label:'台数',type:'number',unit:'台',step:.1,min:.1,required:true},
 {cell:'designCapacity',label:'设计处理量',type:'number',unit:'m³/h',min:0},
 {cell:'processRequirement',label:'工艺要求与说明',textarea:true,full:true,placeholder:'填写本模块的工艺目标、进出水要求及设计说明'}];
 const commonKeys=new Set(['C10','C11','F12','F13','F14']);
 function createParameterReview(card,heading,m,views,reference,status){
  if(!['中空超滤','卷式纳滤','卷式反渗透'].includes(m.type)){
   const actions=make('div','m-design-actions'),hint=heading.querySelector('.m-small');if(hint)actions.append(hint);
   const placeholder=make('button','m-review-toggle m-review-placeholder','设计核对（待完善）');placeholder.type='button';placeholder.disabled=true;placeholder.id=m.id+'-m-review-placeholder';placeholder.title='本模块设计核对待完善，暂不开放';placeholder.setAttribute('aria-label','设计核对（待完善）');placeholder.dataset.reviewPlaceholder='true';actions.append(placeholder);heading.append(actions);
   return {update(){}};
  }

  const profile=EQUIPMENT_CATALOG.profiles[m.type];
  const layout=make('div','m-design-layout m-equipment-layout');layout.id=m.id+'-m-design-layout';
  const main=make('section','m-design-main');for(const child of [...card.children])main.append(child);layout.append(main);card.append(layout);
  const actions=make('div','m-design-actions'),hint=heading.querySelector('.m-small');if(hint)actions.append(hint);
  const toggle=make('button','m-review-toggle','展开设计核对');toggle.type='button';toggle.id=m.id+'-m-review-toggle';toggle.setAttribute('aria-controls',m.id+'-m-design-review');actions.append(toggle);heading.append(actions);
  const panel=make('aside','m-design-review');panel.id=m.id+'-m-design-review';panel.dataset.equipmentProfile=profile.kind;panel.setAttribute('aria-label',sequenceName(m)+'设计核对');layout.append(panel);
  const header=make('div','m-review-header');header.append(make('h3','',m.type+' · 设备设计核对'));const close=make('button','m-review-close','收起');close.type='button';close.setAttribute('aria-label','收起设计核对');header.append(close);panel.append(header);
  panel.append(make('p','m-review-intro',profile.note));
  m.review.equipment||={version:1,inputs:{},sections:{}};const saved=m.review.equipment;const state=saved.inputs||{};saved.inputs=state;saved.sections||={};
  const fields=new Map(),rowViews=new Map();let lastResult=null,validated=false;
  function detail(key,label,open=false){const d=make('details','m-review-section');d.open=saved.sections[key]??open;d.dataset.equipmentSection=key;const s=make('summary','',label),body=make('div','m-review-body');d.append(s,body);s.addEventListener('click',e=>{e.preventDefault();d.open=!d.open;saved.sections[key]=d.open;onChange();});return {d,body};}
  function input(key,label,{unit='',type='number',integer=false,container=null}={}){
   const wrap=make('label','m-equip-field'),caption=make('span','',label),frame=make('div','m-control'),el=make(type==='textarea'?'textarea':'input');
   el.id=m.id+'-equipment-'+key;el.dataset.equipmentField=key;el.setAttribute('aria-label',label);el.placeholder='请填写';el.value=state[key]||'';
   if(type!=='textarea')el.type=type;if(type==='number'){el.step=integer?'1':'any';el.min=key==='v_permeateP'?'-1':'0';}
   frame.append(el);if(unit)frame.append(make('span','m-unit',unit));const error=make('small','m-equip-error');error.hidden=true;error.id=el.id+'-error';el.setAttribute('aria-describedby',error.id);wrap.append(caption,frame,error);
   fields.set(key,{wrap,el,error,container});el.addEventListener('input',()=>{state[key]=el.value;onChange();});return wrap;
  }
  function out(parent,key,label,unit=''){const row=make('div','m-equip-output'),value=make('output');value.dataset.equipmentOutput=key;value.setAttribute('aria-label',label);row.append(make('span','',label),value);if(unit)row.append(make('small','m-review-unit',unit));parent.append(row);return value;}
  const conditions=detail('conditions','工艺专用选型条件',true),grid=make('div','m-equip-fields');conditions.body.append(grid);panel.append(conditions.d);
  let basisWrap=null;
  if(profile.kind==='ceramic'){
   basisWrap=make('fieldset','m-equip-basis');basisWrap.append(make('legend','','本次膜面积需求采用口径'));
   const choices=[['factor','浓缩倍率组'],['recovery','回收率组'],['manual','手填确认面积']];
   for(const [value,label]of choices){const row=make('label'),box=make('input');box.type='checkbox';box.checked=state.areaBasis===value;box.value=value;box.setAttribute('aria-label','面积需求：'+label);row.append(box,make('span','',label));basisWrap.append(row);box.addEventListener('change',()=>{state.areaBasis=box.checked?value:'';for(const x of basisWrap.querySelectorAll('input'))x.checked=x.value===state.areaBasis;onChange();});}
   const e=make('small','m-equip-error');e.hidden=true;basisWrap.append(e);fields.set('areaBasis',{wrap:basisWrap,error:e,el:basisWrap.querySelector('input'),container:conditions.d});conditions.body.prepend(basisWrap);
  }
  for(const f of profile.variables)grid.append(input('v_'+f.key,f.label,{unit:f.unit,integer:f.integer,container:conditions.d}));
  const special=make('div','m-equip-special');conditions.body.append(special);
  const equipment=detail('equipment','设备选型、数量及功率核对',true);panel.append(equipment.d);
  for(const spec of profile.rows){
   const id=spec.key,p='r_'+id+'_',sub=detail('row_'+id,spec.label,false);sub.d.dataset.equipmentRow=id;
   if(spec.note)sub.body.append(make('p','m-review-help',spec.note));
   const excludeLabel=make('label','m-equip-exclude'),exclude=make('input');exclude.type='checkbox';exclude.checked=state[p+'excluded']==='yes';exclude.setAttribute('aria-label',spec.label+'：不配置或共用其他节点设备');excludeLabel.append(exclude,make('span','','不配置 / 共用其他节点设备（需说明）'));sub.body.append(excludeLabel);
   const reason=input(p+'reason',spec.label+'不配置或共用说明',{type:'text',container:sub.d});sub.body.append(reason);
   const content=make('div','m-equip-row-content'),g=make('div','m-equip-fields');content.append(g);sub.body.append(content);
   const f=(key,label,unit='',type='number',integer=false)=>g.append(input(p+key,spec.label+' · '+label,{unit,type,integer,container:sub.d}));
   f('model','型号 / 厂家','','text');f('installed','安装数量','台','number',true);f('running','本工况运行数量','台','number',true);
   if(!(profile.kind==='ceramic'&&id==='membrane')&&spec.kind!=='rectifier')f('capacity','单机有效能力',spec.unit);
   if(!spec.requirement)f('duty','本工况需要的总能力',spec.unit);
   if(spec.kind==='pump'){
    if(!(profile.kind==='ceramic'&&id==='circulation'))f('dutyHead','工况需求扬程','m');
    f('head','同一选定流量处可用扬程','m');f('pumpEfficiency','泵效率','%');f('motorEfficiency','电机效率','%');
   }
   if(spec.kind==='rectifier'){f('voltage','额定直流输出电压','V');f('current','额定直流输出电流','A');f('series','每台电源实际串联负载数','个','number',true);f('parallel','每台电源实际并联支路数','路','number',true);f('efficiency','整流效率','%');}
   if(spec.kind==='refrigerator')f('cop','实际蒸发/冷凝温度下COP');
   if(spec.kind!=='static')f('power','单机额定电输入功率','kW');
   if(spec.unit==='Nm³/h')f('gasPressure','厂家额定排气/供气压力','kPa');
   f('condition','材质、相容性与实际工作点说明','','text');f('evidence','数据表/曲线/试验依据及版本','','text');
   const results=make('div','m-equip-row-results');content.append(results);const outputs={};
   for(const [key,label,unit]of [['duty','工况总需求',spec.unit],['available','运行设备总能力',spec.unit],['minimumCount','按能力计算最少运行数','台'],['standby','备用数量','台'],['margin','能力余量',spec.unit],['theoreticalPower','按现有条件的输入功率下限','kW'],['installedPower','安装铭牌电输入合计','kW'],['runningPower','本工况运行铭牌电输入','kW']]){if(spec.kind==='static'&&key.endsWith('Power'))continue;if(key==='theoreticalPower'&&!['pump','rectifier','refrigerator'].includes(spec.kind)&&!['rapidMixer','flocMixer'].includes(id))continue;outputs[key]=out(results,id+'_'+key,spec.label+' · '+label,unit);}
   if(spec.kind==='rectifier'){outputs.voltageNeed=out(results,id+'_voltageNeed','所需单电源输出电压','V');outputs.currentNeed=out(results,id+'_currentNeed','所需单电源输出电流','A');}
   const resultStatus=make('p','m-review-status');resultStatus.setAttribute('role','status');sub.body.append(resultStatus);
   exclude.addEventListener('change',()=>{state[p+'excluded']=exclude.checked?'yes':'';onChange();});equipment.body.append(sub.d);rowViews.set(id,{spec,sub,content,reason,exclude,outputs,resultStatus});
  }
  const power=detail('power','功率汇总与工况边界',true);panel.append(power.d);
  const totalInstalled=out(power.body,'knownInstalled','已登记安装铭牌电输入','kW'),totalRunning=out(power.body,'knownRunning','已登记本工况运行铭牌电输入','kW'),powerStatus=make('p','m-review-status');power.body.append(powerStatus,make('p','m-review-help','备用设备不计入本工况运行合计。各行输入必须是电输入kW；电机额定轴功率须结合效率换算。铭牌合计不是实际电耗，也不是所有运行/反洗/CIP工况的最大需用功率。共用设备应引用实际所在节点，避免重复计入。'));
  const verify=make('button','m-review-toggle','核对设备配置');verify.type='button';const summary=make('p','m-review-status');summary.setAttribute('role','status');panel.append(verify,summary);
  verify.addEventListener('click',()=>{validated=true;update();const first=lastResult?.issues[0],f=first&&fields.get(first.key);if(f){if(f.container)f.container.open=true;equipment.d.open=true;f.el.focus();}});
  const refs=detail('sources','公开参考及选型范围');for(const key of profile.sources){const source=EQUIPMENT_CATALOG.sources[key],a=make('a','',source.title);a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';refs.body.append(a,make('p','m-review-help',source.scope));}refs.body.append(make('p','m-review-help','上述资料确定核对项目；厂家型号、允许工况与性能曲线需逐项输入。本页未连接实时产品库，不会自动生成厂家型号。'));panel.append(refs.d);
  let open=m.review.parameterPanelOpen===true;
  function applyOpen(){panel.hidden=!open;layout.classList.toggle('is-open',open);toggle.hidden=open;toggle.setAttribute('aria-expanded',String(open));}
  toggle.addEventListener('click',()=>{open=true;m.review.parameterPanelOpen=true;applyOpen();onChange();});close.addEventListener('click',()=>{open=false;m.review.parameterPanelOpen=false;applyOpen();toggle.focus();onChange();});applyOpen();
  const fmt=x=>x===null||x===undefined||!Number.isFinite(x)?'待核对':Number.isInteger(x)?String(x):x.toFixed(3);
  function update(){
   header.querySelector('h3').textContent=m.type+' · 设备设计核对';let computed={};for(const [key,view]of views)if(view.f.auto){const raw=view.input.value;computed[key.replace(/^pub_/,'')]=raw.trim()!==''?Number(raw):null;}
   // Public processes use unrounded results; ceramic area uses the same independent
   // factor/recovery input chains, without adopting spiral membrane pump rules.
   const publicProfile=PUBLIC_MODULE_CATALOG.profiles[m.type];if(publicProfile)computed=calculatePublicModule(publicProfile.kind,m.values).outputs;
   else{const num=key=>{const raw=m.values[key];return typeof raw==='string'&&raw.trim()&&Number.isFinite(Number(raw))?Number(raw):null;},feed=num('C10'),pct=num('C12'),factor=num('concentrationFactor'),water=num('C15'),flux=num('F7'),hours=num('C11');const denominator=flux>0&&hours>0?flux*hours:null;computed.F15=feed!==null&&pct!==null&&pct>=0&&pct<=100&&denominator?feed*pct*10/denominator:null;computed.factorArea=feed!==null&&factor!==null&&factor>=1&&water!==null&&denominator?(feed-feed/factor+water)*1000/denominator:null;}
   lastResult=calculateEquipmentReview(profile,m.values,state,computed);special.replaceChildren();for(const x of lastResult.special)out(special,'special_'+x.label,x.label,x.unit).textContent=fmt(x.value);
   for(const [id,row]of rowViews){const result=lastResult.rows.find(x=>x.id===id);row.content.hidden=!!result.excluded;row.reason.hidden=!result.excluded;for(const [key,el]of Object.entries(row.outputs))el.textContent=fmt(result[key]);row.resultStatus.textContent=result.excluded?(result.issues.length?'排除依据待补充':'已排除；不计入本节点数量及功率'):result.issues.length?result.issues.map(x=>x.message).join('；'):'选型数值初核齐备；型号及曲线仍需工程确认';row.resultStatus.classList.toggle('is-warning',!!result.issues.length);}
   totalInstalled.textContent=fmt(lastResult.knownInstalled);totalRunning.textContent=fmt(lastResult.knownRunning);powerStatus.textContent=lastResult.missingPower?'仍有 '+lastResult.missingPower+' 项功率/数量条件未登记，上述仅为已知小计。':'已登记当前纳入设备的输入功率，实际需用功率需按同时运行工况进一步确认。';
   summary.textContent=lastResult.issues.length?'还有 '+lastResult.issues.length+' 项选型条件或配置差异待核对。':'本次输入数值初核齐备，尚需工程审定型号、性能曲线及工况。';
   for(const [key,f]of fields){const issue=validated&&lastResult.issues.find(x=>x.key===key);f.wrap.classList.toggle('is-invalid',!!issue);f.el.setAttribute('aria-invalid',String(!!issue));f.error.hidden=!issue;f.error.textContent=issue?.message||'';}
   const manual=fields.get('v_manualArea');if(manual&&profile.kind==='ceramic')manual.wrap.hidden=state.areaBasis!=='manual';
  }
  return {update};
 }

 function makePublicCard(m){
  const profile=PUBLIC_MODULE_CATALOG.profiles[m.type];
  const card=make('section','m-module-card m-public-module');card.dataset.moduleId=m.id;card.dataset.moduleType=m.type;card.dataset.parameterProfile=profile.kind;
  const title=make('div','m-section-title');title.append(make('h3','',sequenceName(m)),make('span','m-small','公开资料参考 · 项目条件待校核'));card.append(title);
  card.append(make('p','m-module-source-note',profile.boundary));
  const views=new Map(),specs=[{...extraFields[0],section:'设计输入',integer:true,precision:0},...profile.fields,...profile.outputs];
  const groups=new Map();
  for(const source of specs){const f={...source,required:false,completionRequired:!source.auto&&!source.researchOptional,optional:true,preservePrecision:true};if(!groups.has(f.section)){const group=make('section','m-public-field-group');group.append(make('h4','',f.section));const grid=make('div','m-fields');group.append(grid);card.append(group);groups.set(f.section,grid);}groups.get(f.section).append(inputField(f,m,card,views));}
  const status=make('p','m-public-check-status');status.setAttribute('role','status');status.hidden=true;card.append(status);
  const supplyNote=make('p','m-small');supplyNote.hidden=true;card.append(supplyNote);
  const refs=make('details','m-public-references');refs.append(make('summary','','公开参考与计算前提'));
  refs.append(make('p','m-module-source-note',profile.basis));
  const list=make('ul');for(const key of profile.sources){const s=PUBLIC_MODULE_CATALOG.sources[key],li=make('li'),a=make('a','',s.title);a.href=s.url;a.target='_blank';a.rel='noopener noreferrer';li.append(a,make('p','',s.scope));list.append(li);}refs.append(list);
  const assumptions=make('ul');for(const text of profile.assumptions)assumptions.append(make('li','',text));refs.append(assumptions,make('p','m-small','公开资料核对日期：'+PUBLIC_MODULE_CATALOG.reviewedDate+'；具体型号与试验数据需由项目确认。'));card.append(refs);
  const materials=mountModuleConditions(card,m,globalValues,globalNotes,onChange,()=>sequenceName(m));
  const guideline=mountGuidelinePanel(card,m,()=>moduleConditions(m,globalValues,globalNotes),onChange);
  const parameterReview=createParameterReview(card,title,m,views,refs,status);
 const controller={card,m,views,update(){title.querySelector('h3').textContent=sequenceName(m);const result=calculatePublicModule(profile.kind,m.values);
   const supply=result.supply;
   supplyNote.hidden=!supply;
   if(supply){
    const pump=supply.flows?Object.entries(supply.flows).map(([name,row])=>name+' '+row.join(' / ')).join('，')+' m³/h（设计 / 推荐 / 最低）':'该膜对数的泵流量待确认';
    const perPump=supply.hydraulics.perPump.map(x=>x.medium+'单泵（'+x.count+' 堆）'+[x.design,x.recommended,x.minimum].join(' / ')+' m³/h').join('，');
    const current=result.outputs.current;
    const pending=supply.ratedKw===null||supply.densityStatus==='missing';
    const currentLabel=pending?'，按输入计算电流 ':'，设计电流 ';
    const limitNote=supply.densityStatus==='missing'?'，实测允许上限待确认':'';
    supplyNote.textContent=supply.source+' · 每堆电源选型'+(pending?'待复核，准则计算 ':' ')+supply.voltage+' V'+(current==null?'':currentLabel+Number(current.toFixed(3))+' A')+(supply.ratedKw===null?'，选型功率待确认':'，折算 '+Number(supply.ratedKw.toFixed(3))+' kW')+limitNote+'。'+supply.hydraulics.scope+pump+(perPump?'。'+perPump:'');
   }
   for(const [key,view]of views)if(view.f.auto){const v=result.outputs[key.slice(4)];view.input.value=v===null||v===undefined?'':v.toFixed(view.f.precision??1);}status.hidden=!result.warnings.length;status.textContent=result.warnings.join(' ');status.classList.toggle('is-warning',!!result.warnings.length);parameterReview.update();guideline.update();},issues(){
   const issues=[];for(const [key,view]of views){if(view.f.auto)continue;const value=m.values[key]||'';let message='';
    if(!value.trim()&&view.f.researchOptional)continue;
    if(!value.trim())message='请填写'+view.label;
    else if(view.f.type==='number'){const n=Number(value);if(!Number.isFinite(n)||view.input.validity.badInput)message='请输入有效数值';else if(view.f.integer&&!Number.isInteger(n))message='数量请填写整数';else if(view.f.min!==undefined&&n<view.f.min)message='数值不能小于 '+view.f.min;else if(view.f.max!==undefined&&n>view.f.max)message='数值不能大于 '+view.f.max;}
    if(message)issues.push({...view,message:sequenceName(m)+'：'+message,page:'process'});
   }
   const onlineView=views.get('pub_online');if(onlineView&&Number(m.values.pub_online)>Number(m.values.deviceCount)&&Number(m.values.deviceCount)>0)issues.push({...onlineView,message:'同时运行台数不能大于本节点台数',page:'process'});
   const addCheck=(key,message)=>{const view=views.get('pub_'+key);if(view)issues.push({...view,message:sequenceName(m)+'：'+message,page:'process'});};
   const num=k=>{const r=m.values['pub_'+k];return typeof r==='string'&&r.trim()&&Number.isFinite(Number(r))?Number(r):null;};
   if(['ed','edi'].includes(profile.kind)&&num('product')!==null&&num('q')!==null&&num('product')>num('q'))addCheck('product','产水流量不能大于进水流量');
   if(profile.kind==='ed'&&num('currentDensity')!==null&&num('limitingDensity')!==null&&num('currentDensity')>num('limitingDensity'))addCheck('currentDensity','工作点超过填写的允许电流密度上限');
   if(profile.kind==='freeze'&&num('iceRate')!==null&&num('massFlow')!==null&&num('iceRate')>num('massFlow'))addCheck('iceRate','冰产量不能大于进料质量流量');
   if(profile.kind==='press'&&num('cycle')!==null&&num('hours')!==null&&num('cycle')>num('hours'))addCheck('cycle','运行时间不足一个完整压滤周期');
   return [...issues,...materials.issues()];
  }};cards.set(m.id,controller);return controller;
 }

 function makeCard(m){
  if(PUBLIC_MODULE_CATALOG.profiles[m.type])return makePublicCard(m);
  const card=make('section','m-module-card');card.dataset.moduleId=m.id;card.dataset.moduleType=m.type;
  const title=make('div','m-section-title');title.append(make('h3','',sequenceName(m)),make('span','m-small',membranes.has(m.type)?'本模块独立填写与计算':'本模块参数独立保存'));card.append(title);
  const scope=make('div','m-module-scope');scope.dataset.moduleId=m.id;card.append(scope);
  const heading=make('div','m-section-title');heading.append(make('h4','','工艺设计参数'),make('span','m-small',membranes.has(m.type)?'公式项自动计算 · 其余手填':'参数手填 · 暂未配置专用计算公式'));scope.append(heading);
  if(!membranes.has(m.type)){const note=make('p','m-module-source-note','以下为通用信息；本模块的专用设计参数尚待确认。');note.dataset.parameterSource='generic';scope.append(note);}
  const group=make('div','m-fields');group.dataset.processFields='';scope.append(group);const views=new Map();
  const selected=membranes.has(m.type)?processFields:processFields.filter(f=>commonKeys.has(f.cell));
  const inputFields=[extraFields[0],...selected.filter(f=>!f.auto),extraFields[1],extraFields[2]];
  inputFields.forEach(f=>group.append(inputField({...f,preservePrecision:f.cell==='F11'&&['陶瓷超滤','管式膜','中空超滤'].includes(m.type),required:false,optional:true,completionRequired:true},m,card,views)));
  // Preserve the existing pipe welding selection as independent module input.
  const weldingSource=selected.find(f=>f.options),welding=weldingSource?{...weldingSource,required:false,optional:true,completionRequired:true}:null;if(welding){
   const old=views.get(welding.cell);if(old){old.element?.remove();views.delete(welding.cell);}
   const fieldset=make('fieldset','m-field');fieldset.append(make('legend','',welding.label));const choices=make('div','m-choice');fieldset.append(choices);const boxes=[];
   const noteLabel=make('label','m-field m-other-note');noteLabel.append(make('span','',welding.label+'备注'));const note=make('textarea');note.setAttribute('aria-label',welding.label+'备注');note.id=m.id+'-note-'+welding.cell;note.value=m.notes[welding.cell]||'';noteLabel.append(note);fieldset.append(noteLabel);
   for(const value of welding.options){const row=make('label'),box=make('input');box.type='checkbox';box.value=value;box.checked=m.values[welding.cell]===value;box.setAttribute('aria-label',welding.label+'：'+value);row.append(box,make('span','',value));choices.append(row);boxes.push(box);box.addEventListener('change',()=>{m.values[welding.cell]=box.checked?value:'';boxes.forEach(b=>b.checked=m.values[welding.cell]===b.value);noteLabel.hidden=m.values[welding.cell]!=='其他';onChange();});}
   noteLabel.hidden=m.values[welding.cell]!=='其他';note.addEventListener('input',()=>{m.notes[welding.cell]=note.value;onChange();});
   views.set(welding.cell,{f:welding,input:boxes[0],...error(m.id+'-'+welding.cell,fieldset,boxes[0],welding.label)});views.set('note:'+welding.cell,{f:{optional:true},input:note,...error(note.id,noteLabel,note,welding.label+'备注')});group.append(fieldset);
  }
  if(membranes.has(m.type)){
   const results=make('div','m-basis-results m-full');results.append(make('p','m-basis-notice','浓缩倍率和回收率独立填写、分别计算，不互相换算或覆盖。'));
   const columns=make('div','m-basis-groups');results.append(columns);
   for(const [key,titleText,help] of [['factor-results','浓缩倍率计算结果','本组滤液总量包含加水体积，无加水请填 0。'],['recovery-results','回收率计算结果','沿用已核对公式，本组透析液量不计入加水体积。']]){const s=make('section','m-basis-group');s.append(make('h4','',titleText),make('p','m-basis-help',help));const grid=make('div','m-fields');selected.filter(f=>f.group===key).forEach(f=>grid.append(inputField(f,m,card,views)));s.append(grid);columns.append(s);}group.append(results);
  }
  const materials=mountModuleConditions(scope,m,globalValues,globalNotes,onChange,()=>sequenceName(m));
  m.review.values||={};let review=null;if(coils.has(m.type))review=createDesignReview(scope,m.review,()=>{m.review={...m.review,...review.save()};onChange();},m.id+'-',true);
  const guideline=mountGuidelinePanel(scope,m,()=>moduleConditions(m,globalValues,globalNotes),onChange,row=>{const field=views.get('F10');if(field)field.input.value=row.model;if(row.area!==undefined&&views.get('F11'))views.get('F11').input.value=String(row.area);});
  const productNote=make('small','m-small');
  if(m.type==='卷式纳滤')views.get('F11').input.closest('label').append(productNote);
  const parameterReview=coils.has(m.type)?null:createParameterReview(scope,heading,m,views,null,null);
  function computed(){const v=m.values,feed=number(v,'C10'),hours=number(v,'C11'),flux=number(v,'F7'),element=number(v,'F11'),percent=number(v,'C12'),factor=number(v,'concentrationFactor'),water=number(v,'C15');
   const C16=nonnegative(feed)&&nonnegative(percent)&&percent<=100?feed*percent/100:null,C13=C16===null?null:feed-C16,F15=finite(C16)&&positive(flux)&&positive(hours)?C16*1000/flux/hours:null;
   const factorConcentrate=nonnegative(feed)&&factor!==null&&factor>=1?feed/factor:null,factorFiltrate=finite(factorConcentrate)&&nonnegative(water)?feed-factorConcentrate+water:null,factorArea=finite(factorFiltrate)&&positive(flux)&&positive(hours)?factorFiltrate*1000/flux/hours:null;
   return {C16,C13,F15,F16:divide(F15,element),C14:divide(water,C13),factorConcentrate,factorFiltrate,factorArea,factorCount:divide(factorArea,element),factorWaterRatio:divide(water,factorConcentrate)};}
  const controller={card,m,views,saveReview(){return review?{...m.review,...review.save()}:m.review;},update(){title.querySelector('h3').textContent=sequenceName(m);if(m.type==='卷式纳滤'){
   syncProductArea(m);
   const field=views.get('F11').input;
   if(field.value!==(m.values.F11||'')&&document.activeElement!==field)field.value=m.values.F11||'';
   const item=productCheck(m.values);
   productNote.textContent=item?[item.source,...item.messages,...item.conflicts].join(' · '):'';
   productNote.style.color=item?.conflicts.length?'#b42318':'';
   productNote.style.fontWeight=item?.conflicts.length?'700':'';
  }
  const calc=computed(),conditions=moduleConditions(m,globalValues,globalNotes);for(const [k,v]of views)if(v.f.auto)v.input.value=finite(calc[k])?calc[k].toFixed(1):'';review?.update({computed:calc,moduleType:m.type,lab:projectFluxBasis({values:globalValues,points,processRoutes:{nodes}},m),values:{...globalValues,...m.values,...conditions.values},notes:{...globalNotes,...m.notes,...conditions.notes}});parameterReview?.update();guideline.update();},issues(){const out=[];for(const [key,view]of views){if(view.f.auto)continue;const value=key.startsWith('note:')?m.notes[key.slice(5)]||'':m.values[key]||'';let message='';
   if(key.startsWith('note:')){if(m.values[key.slice(5)]==='其他'&&!value.trim())message='请填写“其他”的具体内容';}
   else if(!unusedBalanceInput(m,key)&&(view.f.completionRequired||view.f.options&&!view.f.optional)&&!value.trim())message='请'+(view.f.options?'勾选':'填写')+view.label;
   else if(view.f.type==='number'&&value.trim()){const n=Number(value);if(!Number.isFinite(n)||view.input.validity.badInput)message='请输入有效数值';else if(view.f.min!==undefined&&n<view.f.min)message='数值不能小于 '+view.f.min;else if(view.f.max!==undefined&&n>view.f.max)message='数值不能大于 '+view.f.max;}
   if(message)out.push({...view,message:sequenceName(m)+'：'+message,page:'process'});
  }return [...out,...materials.issues()];}};cards.set(m.id,controller);return controller;
 }

 function setCount(n){globalValues.F5=n?String(n):'';root.querySelector('#m-field-F5').value=globalValues.F5;renderedCount=-1;onChange();}
 function renderRoutes(){
  routeRoot.replaceChildren();routeViews.clear();
  const line=make('div','m-flow-scroll');line.tabIndex=0;line.setAttribute('aria-label','工艺流程图，从左到右，可横向滚动');
  const chain=make('ol','m-flow-chain');chain.setAttribute('aria-label','项目工艺流程顺序');line.append(chain);
  for(let i=0;i<validCount;i++){
   const m=nodes[i],item=make('li','m-flow-node');item.dataset.flowIndex=String(i);item.dataset.moduleId=m.id;
   const caption=make('label','m-flow-label','流程 '+(i+1));caption.htmlFor=m.id+'-type';item.append(caption);
   const select=make('select');select.id=m.id+'-type';select.setAttribute('aria-label','流程'+(i+1)+'工艺模块');
   const placeholder=make('option','','请选择工艺模块');placeholder.value='';select.append(placeholder);
   for(const type of library){const option=make('option','',type);option.value=type;select.append(option);}
   // Preserve an already-saved legacy node without offering it for new projects.
   if(m.type&&!library.includes(m.type)&&acceptedModuleTypes.includes(m.type)){const current=make('option','',m.type);current.value=m.type;current.disabled=true;select.append(current);}
   select.value=m.type;item.append(select);
   select.addEventListener('change',()=>{
    const old=cards.get(m.id);
    if(m.type)m.drafts[m.type]={values:{...m.values},notes:{...m.notes},review:old?.saveReview?.()||m.review};
    if(old){old.card.remove();cards.delete(m.id);}m.type=select.value;
    const prior=m.drafts[m.type]||{};m.values={...(!m.drafts[m.type]?Object.fromEntries(moduleScopedFields.map(f=>[f.cell,''])):{}),...cleanStrings(prior.values)};m.notes=cleanStrings(prior.notes);m.review=prior.review||{};
    renderRoutes();syncCards();onChange();routeViews.get(m.id)?.focus.focus();
   });
   const actions=make('div','m-flow-actions');
   for(const [delta,label]of [[-1,'前移'],[1,'后移']]){const b=make('button','m-route-move',label);b.type='button';b.disabled=i+delta<0||i+delta>=validCount;b.setAttribute('aria-label','流程'+(i+1)+' '+label);b.addEventListener('click',()=>{[nodes[i],nodes[i+delta]]=[nodes[i+delta],nodes[i]];renderRoutes();syncCards();onChange();});actions.append(b);}
   if(validCount>1||!m.type||network.groups.length||network.links.length||network.assets.length){
    const settings=make('button','m-route-move','⋯');settings.type='button';settings.title='流程设置';settings.setAttribute('aria-label','流程'+(i+1)+' 设置');settings.onclick=()=>openSettings();actions.append(settings);
   }
   const remove=make('button','m-route-remove','删除');remove.type='button';remove.setAttribute('aria-label','删除流程'+(i+1));remove.addEventListener('click',()=>{removed.push({index:i,node:nodes.splice(i,1)[0]});setCount(validCount-1);});actions.append(remove);item.append(actions);
   const view=error(m.id+'-selection',item,select,'流程'+(i+1)+'工艺模块');routeViews.set(m.id,view);chain.append(item);
  }
  if(validCount)routeRoot.append(line);else routeRoot.append(make('p','m-route-empty','请先填写套数，或点击“添加流程”，再为每个节点选择工艺模块。'));
  const actions=make('div','m-flow-toolbar'),add=make('button','m-back','＋ 添加流程');add.type='button';add.disabled=validCount>=100;add.addEventListener('click',()=>setCount(validCount+1));actions.append(add);
  if(removed.length){const undo=make('button','m-back','撤销删除');undo.type='button';undo.addEventListener('click',()=>{const last=removed.pop();nodes.splice(Math.min(last.index,validCount),0,last.node);setCount(validCount+1);});actions.append(undo);}
  actions.append(make('small','m-route-help','添加或删除流程会同步更新套数。'));routeRoot.append(actions);const arrange=()=>{
   const items=new Map([...line.querySelectorAll('.m-flow-node')].map(item=>[item.dataset.moduleId,item]));
   const lanes=new Map();
   for(const m of nodes.slice(0,validCount)){
    const g=network.groups.find(g=>g.id===m.id),name=g?.route?.trim()||'路线一';
    if(!lanes.has(name))lanes.set(name,[]);
    const item=items.get(m.id);item.querySelector('.m-flow-label').textContent='流程 '+(nodes.indexOf(m)+1)+(!m.type&&g?.custom?' · '+g.custom:'');
    lanes.get(name).push(item);
   }
   line.replaceChildren();
   for(const [name,items] of lanes){
    if(lanes.size>1||name!=='路线一')line.append(make('strong','mn-lane',name));
    const list=make('ol','m-flow-chain');list.append(...items);line.append(list);
   }
  };
  if(validCount)arrange();
  const openSettings=networkEditor(routeRoot,network,nodes.slice(0,validCount),()=>{if(validCount)arrange();onChange()});
 }
 function syncCards(){
  const shown=[];for(let i=0;i<validCount;i++){const m=nodes[i];if(!acceptedModuleTypes.includes(m.type))continue;let c=cards.get(m.id);if(!c)c=makeCard(m);shown.push(c);}
  const wanted=new Set(shown.map(c=>c.m.id));for(const c of cards.values())if(!wanted.has(c.m.id))c.card.remove();
  let empty=parameterRoot.querySelector('.m-route-empty');if(shown.length)empty?.remove();else if(!empty)parameterRoot.append(make('p','m-route-empty','请先在首个模块的流程图中选择工艺模块，每个已选节点对应一份工艺设计参数。'));
  shown.forEach((c,i)=>{if(parameterRoot.children[i]!==c.card)parameterRoot.insertBefore(c.card,parameterRoot.children[i]||null);c.update();});
  root.querySelector('#m-route-count').textContent=validCount+' 个流程节点 · 已选 '+(shown.length+nodes.slice(0,validCount).filter(n=>!n.type&&network.groups.some(g=>g.id===n.id&&g.custom?.trim())).length)+' 个工艺模块';
 }
 function update(){validCount=count();while(nodes.length<validCount)nodes.push(cleanNode());if(validCount!==renderedCount){renderedCount=validCount;renderRoutes();}syncCards();}
 return {update,save(){return{version:2,...(network.groups.length||network.links.length||network.assets.length?{network:{...network,groups:network.groups.filter(g=>nodes.slice(0,validCount).some(n=>n.id===g.id))}}:{}),nodes:nodes.map(m=>({...m,values:{...m.values},notes:{...m.notes},review:cards.get(m.id)?.saveReview?.()||m.review}))};},issues(page){
  if(page==='project')return[...routeViews].filter(([id])=>!nodes.find(m=>m.id===id)?.type&&!network.groups.some(g=>g.id===id&&g.custom?.trim())).map(([,v])=>({...v,page,message:'请选择'+v.label}));
  if(page==='process'){const out=[];for(let i=0;i<validCount;i++)if(nodes[i].type)out.push(...cards.get(nodes[i].id).issues());return out;}return[];
 }};
}

function createDesignReview(root,saved,onChange,prefix,shared=false){
 prefix||='';
 'use strict';
 const binding=bindReviewValues(saved,{shared}),state=binding.values;
 const linked=new Set((saved?.caseLinks||[]).filter(k=>caseLinkedKeys.includes(k)));let caseValues={},casePipes=saved?.casePipes||[],casePipeAuto=saved?.casePipeAuto===true;
 function applyCase(plan){if(plan)for(const key of linked){if(plan.proposals[key]!==undefined)state[key]=plan.proposals[key];else delete state[key];}for(const[key,control]of manual)if(control.input.value!==(state[key]||''))control.input.value=state[key]||'';}

 const manual=new Map(),outputs=new Map();const sections=[];
 const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 const fields=root.querySelector('[data-process-fields]'),heading=fields.previousElementSibling;
 const layout=make('div','m-design-layout');layout.id=prefix+'m-design-layout';heading.before(layout);
 const main=make('section','m-design-main');main.append(heading,fields);layout.append(main);
 const actions=make('div','m-design-actions');const hint=heading.querySelector('.m-small');if(hint)actions.append(hint);
 const toggle=make('button','m-review-toggle','展开设计核对');toggle.type='button';toggle.id=prefix+'m-review-toggle';toggle.setAttribute('aria-controls',prefix+'m-design-review');actions.append(toggle);heading.append(actions);
 const panel=make('aside','m-design-review');panel.id=prefix+'m-design-review';panel.setAttribute('aria-label','工艺设计关联核对');layout.append(panel);
 const title=make('div','m-review-header');title.append(make('h3','','设计核对'));
 const close=make('button','m-review-close','收起');close.type='button';close.setAttribute('aria-label','收起设计核对');title.append(close);panel.append(title);
 panel.append(make('p','m-review-intro','工艺参数变化时同步更新初稿，选择设计依据后核对选用值。'));
 let open=saved?.open===true;
 function applyOpen(){panel.hidden=!open;layout.classList.toggle('is-open',open);toggle.setAttribute('aria-expanded',String(open));toggle.hidden=open;toggle.textContent='展开设计核对';}
 const selectionNotice=make('button','m-review-toggle');selectionNotice.type='button';selectionNotice.hidden=true;selectionNotice.style.cssText='color:#bd2a2a;font-weight:600';selectionNotice.setAttribute('aria-live','polite');
 toggle.addEventListener('click',()=>{open=!open;applyOpen();onChange();});close.addEventListener('click',()=>{open=false;applyOpen();toggle.focus();onChange();});applyOpen();
 function section(key,label,defaultOpen=false){
  const detail=make('details','m-review-section');detail.dataset.reviewSection=key;
  detail.open=typeof saved?.sections?.[key]==='boolean'?saved.sections[key]:defaultOpen;
  detail.hidden=!['shell','pump','selection','simulation'].includes(key);
  const summary=make('summary');summary.append(make('strong','',label));detail.append(summary);
  const body=make('div','m-review-body');detail.append(body);panel.append(detail);sections.push({key,detail});
  summary.addEventListener('click',event=>{event.preventDefault();detail.open=!detail.open;onChange();});
  return body;
 }
 function textInput(key,label,{type='number',unit='',integer=false,positive=false,hint='',unresolved=false}={}){
  const wrap=make('div','m-review-edit'+(unresolved?' m-review-unresolved':''));
  const frame=make('div','m-control');const input=make('input');input.type=type;input.id=prefix+'m-review-'+key;input.setAttribute('aria-label',label);input.placeholder='请填写';input.value=state[key]||'';
  if(type==='number'){input.step='0.1';input.min=positive?'0.1':'0';}
  frame.append(input);if(unit)frame.append(make('span','m-unit',unit));wrap.append(frame);
  const error=make('p','m-review-error');error.hidden=true;error.id=prefix+'m-review-error-'+key;input.setAttribute('aria-describedby',error.id);wrap.append(error);
  if(hint)wrap.append(make('small','m-review-help',hint));
  manual.set(key,{input,error,wrap,type,integer,positive,label});
  input.addEventListener('input',()=>{linked.delete(key);state[key]=input.value;onChange();});
  input.addEventListener('blur',()=>{if(type==='number'&&input.value!==''&&Number.isFinite(Number(input.value))){input.value=String(Math.round((Number(input.value)+Number.EPSILON)*10)/10);state[key]=input.value;}onChange();});
  return wrap;
 }
 function output(key,label,unit=''){
  const wrap=make('div','m-review-result');const value=make('output','', '待填写');value.dataset.reviewOutput=key;value.setAttribute('aria-label',label);wrap.append(value);
  if(unit)wrap.append(make('small','m-review-unit',unit));
  if(!outputs.has(key))outputs.set(key,[]);outputs.get(key).push(value);return wrap;
 }
 function rows(body){const table=make('table','m-review-kv');table.append(make('tbody'));body.append(table);return table.querySelector('tbody');}
 function row(table,label,control,explanation=''){
  const tr=make('tr');const th=make('th');th.scope='row';th.textContent=label;const td=make('td');td.append(control);if(explanation)td.append(make('small','m-review-help',explanation));tr.append(th,td);table.append(tr);return tr;
 }
 function gridTable(body,headers,className){const scroll=make('div','m-review-scroll');scroll.tabIndex=0;scroll.setAttribute('aria-label','可横向滚动核对的表格');const table=make('table','m-review-grid '+className);const head=make('tr');headers.forEach(label=>{const th=make('th','',label);th.scope='col';head.append(th);});const thead=make('thead');thead.append(head);const tbody=make('tbody');table.append(thead,tbody);scroll.append(table);body.append(scroll);return tbody;}
 const workflow=mountCaseWorkflowPanel(panel,state,{linked,lastValues:()=>caseValues,apply:applyCase,onChange,linkPipes:()=>{const plan=refreshCasePipes(caseValues,state,casePipes,true,{standardName});state.pipeDetails=JSON.stringify(plan.pipes);casePipes=plan.generated;casePipeAuto=true;return plan;}});
 workflow.box.remove();
 const shell=section('shell','膜壳及膜数量设计',true);const shellRows=rows(shell);
 const basisControl=make('div','m-choice');
 for(const basis of ['浓缩倍率','回收率']){const label=make('label'),box=make('input');box.type='checkbox';box.value=basis;box.checked=state.designBasis===basis;box.setAttribute('aria-label','本次设计依据：'+basis);label.append(box,make('span','',basis));basisControl.append(label);box.addEventListener('change',()=>{state.designBasis=box.checked?basis:'';for(const other of basisControl.querySelectorAll('input'))other.checked=other.value===state.designBasis;onChange();});}
 row(shellRows,'本次设计依据',basisControl,'仅选择本次核对所用结果，不联动两组输入');
 const firstDraft=make('p','m-review-status');
 firstDraft.setAttribute('aria-live','polite');
 const adoptDraft=make('button','m-review-toggle','确认采用每壳 4 支');
 adoptDraft.type='button';adoptDraft.hidden=true;
 let standardName=saved?.standardName||'',match=null;
 const standardNote=make('small','m-small'),standardButton=make('button','m-review-toggle');
 standardButton.type='button';
 standardButton.onclick=()=>{standardName=standardName?'':match?.name||'';onChange();};
 const draftRow=make('div','m-review-edit');draftRow.append(firstDraft,adoptDraft,standardNote,standardButton);
 row(shellRows,'工艺计算初稿',draftRow);
 adoptDraft.addEventListener('click',()=>{
  if(adoptDraft.hidden)return;
  linked.delete('cores');state.cores=adoptDraft.dataset.cores;manual.get('cores').input.value=state.cores;onChange();
 });
 row(shellRows,'选用膜壳装芯数',textInput('cores','选用膜壳装芯数',{unit:'支/壳',integer:true,positive:true}));
 row(shellRows,'建议膜壳数量',output('calculatedShells','建议膜壳数量','支'),'按本次依据的计算总膜数量 ÷ 装芯数，向上取整');
 row(shellRows,'选用膜壳数量',textInput('shells','选用膜壳数量',{unit:'支',integer:true,positive:true}));
 row(shellRows,'设计膜数量',output('designMembranes','设计膜数量','支'),'选用膜壳数量 × 装芯数');
 row(shellRows,'设计膜总面积',output('designArea','设计膜总面积','m²'),'设计膜数量 × 单支膜元件面积');
 row(shellRows,'富裕膜面积',output('spareArea','富裕膜面积','m²'),'设计膜总面积 − 计算总膜面积');
 const shellStatus=make('p','m-review-status');shellStatus.setAttribute('aria-live','polite');shell.append(shellStatus);
 const pump=section('pump','卷式膜泵参数设计');const pumpRows=rows(pump);
 row(pumpRows,'设计内循环组数',textInput('loopGroups','设计内循环组数',{unit:'组',integer:true}));
 for(const [suffix,label]of [['A','排列一'],['B','排列二']]){
  const pair=make('div','m-review-pair');pair.append(textInput('shells'+suffix,label+'单组膜壳数',{unit:'支/组',integer:true}),textInput('groups'+suffix,label+'组数',{unit:'组',integer:true}));row(pumpRows,'内循环'+label,pair);
 }
 row(pumpRows,'排列补充说明',textInput('arrangementNote','内循环排列补充说明',{type:'text'}));
 row(pumpRows,'单支膜壳循环流量一',textInput('loopFlowA','单支膜壳循环流量一',{unit:'m³/h'}),'可直接填写项目设计流量，膜型号可保留 8040');
 row(pumpRows,'单支膜壳循环流量二',output('loopFlowB','单支膜壳循环流量二','m³/h'),'按准则区分膜规格及流道，未知或冲突时留空');
 row(pumpRows,'单组循环流量一',output('groupFlowA','单组循环流量一','m³/h'),'排列一单组膜壳数 × 循环流量一');
 row(pumpRows,'单组循环流量二',output('groupFlowB','单组循环流量二','m³/h'),'排列二单组膜壳数 × 循环流量二');
 row(pumpRows,'浓缩 2 倍点通量',textInput('twofoldFlux','浓缩2倍点通量',{unit:'LMH'}),'根据实验手填');
 row(pumpRows,'两倍点完整供液需求',output('feedTwofold','两倍点完整供液需求','m³/h'),'设计膜总面积 × 实验2倍点通量 ÷ 1000 × 2');
 row(pumpRows,'进料流量（平均通量）',output('feedAverage','按平均通量的进料流量','m³/h'),'按本模块供液系数计算；未另选时沿用计算书明确的4倍');
 row(pumpRows,'准则估算清洗供液流量',output('feedCleaning','准则估算清洗供液流量','m³/h'),'中大型卷式膜可按膜支数×0.05m³/支×20次/h估算；适用范围在选型条件中选择，不代替实际工况');
 row(pumpRows,'生产循环泵参考扬程',output('caseLoopHead','生产循环泵参考扬程','m'),'工业物料适用工况按单壳装芯数×5＋5m；清洗工况另核');
 row(pumpRows,'共用时供液需求核算',output('caseSharedFeed','共用时供液需求核算','m³/h'),'确认进料泵兼清洗时取生产与清洗需求的最大值；缺必要工况时不补零');
 row(pumpRows,'共用进料泵清洗供液流量',textInput('cipFlow','共用进料泵清洗供液流量',{unit:'m³/h',positive:true}),'仅填写本模块有依据的CIP工况；准则估算值与实际工作点分别记录，空白待确认');
 row(pumpRows,'共用进料泵清洗所需扬程',textInput('cipFeedHead','共用进料泵清洗所需扬程',{unit:'m',positive:true}),'与上方流量为同一CIP运行点，配合已选泵手册曲线核对；不代替实际介质与温度适用性确认');
 for(const label of ['生产循环泵参考扬程','共用时供液需求核算','共用进料泵清洗供液流量','共用进料泵清洗所需扬程']){for(const tr of pumpRows.rows)if(tr.querySelector('th')?.textContent===label)tr.hidden=true;}
 const pumpStatus=make('p','m-review-status');pumpStatus.setAttribute('aria-live','polite');pump.append(pumpStatus);
 const selection=section('selection','卷式膜泵选型');selection.append(make('p','m-review-help','型号、流量、扬程、功率和品牌按实际选型填写；循环泵扬程按膜壳装芯数 × 5 + 5 m 核对，特殊工况另行复核。前五行材质联动泵材质，两类循环泵数量联动对应组数。表格可横向滚动。'));
 const selectionRows=gridTable(selection,['泵选项','型号','单泵流量','扬程（m）','功率（kW）','材质','运行数量','核算品牌',...equipmentExtraFields.map(([,label,unit])=>label+(unit&&unit!=='text'?'（'+unit+'）':''))],'m-review-pumps');
 for(const [i,th] of [...selectionRows.closest('table').querySelectorAll('thead th')].entries())if(i>=8)th.hidden=true;
 const pumpNames=['输料泵','增压泵1','增压泵2','循环泵1','循环泵2','清洗泵','补水泵','计量泵（名称待填）','碱计量泵'];
 pumpNames.forEach((name,i)=>{
  const tr=make('tr');const nameCell=make('th');nameCell.scope='row';if(i===7)nameCell.append(textInput('pump'+i+'Name','计量泵名称',{type:'text'}));else nameCell.textContent=name;tr.append(nameCell);
  const controls=[textInput('pump'+i+'Model',name+'型号',{type:'text'}),textInput('pump'+i+'Flow',name+'流量',{unit:i>=7?'L/h':'m³/h'}),textInput('pump'+i+'Head',name+'扬程'),textInput('pump'+i+'Power',name+'功率'),i<5?output('pumpMaterial'+i,name+'材质'):textInput('pump'+i+'Material',name+'材质',{type:'text'}),i===3?output('pumpCountA','循环泵1数量'):i===4?output('pumpCountB','循环泵2数量'):textInput('pump'+i+'Count',name+'数量',{integer:true}),textInput('pump'+i+'Brand',name+'核算品牌',{type:'text'}),...equipmentExtraFields.map(([suffix,label,unit])=>textInput('pump'+i+suffix,name+label,{type:unit==='text'?'text':'number',unit:unit==='text'?'':unit,integer:suffix==='Standby'}))];
  if(pumpConnectionIndexes.includes(i)){
   const key='pump'+i+'Connection',wrap=make('div','m-pump-connection'),group=make('div','m-choice');wrap.hidden=true;wrap.append(make('small','m-review-help','已确认连接形式（选填）'),group);
   const note=textInput(key+'Note',name+'其他连接形式说明',{type:'text'});note.hidden=state[key]!=='其他';
   for(const option of pumpConnectionOptions){const label=make('label'),box=make('input');box.type='checkbox';box.value=option;box.checked=state[key]===option;box.setAttribute('aria-label',name+'连接形式：'+option);label.append(box,make('span','',option));group.append(label);box.addEventListener('change',()=>{state[key]=box.checked?option:'';for(const other of group.querySelectorAll('input'))other.checked=other.value===state[key];note.hidden=state[key]!=='其他';onChange();});}
   wrap.append(note,make('small','m-review-help','本区段所需壳体耐压'),textInput('pump'+i+'CasingPressure',name+'所需壳体耐压',{unit:'bar',positive:true}));controls[0].append(wrap);
  }
  for(const [i,control] of controls.entries()){const td=make('td');td.hidden=i>=7;td.append(control);tr.append(td);}selectionRows.append(tr);
 });
 selection.append(make('small','m-review-help','试排值随工艺参数更新。功率按已选流量、扬程核对泵性能曲线；清洗、补水和计量泵按项目配置填写。'));
 const otherSection=section('otherEquipment','阀门、仪表及其他设备明细');
 otherSection.append(make('p','m-review-help','按原成本核算表的9个模块分别登记；同名配件不合并。参考数量不等于项目确认数量。配置数量须按图纸核对，单价须有来源及版本；不配置也请填写依据。规格、材质、品牌留空时保留模板参考，可按已确认要求覆盖。'));
 for(const group of [...new Set(otherEquipmentCatalog.map(r=>r.group))]){
  const detail=make('details','m-review-section'),summary=make('summary','',group);detail.append(summary);otherSection.append(detail);
  const body=make('div','m-review-body');detail.append(body);
  const table=gridTable(body,['设备/参考数量','配置确认','确认数量','规格型号','材质','品牌','确认单价（元）','单价依据及版本','数量及选型依据','每台装置成本（元）'],'m-review-pumps');
  for(const ref of otherEquipmentCatalog.filter(r=>r.group===group)){
   const tr=make('tr'),name=make('th','',ref.name);name.scope='row';name.append(make('small','m-review-help','模板参考 '+ref.referenceCount+' '+ref.unit));tr.append(name);
   const choice=make('div','m-choice');for(const value of ['配置','不配置']){const label=make('label'),box=make('input');box.type='checkbox';box.checked=state[ref.key+'State']===value;box.value=value;box.setAttribute('aria-label',group+' '+ref.name+' '+value);label.append(box,make('span','',value));choice.append(label);box.addEventListener('change',()=>{state[ref.key+'State']=box.checked?value:'';for(const x of choice.querySelectorAll('input'))x.checked=x.value===state[ref.key+'State'];onChange();});}
   const controls=[choice,textInput(ref.key+'Count',group+' '+ref.name+'确认数量',{integer:true,unit:ref.unit}),...['Model','Material','Brand'].map(k=>{const e=textInput(ref.key+k,group+' '+ref.name+({Model:'规格型号',Material:'材质',Brand:'品牌'}[k]),{type:'text'});e.querySelector('input').placeholder='参考：'+ref[{Model:'model',Material:'material',Brand:'brand'}[k]];return e;}),textInput(ref.key+'UnitPrice',group+' '+ref.name+'确认单价'),textInput(ref.key+'PriceSource',group+' '+ref.name+'单价依据及版本',{type:'text'}),textInput(ref.key+'Source',group+' '+ref.name+'数量及选型依据',{type:'text'}),output(ref.key+'Amount',group+' '+ref.name+'每台装置成本')];
   for(const control of controls){const td=make('td');td.append(control);tr.append(td);}table.append(tr);
  }
 }
 const otherSummary=rows(otherSection);for(const[key,label]of [['otherKnownCost','其他设备已确认部分金额'],['otherCompleteCost','其他设备完整明细成本'],['allEquipmentCost','泵及其他设备完整明细成本'],['allEquipmentNodeCost','本节点完整明细成本']])row(otherSummary,label,output(key,label,'元'));
 const otherStatus=make('p','m-review-status');otherStatus.setAttribute('aria-live','polite');otherSection.append(otherStatus,make('small','m-review-help','完整明细成本须所有行确认配置或有依据地排除；已确认部分不代表整机报价，不包含未登记费用、税费、利润。原电气功率仍只统计登记泵，不将阀门/仪表或变频器规格当作额外用电功率。'));
 const equipmentSummary=section('equipmentSummary','电气功率与设备成本联动');const summaryRows=rows(equipmentSummary);
 for(const [key,label,unit]of [['ledgerPower','每台装置泵总装机功率','kW'],['ledgerRunningPower','每台装置泵运行铭牌功率','kW'],['ledgerEnergy','每台装置本工况日电耗','kWh'],['ledgerCost','每台装置已登记泵设备成本','元'],['ledgerNodePower','本节点泵总装机功率','kW'],['ledgerNodeCost','本节点已登记泵设备成本','元']])row(summaryRows,label,output(key,label,unit));
 row(summaryRows,'年运行天数',textInput('annualDays','年运行天数',{unit:'天'}));row(summaryRows,'确认电价',textInput('electricityPrice','确认电价',{unit:'元/kWh'}));row(summaryRows,'确认日进料量',textInput('dailyFeedVolume','确认日进料量',{unit:'m³/d'}));row(summaryRows,'确认日产量',textInput('dailyProductVolume','确认日产量',{unit:'m³/d'}));row(summaryRows,'每台装置年电费',output('ledgerAnnualElectricity','每台装置年电费','元/年'));
 const ledgerStatus=make('p','m-review-status');ledgerStatus.setAttribute('aria-live','polite');equipmentSummary.append(ledgerStatus,make('small','m-review-help','所有配置行条件齐备后才显示合计；空白不按0处理。上述为登记泵小计；阀门、仪表及其他设备在独立明细中确认并汇总。各泵日运行时长/系数由实际使用确认，不套用统一默认值。'));
 const pipesSection=section('pipes','管路与设备明细联动');pipesSection.append(make('p','m-review-help','流量由选用泵及本管同时运行泵数联动。只有1台运行泵时取1；多台运行时须明确本管并联数量。实际口径和压力等级仍手填；透析/浓缩及清洗透析的待确认规则不改。'));
 const pipeRows=gridTable(pipesSection,['管路','设计流量（m³/h）','本管同时运行泵数','实际口径DN','实际压力等级PN'],'m-review-pipes');
 for(const spec of pipeKinds){const tr=make('tr');tr.append(make('th','',spec.name));for(const c of [output('pipe'+spec.key+'Flow',spec.name+'设计流量'),textInput('pipe'+spec.key+'Parallel',spec.name+'同时运行泵数',{integer:true}),textInput('pipe'+spec.key+'DN',spec.name+'实际口径DN',{positive:true}),textInput('pipe'+spec.key+'PN',spec.name+'实际压力等级PN',{positive:true})]){const td=make('td');td.append(c);tr.append(td);}pipeRows.append(tr);}
 const pipeStatus=make('p','m-review-status');pipesSection.append(pipeStatus);
 const knownPipes=section('knownPipes','已有管路公式与参考选径');
 knownPipes.append(make('p','m-review-help','按计算书各管路流速上限及尺寸系列核对，参考管径不自动替代已确认的实际口径、压力或材质；清洗流量缺失时保持待确认。'));
 const knownRows=gridTable(knownPipes,['管路','工况流量（m³/h）','流速上限（m/s）','参考管径与流速'],'m-review-known-pipes');
 for(const [col,label]of [['J','生产输料'],['K','生产透析'],['L','循环一'],['M','循环二'],['N','洗滤补水'],['O','生产浓液'],['P','清洗供液'],['Q','清洗透析'],['R','清洗浓液']]){const tr=make('tr');tr.append(make('th','',label));for(const key of ['Flow','Limit','Candidate']){const td=make('td');td.append(output('knownPipe'+col+key,label+key));tr.append(td);}knownRows.append(tr);}
 const knownSelection=section('knownSelection','选型筛选与冲突核对');const knownSelectionRows=rows(knownSelection);
 row(knownSelectionRows,'透析液/纯水电导率',textInput('permeateConductivity','本模块透析液/纯水电导率',{unit:'μS/cm'}),'与进料电导率分开，按所核对介质填写');
 row(knownSelectionRows,'电导率依据',textInput('permeateConductivitySource','透析液电导率依据及版本',{type:'text'}));
 for(const [key,label]of [['vfd-pumps','变频回路'],['feed-vfd-exception','输料泵变频例外']])row(knownSelectionRows,label,output('knownSelection-'+key,label));
 knownSelection.append(make('small','m-review-help','仅核对已有准则的适用条件；厂家型号、仪表量程及未明确工况继续待确认。电缆规则按本项目图示回路在原电气功率表内核算，不猜长度或截面。'));
 const executableSelection=mountSelectionPanel(knownSelection,pump,state,onChange,prefix);
 // Keep the existing control and its manual value in the visible pump table.
 const factorControl=executableSelection.feedFactor;
 const factorRow=document.createElement('tr'),factorTitle=document.createElement('th'),factorCell=document.createElement('td');
 factorTitle.textContent='批次供液系数';factorCell.colSpan=2;
 factorControl.wrap.firstElementChild.hidden=true;factorControl.input.placeholder='默认 4，准则范围 3–5';
 factorCell.append(factorControl.wrap);factorRow.append(factorTitle,factorCell);
 outputs.get('feedAverage')[0].closest('tr').before(factorRow);
 const feedWarning=make('p','m-review-error');feedWarning.setAttribute('role','status');feedWarning.hidden=true;
 standardNote.parentElement.after(feedWarning);
 const pipingEditor=mountPipingEditor(section('pipeDetails','逐段管路与客户接口'),state,onChange);
 const simulation=section('simulation','分组模拟');
 simulation.append(make('p','m-review-unresolved-note','关联待核对：首组进料、后两组设计面积、浓缩倍数及折扣后通量的引用失效，暂手填；其余明确关系继续计算。'));
 const discounts=make('div','m-review-discounts');
 for(const [key,label]of [['fluxDiscount','通量折扣'],['waterDiscount','补水通量折扣']]){const labelEl=make('label','m-review-discount');labelEl.append(make('span','',label+'（%）'),textInput(key,label,{unit:'%'}));discounts.append(labelEl);}simulation.append(discounts);
 simulation.append(make('small','m-review-help','折扣暂作记录，不自动改写手填通量；水流量无补水时请明确填 0。完全没有输入的组不参与核对。表格可横向滚动。'));
 const simRows=gridTable(simulation,['运行组','进料流量（m³/h）','设计面积（m²）','模拟设计通量（LMH）','透析流量（m³/h）','浓缩液流量（m³/h）','浓缩倍数','实验瞬时通量（LMH）','折扣后通量（LMH）','补水流量（m³/h）'],'m-review-simulation');
 for(let i=0;i<3;i++){
  const tr=make('tr');const name=make('th','',String(i+1));name.scope='row';tr.append(name);
  const controls=[i===0?textInput('simFeed0','第1组进料流量',{unresolved:true}):output('simFeed'+i,'第'+(i+1)+'组进料流量'),textInput('simArea'+i,'第'+(i+1)+'组设计面积',{unresolved:i>0}),i===0?textInput('simFlux0','第1组模拟设计通量'):output('simFlux'+i,'第'+(i+1)+'组模拟设计通量'),output('simPermeate'+i,'第'+(i+1)+'组透析流量'),output('simConcentrate'+i,'第'+(i+1)+'组浓缩液流量'),textInput('simRatio'+i,'第'+(i+1)+'组浓缩倍数',{unresolved:true}),textInput('simInstant'+i,'第'+(i+1)+'组实验瞬时通量'),textInput('simDiscounted'+i,'第'+(i+1)+'组折扣后通量',{unresolved:true}),i===0?make('span','m-review-na','—'):textInput('simWater'+i,'第'+(i+1)+'组补水流量')];
  for(const control of controls){const td=make('td');td.append(control);tr.append(td);}simRows.append(tr);
 }
 const simStatus=make('p','m-review-status');simStatus.setAttribute('aria-live','polite');simulation.append(simStatus);
 const finite=n=>n!==null&&Number.isFinite(n),nonnegative=n=>finite(n)&&n>=0,positive=n=>finite(n)&&n>0;
 function valid(key){
  const item=manual.get(key);if(!item)return null;const raw=state[key]??'';let error='';let value=null;
  if(raw.trim()!==''||item.input.validity.badInput){
   if(item.type==='number'){
    value=Number(raw);if(!Number.isFinite(value)||item.input.validity.badInput)error='请输入有效数值';else if(item.positive?value<=0:value<0)error=item.positive?'请输入大于 0 的数值':'数值不能小于 0';else if(item.integer&&!Number.isInteger(value))error='数量请填写整数';else if((key==='fluxDiscount'||key==='waterDiscount')&&value>100)error='折扣应在 0–100% 之间';else if(/^pump\dLoad$/.test(key)&&value>1)error='电耗系数应在0–1之间';else if(/^pump\dHours$/.test(key)&&value>24)error='工况时长应在0–24小时之间';else if(key==='annualDays'&&(value<=0||value>366))error='年运行天数应大于0且不超过366';
   }else value=raw.trim();
  }
  item.input.setAttribute('aria-invalid',String(!!error));item.error.hidden=!error;item.error.textContent=error;item.wrap.classList.toggle('is-invalid',!!error);return error?null:value;
 }
 function put(key,value){for(const element of outputs.get(key)||[]){element.textContent=typeof value==='string'?value:finite(value)?value.toFixed(1):'待填写';element.classList.toggle('is-negative',finite(value)&&value<0);}}
 function status(el,message,warning=false){el.textContent=message;el.classList.toggle('is-warning',warning);}
 function update({computed,values,notes,moduleType,lab={}}){
  caseValues=values;
  const manualValues=Object.fromEntries(Object.entries(state).filter(([key])=>!linked.has(key)));
  match=compareStandard(values,manualValues);
  if(!match?.eligible||match.name!==standardName)standardName='';
  standardNote.hidden=!match;
  standardNote.textContent=match?[match.name+' · 工业级，生产温度低于 45 ℃，316L 侧进并联，两台立式增压泵串联，单壳 12 m³/h。',match.warning,match.eligible?'采用后联动装壳、排列和一致的泵参数，请核对工况。':match.temperatureIssue||'配置或处理能力不匹配，按项目重新核算。'].filter(Boolean).join(' '):'';
  standardButton.hidden=!match?.eligible;
  standardButton.textContent=standardName?'取消标准方案联动':'按此标准方案试算';
  const plan=deriveCaseWorkflow(values,state,[...linked],lab,standardName);
  for(const key of caseLinkedKeys){
   const field=manual.get(key);
   if(!field || field.input.closest('tr[hidden],td[hidden],details[hidden]'))continue;
   if(plan.proposals[key]!==undefined && !(field.positive && Number(plan.proposals[key])<=0) &&
      !state[key]?.trim() && document.activeElement!==field.input)linked.add(key);
   field.input.title=linked.has(key)?plan.sources[key]||'':'';
  }
  applyCase(plan);
  const pipePlan=resolveCasePipes(values,state,casePipes,notes,casePipeAuto,{standardName});if(pipePlan.review.pipeDetails!==undefined)state.pipeDetails=pipePlan.review.pipeDetails;casePipes=pipePlan.generated;casePipeAuto=pipePlan.autoEnabled;
  const input=Object.fromEntries([...manual.keys()].map(key=>[key,valid(key)]));
  const cores=input.cores,shells=input.shells,membraneArea=values.F11?.trim()?Number(values.F11):null;
  const designMembranes=positive(cores)&&positive(shells)?cores*shells:null;
  const designArea=finite(designMembranes)&&positive(membraneArea)?designMembranes*membraneArea:null;
  const selected=coilReviewResults(computed,state),spare=finite(designArea)&&finite(selected.area)?designArea-selected.area:null;
  const amount=n=>Number(n.toFixed(3)).toString();
  const summary=basis=>{
   const result=coilReviewResults(computed,{designBasis:basis});
   const filtrate=basis==='浓缩倍率'?computed.factorFiltrate:computed.C16;
   return [finite(filtrate)?'滤液 '+amount(filtrate)+' m³/批':'',finite(result.area)?'所需膜面积 '+amount(result.area)+' m²':'',finite(result.membranes)?'理论膜数量 '+amount(result.membranes)+' 支':''].filter(Boolean).join('，');
  };
  firstDraft.textContent=selected.basis ? summary(selected.basis)||'请补充所选依据的进料量与计算参数。'
   : ['浓缩倍率','回收率'].map(b=>{const detail=summary(b);return detail?b+'：'+detail:'';}).filter(Boolean).join('；')||'填写工艺参数后显示计算初稿。';
  const bases=selected.basis?[selected.basis]:['浓缩倍率','回收率'];
  const pressureClass=coilClass(values.F14);
  if(pressureClass)firstDraft.textContent+=' · '+pressureClass.band+'系统，'+(pressureClass.grade?pressureClass.grade+' bar 研发档':'超出准则分档，需专项核对');
  const housingTrial=!state.cores?.trim()&&!manual.get('cores').input.validity.badInput?trialHousing(values,state):null;
  const draftCores=positive(cores)?cores:housingTrial?.cores??null;
  adoptDraft.dataset.cores=housingTrial?String(housingTrial.cores):'';
  adoptDraft.textContent=housingTrial?'确认采用每壳 '+housingTrial.cores+' 支':'确认装芯数';
  const scenarios=bases.map(basis=>{
   const r=coilReviewResults(computed,{designBasis:basis,cores:String(draftCores??'')});
   const suggested=r.recommendedShells;
   const actual=positive(shells)?shells:!state.shells?.trim()&&!manual.get('shells').input.validity.badInput?suggested:null;
   const count=positive(draftCores)&&positive(actual)?draftCores*actual:null;
   const area=positive(count)&&positive(membraneArea)?count*membraneArea:null;
   return {basis,suggested:suggested>0?suggested:null,count,area,spare:finite(area)&&finite(r.area)?area-r.area:null};
  });
  function draftValue(key){
   const known=scenarios.filter(row=>finite(row[key]));
   if(!known.length)return null;
   if(known.length===scenarios.length&&known.every(row=>row[key]===known[0][key]))return amount(known[0][key]);
   return known.map(row=>row.basis+' '+amount(row[key])).join('；');
  }
  const suggested=draftValue('suggested');
  adoptDraft.hidden=!(housingTrial && suggested!==null);
  manual.get('cores').input.placeholder=adoptDraft.hidden?'待确认装芯数':housingTrial.cores+'（试排）';
  manual.get('shells').input.placeholder=suggested!==null?suggested+'（试排）':!draftCores?'待确认每壳装芯数':'需进料量、时间、通量和单支面积';
  put('calculatedShells',suggested);
  put('designMembranes',designMembranes??draftValue('count'));
  put('designArea',designArea??draftValue('area'));
  put('spareArea',spare??draftValue('spare'));
  if(!adoptDraft.hidden){
   firstDraft.textContent+='。'+housingTrial.reason+'。按每壳 '+housingTrial.cores+' 支试排需 '+suggested+' 根。';
  }
  let message='';
  if(!selected.basis)message=suggested!==null?'已按可计算的依据分别试排。选定本次依据后可核定数量。':'选定本次依据前，可分别查看两套工艺计算结果。';
  else if(!positive(cores))message=!adoptDraft.hidden?'装壳初稿按每壳 '+housingTrial.cores+' 支试排，请核对本项目装芯数。':'请核对每壳装芯数。';
  else if(!positive(shells))message='请核对建议膜壳数量，或填写项目选用数量。';
  else if(!finite(spare))message='请补全'+selected.basis+'对应的工艺参数。';
  else message=spare<0?'按'+selected.basis+'核对，设计膜面积不足，缺少 '+amount(-spare)+' m²。':'按'+selected.basis+'核对，富裕膜面积为 '+amount(spare)+' m²。';
  const trialShortage=housingTrial&&positive(shells)&&positive(selected.area)&&positive(membraneArea)&&shells*housingTrial.cores*membraneArea<selected.area;
  if(trialShortage)message+=' 当前排列 '+shells+' 壳，按本次试排仅 '+amount(shells*housingTrial.cores*membraneArea)+' m²，需 '+amount(selected.area)+' m²；请核对装芯数和排列。';
  status(shellStatus,message,trialShortage||finite(spare)&&spare<0);
  const flowB=shellFlowRating(values.F10,state)?.recommended??null;
  manual.get('loopFlowA').input.placeholder=finite(flowB)?'待确认应用及循环工况':'填写设计流量，或按已选结构与流道推荐';
  put('loopFlowB',flowB);put('groupFlowA',nonnegative(input.shellsA)&&nonnegative(input.loopFlowA)?input.shellsA*input.loopFlowA:null);put('groupFlowB',input.groupsB===0&&input.shellsB===0?0:nonnegative(input.shellsB)&&finite(flowB)?input.shellsB*flowB:null);
  put('feedTwofold',finite(designArea)&&nonnegative(input.twofoldFlux)?designArea*input.twofoldFlux/1000*2:null);
  const caseDesign=coilCaseDesign(values,state);
  const continuous=values.C8==='连续式';
  const feedOutput=outputs.get('feedAverage')[0],feedRow=feedOutput.closest('tr');
  feedRow.querySelector('th').textContent=continuous?'连续生产进料流量':'进料流量（平均通量）';
  factorRow.hidden=values.C8!=='批次式'||!(Number(values.F14)>0&&Number(values.F14)<=40);
  feedRow.querySelector('.m-review-help').textContent=continuous?'单套进料总量 ÷ 设计工作时间':factorRow.hidden?'按适用工况核对':'选定膜面积 × 设计通量 × '+(state.feedAverageFactor||'4')+' ÷ 1000';
  feedOutput.setAttribute('aria-label',continuous?'连续生产进料流量':'按平均通量的进料流量');
  put('feedAverage',continuous?caseDesign.netFlows.feed:caseDesign.production.averageDemand);
  if(continuous)put('feedTwofold','不适用');
  if(values.C8==='批次式'&&Number(values.F14)>40)put('feedAverage','按两倍点核算');
  put('feedCleaning',caseDesign.cleaning.applicableFlow);put('caseLoopHead',caseDesign.loopHead);put('caseSharedFeed',caseDesign.production.sharedFeedSizing);
  const warnings=[];
  manual.get('twofoldFlux').input.placeholder=lab.ambiguousTwofold?'两倍点有多个通量，需确认':'需该模块实验的两倍点通量';
  if(values.C8==='批次式' && state.sel_operationProfile!=='批次停机清洗无内循环' && positive(shells) && !positive(input.shellsA) && !positive(input.shellsB)){
   warnings.push('按工业物料批次式案例试排，'+shells+' 根膜壳合为一组、配置 1 台循环泵。请核对本项目排列。');
  }
  if(input.loopGroups===1&&positive(shells)&&input.shellsA===0&&!positive(input.shellsB))warnings.push('已选 '+shells+' 根膜壳，排列一填了 0。请核对这些膜壳分配在哪一排列。');
  if(positive(input.groupsB)&&values.F10?.trim()&&!finite(flowB))warnings.push('膜规格与流道未唯一匹配准则表，循环流量二待核对。');
  if(nonnegative(input.groupsA)&&nonnegative(input.groupsB)&&nonnegative(input.loopGroups)&&input.groupsA+input.groupsB!==input.loopGroups)warnings.push('排列组数之和与内循环组数不一致。');
  if([input.shellsA,input.groupsA,input.shellsB,input.groupsB].every(nonnegative)&&positive(shells)&&input.shellsA*input.groupsA+input.shellsB*input.groupsB!==shells)warnings.push('排列中的膜壳总数与选用膜壳数量不同，请核对分段和布置。');
  const pumpHints=[];
  if(!values.C8)pumpHints.push('在本模块“运行与储罐”选择运行模式后计算进料和排列。');
  if(values.F10?.trim()==='8040' && !positive(input.loopFlowA) && !positive(flowB))pumpHints.push('8040 只确定规格；单壳循环流量可填写工程值，或按已知结构和流道核对。');
  if(!adoptDraft.hidden)pumpHints.push('泵表中的试排值沿用上方工业物料试排条件。');
  status(pumpStatus,[...warnings,...pumpHints].join(' '),warnings.length>0);
  pumpStatus.hidden=!warnings.length&&!pumpHints.length;
  const material=values.F19==='其他'?(notes.F19?.trim()||null):(values.F19?.trim()||null);
  for(let i=0;i<5;i++)put('pumpMaterial'+i,material);put('pumpCountA',input.groupsA);put('pumpCountB',input.groupsB);
  // Keep draft duty points local to the review. An unconfirmed layout is never an equipment order.
  const previewRows=scenarios.map(row=>{
   const review={...state,designBasis:row.basis};
   if(positive(draftCores)&&!state.cores?.trim())review.cores=String(draftCores);
   if(housingTrial&&(!review.selectionApplication||review.selectionApplication==='待确认'))review.selectionApplication='工业物料';
   if(!state.shells?.trim()&&positive(row.suggested))review.shells=String(row.suggested);
   const trial=deriveCaseWorkflow(values,review,[],lab);
   const design=trial.caseDesign,r=trial.values;
   const number=key=>r[key]?.trim()&&Number.isFinite(Number(r[key]))?Number(r[key]):null;
   const secondRate=shellFlowRating(values.F10,r)?.recommended;
   const secondGroup=number('groupsB')===0&&number('shellsB')===0?0:positive(number('shellsB'))&&positive(secondRate)?number('shellsB')*secondRate:null;
   const matchedGroups=positive(number('loopGroups'))&&positive(number('shells'))&&design.arrangedGroups===number('loopGroups')&&design.arrangedShells===number('shells');
   const duty={};
   for(const key of caseLinkedKeys)duty[key]=number(key);
   if(values.C8==='连续式'&&matchedGroups&&positive(number('groupsB'))&&r.selectionApplication==='工业物料'&&r.sel_operationProfile!=='批次停机清洗无内循环'&&positive(secondGroup))duty.pump4Flow??=secondGroup;
   return {basis:row.basis,...duty,groupFlowA:design.groups[0].flow,groupFlowB:secondGroup,
    feedTwofold:values.C8==='批次式'?design.production.initialDemand:null,
    feedAverage:continuous?design.netFlows.feed:design.production.averageDemand,
    feedCleaning:design.cleaning.applicableFlow,estimatedCleaning:design.cleaning.estimatedFlow};
  });
  const trialText=key=>{
   const known=previewRows.filter(row=>finite(row[key]));
   if(!known.length)return '';
   if(known.length===previewRows.length&&known.every(row=>row[key]===known[0][key]))return amount(known[0][key]);
   return known.map(row=>row.basis+' '+amount(row[key])).join('；');
  };
  for(const key of ['loopGroups','shellsA','groupsA','shellsB','groupsB','loopFlowA',...caseLinkedKeys.filter(k=>/^pump/.test(k))]){
   const field=manual.get(key)?.input;if(!field)continue;
   const text=trialText(key);
   if(!field.dataset.originalPlaceholder)field.dataset.originalPlaceholder=field.placeholder;
   if(key!=='loopFlowA'||text)field.placeholder=text?text+'（试排）':field.dataset.originalPlaceholder;
  }
  for(const [key,source] of [['groupFlowA','groupFlowA'],['groupFlowB','groupFlowB'],['feedAverage','feedAverage'],['feedTwofold','feedTwofold'],['feedCleaning','feedCleaning'],['pumpCountA','groupsA'],['pumpCountB','groupsB']]){
   if(outputs.get(key)[0].textContent!=='待填写')continue;
   const text=trialText(source);
   if(text)put(key,text+'（试排）');
   else if(key==='feedCleaning' && !state.cipSizingMethod && trialText('estimatedCleaning'))put(key,trialText('estimatedCleaning')+'（仅中大型估算）');
  }
  if(state.sel_operationProfile==='批次停机清洗无内循环'){
   for(const key of ['loopFlowB','groupFlowA','groupFlowB','pumpCountA','pumpCountB'])put(key,'不适用');
  }
  const known=knownPipeDesign(values,state,moduleType);for(const r of known.rows){put('knownPipe'+r.column+'Flow',r.flow);put('knownPipe'+r.column+'Limit',r.limit);put('knownPipe'+r.column+'Candidate',r.candidate?r.candidate.size+' / '+r.candidate.velocity.toFixed(2)+' m/s':r.status==='inactive'?'流量为0，不选径':r.status==='invalid'?'流量关系异常':'待确认');}
  for(const r of knownSelectionChecks(values,state,notes))put('knownSelection-'+r.id,(r.status==='pending'?'待确认：':'')+r.rule);
  const evaluatedSelection=executableSelection.update(values,notes,[...linked],standardName);selectionNotice.hidden=!(evaluatedSelection.counts.conflict>0);selectionNotice.textContent='选型冲突 '+(evaluatedSelection.counts.conflict||0)+' 项 · 展开核对';
  const feedConflict=evaluatedSelection.checks.find(c=>c.id==='feed-duty'&&c.status==='conflict');
  feedWarning.hidden=!feedConflict;
  feedWarning.textContent=feedConflict?feedConflict.reason+(factorRow.hidden?'':' 在“卷式膜泵参数设计”核对供液系数。'):'';
  selectionNotice.onclick=()=>{if(feedConflict){open=true;applyOpen();pump.closest('details').open=true;if(!factorRow.hidden)factorControl.input.focus();onChange();return;}open=true;applyOpen();if(!executableSelection.showPressureConflict(evaluatedSelection))knownSelection.closest('details').open=true;onChange();};
  pipingEditor.update();
  const ledger=equipmentLedger(values,notes,state,prefix),totals=ledger.totals;
  for(const[key,v]of Object.entries({ledgerPower:totals.installedPower,ledgerRunningPower:totals.runningPower,ledgerEnergy:totals.energy,ledgerCost:totals.amount,ledgerNodePower:totals.nodePower,ledgerNodeCost:totals.nodeAmount,ledgerAnnualElectricity:totals.annualElectricity}))put(key,v);
  for(const r of ledger.other.rows)put(r.key+'Amount',r.amount);
  for(const[key,v]of Object.entries({otherKnownCost:ledger.other.totals.knownAmount,otherCompleteCost:ledger.other.totals.amount,allEquipmentCost:ledger.allEquipmentAmount,allEquipmentNodeCost:ledger.allEquipmentNodeAmount}))put(key,v);
  status(otherStatus,ledger.other.totals.pendingRows?'还有 '+ledger.other.totals.pendingRows+' 行配件待确认；参考数量不计入成本，已确认部分金额单独显示。':'全部配件已登记；完整明细金额仍需泵明细及节点台数齐备。',ledger.other.totals.pendingRows>0);
  status(ledgerStatus,ledger.pending.length?'设备明细待核对：'+ledger.pending.slice(0,8).join('；')+(ledger.pending.length>8?'；另有'+(ledger.pending.length-8)+'项。':'。'):'设备数量、功率及确认成本已按同一明细汇总。年度电费另需填写年运行天数和确认电价。',ledger.pending.length>0);
  for(const p of ledger.pipes)put('pipe'+p.key+'Flow',p.flow);const pipeIssues=ledger.pipes.filter(p=>p.issue);status(pipeStatus,pipeIssues.length?pipeIssues.map(p=>p.name+'：'+p.issue).join('；'):'已登记管路参数齐备；耐压、流速及实际工况仍需工程核定。',pipeIssues.length>0);
  let previous=null;const simulationWarnings=[];
  for(let i=0;i<3;i++){
   const water=input['simWater'+i],feed=i===0?input.simFeed0:finite(previous)&&nonnegative(water)?previous+water:null;
   const area=input['simArea'+i],designFlux=i===0?input.simFlux0:input['simDiscounted'+i];
   const permeate=nonnegative(area)&&nonnegative(designFlux)?area*designFlux/1000:null,concentrate=finite(feed)&&finite(permeate)?feed-permeate:null;
   if(i>0){put('simFeed'+i,feed);put('simFlux'+i,designFlux);}put('simPermeate'+i,permeate);put('simConcentrate'+i,concentrate);previous=nonnegative(concentrate)?concentrate:null;
   if(finite(concentrate)&&concentrate<0)simulationWarnings.push('第'+(i+1)+'组透析流量超过进料流量。');
  }
  const hasSimulation=[...manual.keys()].filter(k=>k.startsWith('sim')).some(key=>state[key]?.trim());
  status(simStatus,simulationWarnings.join(' ')||(!hasSimulation?values.C8==='批次式'?'批次式单组内循环可跳过分组模拟。':'按需填写；连续式分组需各倍数点实验通量、各组面积和补水条件。':'透析流量 = 设计面积 × 设计通量 ÷ 1000；浓缩液流量 = 进料 − 透析；后组进料 = 前组浓缩液流量 + 本组补水。'),simulationWarnings.length>0);
 }
 return {update,save(){return {standardName,values:binding.snapshot(),caseLinks:[...linked],casePipes:structuredClone(casePipes),...(casePipeAuto?{casePipeAuto:true}:{}),open,sections:Object.fromEntries(sections.map(({key,detail})=>[key,detail.open]))};}};
}

export function mountStepOne(root,{initial={},onDraft,onConfirm}){
 const {fields,options}=catalog.schema;
 const saved=structuredClone(initial);
 let initializing=true,alive=true;
 const values=Object.fromEntries([...fields.filter(f=>!f.auto).map(f=>[f.cell,'']),...options.map(([k])=>[k,''])]);
 for(const key of Object.keys(values))if(typeof saved.values?.[key]==='string')values[key]=saved.values[key];
 const notes={};for(const [key,value] of Object.entries(saved.notes||{}))if(typeof value==='string')notes[key]=value;
 const validPoint=p=>Array.isArray(p)&&p.length===3&&p.every(v=>typeof v==='string');
 const points=Array.isArray(saved.points)&&saved.points.length&&saved.points.length<=50&&saved.points.every(validPoint)?saved.points:Array.from({length:5},()=>['','','']);
 const pages=['project','process','system','delivery'];let current=pages.includes(saved.tab)?saved.tab:'project';
 const choiceViews=new Map(),autoViews=new Map(),numericViews=new Map(),validationViews=new Map();
 const labDetails=root.querySelector('#m-lab-block');labDetails.open=saved.labOpen===true;
 const labGroups=new Set(['introduction','feed','experiment','evaluation']);
 const attempted=new Set();let checkingAll=false;let marked=[];
 const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 function registerValidation(key,element,focus){
  const hint=make('p','m-error m-validation-hint');hint.id='m-validation-'+key.replace(/[^a-zA-Z0-9_-]/g,'-');hint.hidden=true;element.append(hint);
  const described=focus.getAttribute('aria-describedby');focus.setAttribute('aria-describedby',[described,hint.id].filter(Boolean).join(' '));
  validationViews.set(key,{element,focus,hint});
 }
 function snapshot(){return structuredClone({values,notes,points,tab:current,labOpen:labDetails.open,designReview:designReview.save(),processRoutes:routeManager.save()});}
 function persist(){if(alive&&!initializing)onDraft(snapshot());}
 function noteFor(key,label,placeholder='请输入备注信息'){
  const wrap=make('label','m-field m-other-note');wrap.hidden=true;
  const caption=make('span','',label);const area=make('textarea');area.id='m-note-'+key;area.setAttribute('aria-label',label);area.placeholder=placeholder;area.value=notes[key]||'';
  area.addEventListener('input',()=>{notes[key]=area.value;update();persist();});wrap.append(caption,area);registerValidation('note:'+key,wrap,area);return wrap;
 }
 function choiceFor(f,showNeeded=false){
  const horizontal=f.group==='material';
  const group=make(horizontal?'div':'fieldset','m-field'+(f.full?' m-full':'')+(horizontal?' m-material-row':''));group.dataset.choice=f.cell;
  const heading=make(horizontal?'span':'legend',horizontal?'m-material-label':'',f.label);
  if(horizontal){heading.id='m-choice-heading-'+f.cell;group.setAttribute('role','group');group.setAttribute('aria-labelledby',heading.id);}
  group.append(heading);
  const choices=make('div','m-choice');const boxes=[];
  const all=[...new Set((f.options||['不需要','需要']).filter(x=>x!=='未选择'&&!x.startsWith('其他')).concat('其他'))];
  if(values[f.cell]?.startsWith('其他'))values[f.cell]='其他';
  const wrap=noteFor(f.cell,f.label+'备注',f.notePlaceholder||'请输入其他内容或补充要求');
  const refresh=()=>{boxes.forEach(box=>box.checked=values[f.cell]===box.value);wrap.hidden=values[f.cell]!=='其他'&&!(showNeeded&&values[f.cell]==='需要');};
  all.forEach((name,i)=>{const row=make('label');const box=make('input');box.type='checkbox';box.value=name;box.id='m-choice-'+f.cell+'-'+i;box.setAttribute('aria-label',f.label+'：'+name);row.append(box,make('span','',name));choices.append(row);boxes.push(box);
   box.addEventListener('change',()=>{values[f.cell]=box.checked?name:'';refresh();update();persist();});
  });
  group.append(choices,wrap);if(f.hint)group.append(make('small','',f.hint));
  if(f.derived){const derived=make('small');derived.id='m-derived-'+f.derived;group.append(derived);}
  registerValidation(f.cell,group,boxes[0]);choiceViews.set(f.cell,{refresh,wrap,boxes});refresh();return group;
 }
 function checklistFor(f){
  const group=make('fieldset','m-checklist');group.dataset.multi=f.cell;group.append(make('legend','',f.label));
  let data={selected:[],notes:''};try{const d=JSON.parse(values[f.cell]||'{}');if(Array.isArray(d.selected))data={selected:d.selected,notes:typeof d.notes==='string'?d.notes:''};}catch{}
  const boxes=[];const supplement=Number.isInteger(f.supplementFrom)?make('fieldset','m-supplement'):null;
  if(supplement)supplement.append(make('legend','','选配'));
  const items=[...f.checklist,['其他']];
  items.forEach(([name,description],i)=>{const row=make('label','m-check-row');const box=make('input');box.type='checkbox';box.value=name;box.checked=data.selected.includes(name);box.setAttribute('aria-label',f.label+'：'+name);box.id='m-check-'+f.cell+'-'+i;const text=make('span');text.append(make('b','',name));if(description)text.append(make('small','',description));row.append(box,text);(supplement&&i>=f.supplementFrom?supplement:group).append(row);boxes.push(box);});
  if(supplement)group.append(supplement);
  const other=noteFor(f.cell+'Other',f.label+'其他备注');(supplement||group).append(other);
  const general=make('label','m-field m-check-notes');general.append(make('span','','补充说明（选填）'));const area=make('textarea');area.setAttribute('aria-label',f.group==='scope'?'安装范围补充说明':'项目文件补充说明');area.placeholder=f.placeholder||'请填写补充说明';area.value=data.notes;general.append(area);group.append(general);
  const commit=()=>{const selected=boxes.filter(b=>b.checked).map(b=>b.value);values[f.cell]=selected.length||area.value.trim()?JSON.stringify({selected,notes:area.value}):'';other.hidden=!selected.includes('其他');update();persist();};
  boxes.forEach(box=>box.addEventListener('change',commit));area.addEventListener('input',commit);other.hidden=!data.selected.includes('其他');return group;
 }
 function validateNumber(input,f){
  let error='';const n=input.value===''?null:Number(input.value);
  if(input.validity.badInput||n!==null&&!Number.isFinite(n))error='请输入有效数值';
  else if(n!==null&&f.integer&&!Number.isInteger(n))error='请填写整数套数';
  else if(n!==null&&f.min!==undefined&&n<f.min)error='数值不能小于 '+f.min;
  else if(n!==null&&f.max!==undefined&&n>f.max)error='数值不能大于 '+f.max;
  input.setAttribute('aria-invalid',String(!!error));input.setCustomValidity(error);const hint=root.querySelector('#m-error-'+f.cell);if(hint){hint.textContent=error;hint.hidden=!error;}return !error;
 }
 function inputFor(f){
  if(f.checklist)return checklistFor(f);
  if(f.options)return choiceFor(f);
  const label=make('label','m-field'+(f.full?' m-full':'')+(f.auto?' m-auto-field':''));
  const caption=make('span','',f.label);if(f.required)caption.append(make('span','m-required',' *'));if(f.auto)caption.append(make('b','m-auto-tag','自动计算'));label.append(caption);
  const control=make(f.textarea?'textarea':'input');control.id='m-field-'+f.cell;control.dataset.cell=f.cell;control.setAttribute('aria-label',f.label);control.placeholder=f.auto?'待填写':f.placeholder||'请填写';
  if(!f.textarea)control.type=f.type||'text';control.value=values[f.cell]||'';
  if(f.auto){control.readOnly=true;control.setAttribute('aria-readonly','true');control.removeAttribute('type');control.type='text';autoViews.set(f.cell,control);}
  else if(f.type==='number'){
   control.step=String(f.step||.1);if(f.min!==undefined)control.min=String(f.min);if(f.max!==undefined)control.max=String(f.max);
   numericViews.set(f.cell,{input:control,field:f});
   control.addEventListener('blur',()=>{if(control.value!==''&&Number.isFinite(Number(control.value))){control.value=String(Math.round((Number(control.value)+Number.EPSILON)*10)/10);values[f.cell]=control.value;}validateNumber(control,f);update();persist();});
  }
  if(f.textarea)label.append(control);else{const frame=make('div','m-control');frame.append(control);if(f.unit)frame.append(make('span','m-unit',f.unit));label.append(frame);}
  if(f.hint)label.append(make('small','',f.hint));
  if(!f.auto&&f.type==='number'){const error=make('p','m-error');error.id='m-error-'+f.cell;error.hidden=true;control.setAttribute('aria-describedby',error.id);label.append(error);}
  if(!f.auto){registerValidation(f.cell,label,control);control.addEventListener('input',()=>{values[f.cell]=control.value;if(f.type==='number')validateNumber(control,f);update();persist();});}return label;
 }
 fields.filter(f=>!['process','factor-results','recovery-results','material','operation','clean'].includes(f.group)).forEach(f=>{const target=root.querySelector('#m-'+f.group+'-fields');if(!target)throw Error('Missing field group '+f.group);target.append(inputFor(f));});

 options.forEach(([cell,label,placeholder])=>{const row=make('div','m-option');row.append(choiceFor({cell,label,options:['不需要','需要','其他'],notePlaceholder:placeholder||'请输入规格、工艺或补充要求'}));root.querySelector('#m-option-fields').append(row);});
 function renderPoints(){
  const rows=root.querySelector('#m-point-rows');rows.replaceChildren();
  points.forEach((point,i)=>{const row=make('tr');row.append(make('td','',String(i+1)));point.forEach((value,j)=>{const td=make('td');const input=make('input');input.type='number';input.step='0.1';input.min='0';input.placeholder='请填写';input.value=value;input.setAttribute('aria-label','点位 '+(i+1)+' '+['浓缩倍数','通量','压力'][j]);input.addEventListener('input',()=>{point[j]=input.value;update();persist();});input.addEventListener('blur',()=>{if(input.value!==''&&Number.isFinite(Number(input.value))){input.value=String(Math.round(Number(input.value)*10)/10);point[j]=input.value;}update();persist();});td.append(input);registerValidation('point:'+i+':'+j,td,input);row.append(td);});rows.append(row);});
  root.querySelector('#m-add-point').disabled=points.length>=50;
 }
 root.querySelector('#m-add-point').addEventListener('click',()=>{if(points.length>=50)return;points.push(['','','']);renderPoints();update();persist();});renderPoints();
 function number(key){const raw=values[key];if(typeof raw!=='string'||!raw.trim())return null;const value=Number(raw);return Number.isFinite(value)?value:null;}
 const positive=n=>n!==null&&n>0,nonnegative=n=>n!==null&&n>=0;
 const divide=(a,b)=>nonnegative(a)&&positive(b)?a/b:null;
 function calculateFactorResults(feed,factor,water,flux,hours,element){
  const concentrate=nonnegative(feed)&&factor!==null&&factor>=1?feed/factor:null;
  const filtrate=concentrate!==null&&nonnegative(water)?feed-concentrate+water:null;
  const area=filtrate!==null&&positive(flux)&&positive(hours)?filtrate*1000/flux/hours:null;
  return {factorConcentrate:concentrate,factorFiltrate:filtrate,factorWaterRatio:divide(water,concentrate),factorArea:area,factorCount:divide(area,element)};
 }
 const routeManager=createProcessRoutes(root,saved.processRoutes,fields,values,notes,saved.designReview,()=>{update();persist();},points);
 const designReview={save:()=>saved.designReview||{},update:()=>routeManager.update()};
 function update(){
  const feed=number('C10'),percent=number('C12'),flux=number('F7'),hours=number('C11'),element=number('F11');
  const dialysis=nonnegative(feed)&&nonnegative(percent)&&percent<=100?feed*percent/100:null;
  const concentrate=dialysis===null?null:feed-dialysis;
  const area=dialysis!==null&&positive(flux)&&positive(hours)?dialysis*1000/flux/hours:null;
  const labArea=number('labArea'),labCount=number('labCount');
  const computed={...calculateFactorResults(feed,number('concentrationFactor'),number('C15'),flux,hours,element),C16:dialysis,C13:concentrate,F15:area,F16:divide(area,element),C14:divide(number('C15'),concentrate),
   labRatio:divide(number('labFeed'),number('labConcentrate')),labWaterRatio:divide(number('labWater'),number('labConcentrate')),
   labLoad:divide(number('labFeed'),positive(labArea)&&positive(labCount)?labArea*labCount:null)};
  autoViews.forEach((input,key)=>{const v=computed[key];input.value=v===null||!Number.isFinite(v)?'':v.toFixed(1);});
  designReview.update({computed,values,notes});
  root.querySelector('#m-derived-explosion').textContent='防爆要求 · '+(!values.C19?'待选择':values.C19==='防爆'?'ExdⅡBT4':values.C19==='其他'?'按备注确认':'无');
  root.querySelector('#m-derived-cabinet').textContent='资质要求 · '+(!values.C23?'待选择':values.C23==='需要'?'高低压柜生产资质、CCC 认证等':values.C23==='其他'?'按备注确认':'无');
  root.querySelector('#m-option-count').textContent='已选 '+options.filter(([k])=>values[k]==='需要'||values[k]==='其他').length+' 项';
  root.querySelector('#m-fill-status').textContent='已填写 '+Object.values(values).filter(v=>v.trim()).length+' 项';
  refreshValidation();
 }
 const fieldPage=f=>['basic','extra'].includes(f.group)?'project':labGroups.has(f.group)?'process':['process','factor-results','recovery-results','material','operation','clean'].includes(f.group)?'module':['scope','document'].includes(f.group)?'delivery':'system';
 function collectIssues(page){
  const issues=[];
  const add=(key,message)=>{const view=validationViews.get(key);if(view)issues.push({key,message,page,...view});};
  for(const f of fields){
   if(fieldPage(f)!==page||f.auto||f.checklist||labGroups.has(f.group)&&!labDetails.open)continue;
   const required=!f.optional||labGroups.has(f.group);
   if(required&&!values[f.cell]?.trim())add(f.cell,f.options?'请勾选'+f.label:'请填写'+f.label);
   else if(f.type==='number'&&values[f.cell]?.trim()&&!validateNumber(numericViews.get(f.cell).input,f))add(f.cell,numericViews.get(f.cell).input.validationMessage);
  }
  
  for(const [key] of choiceViews){const field=fields.find(f=>f.cell===key);const owner=field?fieldPage(field):'project';if(owner===page&&values[key]==='其他'&&!notes[key]?.trim())add('note:'+key,'请填写“其他”的具体内容');}
  for(const f of fields.filter(f=>f.checklist&&fieldPage(f)===page)){let selected=[];try{selected=JSON.parse(values[f.cell]||'{}').selected||[];}catch{}if(selected.includes('其他')&&!notes[f.cell+'Other']?.trim())add('note:'+f.cell+'Other','请填写“其他”的具体内容');}
  if(page==='process'&&labDetails.open)points.forEach((point,i)=>{
   if(!point.some(v=>v.trim()))return;
   point.forEach((v,j)=>{if(!v.trim())add('point:'+i+':'+j,'请补全此点位');else if(!validationViews.get('point:'+i+':'+j).focus.validity.valid)add('point:'+i+':'+j,'请输入不小于 0 的一位小数');});
  });
  issues.push(...routeManager.issues(page));
  return issues.sort((a,b)=>a.element===b.element?0:a.element.compareDocumentPosition(b.element)&Node.DOCUMENT_POSITION_PRECEDING?1:-1);
 }
 function refreshValidation(){
  for(const view of marked){view.element.classList.remove('m-missing');view.hint.hidden=true;view.focus.setAttribute('aria-invalid','false');}marked=[];
  const all=[...attempted].flatMap(collectIssues);
  for(const issue of all){issue.element.classList.add('m-missing');issue.hint.textContent=issue.message;issue.hint.hidden=false;issue.focus.setAttribute('aria-invalid','true');marked.push(issue);}
  const summary=root.querySelector('#m-validation-summary');const shown=checkingAll?all:all.filter(issue=>issue.page===current);summary.hidden=!shown.length;
  if(shown.length){summary.textContent=(checkingAll?'本步':'本分区')+'还有 '+shown.length+' 项未完成，已高亮标出，请补充后继续。';root.querySelector('#m-fill-status').textContent='还有 '+shown.length+' 项待完善';}
  return all;
 }
 function show(page){current=page;root.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===page)));pages.forEach(key=>root.querySelector('#m-pane-'+key).hidden=key!==page);root.querySelector('#m-back').disabled=page==='project';root.querySelector('#m-next').textContent={project:'下一项 · 工艺设计参数',process:'下一项 · 系统要求',system:'下一项 · 范围与交付',delivery:'确认本步填写内容'}[page];refreshValidation();persist();}
 function focusIssue(issue){show(issue.page);issue.reveal?.();issue.element.scrollIntoView({block:'center',behavior:'instant'});issue.focus.focus({preventScroll:true});}
 function syncLab(){root.querySelector('#m-lab-toggle-hint').textContent=labDetails.open?'已展开 · 点击收起':'按需填写 · 点击展开';update();persist();}
 labDetails.querySelector('summary').addEventListener('click',event=>{event.preventDefault();labDetails.open=!labDetails.open;syncLab();});
 labDetails.addEventListener('toggle',syncLab);
 root.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>show(button.dataset.tab)));
 root.querySelector('#m-back').addEventListener('click',()=>show(pages[Math.max(0,pages.indexOf(current)-1)]));
 root.querySelector('#m-next').addEventListener('click',async()=>{
  const index=pages.indexOf(current);checkingAll=index===3;
  if(checkingAll)pages.forEach(page=>attempted.add(page));else attempted.add(current);
  const all=refreshValidation();const issues=checkingAll?all:all.filter(issue=>issue.page===current);
  if(issues.length){focusIssue(issues[0]);persist();return;}
  if(index<3){show(pages[index+1]);root.querySelector('.m-tabs').scrollIntoView({block:'start'});return;}
  try{await onConfirm(snapshot());if(alive)root.querySelector('#m-fill-status').textContent='步骤一已确认，参数将用于后续清单。';}catch{}
 });
 update();show(current);
 initializing=false;
 return {snapshot, destroy(){alive=false;root.replaceChildren();}};
}
