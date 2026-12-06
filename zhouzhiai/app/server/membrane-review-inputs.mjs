import {caseLinkKeys} from '../shared/membrane-case-workflow.mjs';
import {cipSourceFields} from '../shared/membrane-flow-engineering.mjs';
import {allGuidelineFields} from '../shared/membrane-guideline-selection.mjs';
import {selectionFields} from '../shared/membrane-selection-engine.mjs';
import {pumpConnectionKeys} from '../shared/membrane-pump-connection.mjs';
import {otherEquipmentCatalog,otherEquipmentFields,otherEquipmentSpec} from '../shared/membrane-bom.mjs';
import {equipmentExtraFields,pipeKinds} from '../shared/membrane-equipment.mjs';
import {catalog} from '../shared/membrane-step-one-catalog.mjs';
// 压力驱动膜准则 V2.0 正文 1–2 页。仅在明确的无循环路径且两列排列均为零时，
 // 把保留的旧选泵输入与本次选型分开。缺排列、另配备用或工况冲突均保留原值。
export function inactiveLoopSelection(values,ledger){
 const r=ledger?.savedReviewInputs?.values;
 if(!r||values?.C8!=='批次式'||values.C9!=='停机 CIP'||r.sel_operationProfile!=='批次停机清洗无内循环'||ledger.caseWorkflow?.conflicts?.length)return false;
 const zero=k=>/^0+(?:\.0+)?$/.test(String(r[k]??'').trim());
 return ['loopGroups','groupsA','groupsB','shellsA','shellsB'].every(zero)&&
  ['pump3Count','pump4Count','pump3Standby','pump4Standby','pipeLoopAParallel','pipeLoopBParallel'].every(k=>!String(r[k]??'').trim()||zero(k));
}
const reviewLabels={dailyFeedVolume:'确认日进料量',dailyProductVolume:'确认日产量',annualDays:'年运行天数',electricityPrice:'确认电价',designBasis:'本次设计依据',cores:'选用膜壳装芯数',shells:'选用膜壳数量',loopGroups:'设计内循环组数',shellsA:'排列一单组膜壳数',groupsA:'排列一组数',shellsB:'排列二单组膜壳数',groupsB:'排列二组数',loopFlowA:'单支膜壳循环流量一',twofoldFlux:'浓缩2倍点通量',arrangementNote:'内循环排列补充说明',fluxDiscount:'通量折扣',waterDiscount:'补水通量折扣'};
Object.assign(reviewLabels,Object.fromEntries(allGuidelineFields.map(f=>[f.key,f.label])));
Object.assign(reviewLabels,Object.fromEntries(selectionFields.map(f=>[f.key,f.label])));
Object.assign(reviewLabels,{cipFlow:'共用进料泵清洗供液流量',cipFeedHead:'共用进料泵清洗所需扬程',permeateConductivity:'透析液/纯水电导率',permeateConductivitySource:'透析液电导率依据及版本'});
for(const key of pumpConnectionKeys){const i=Number(key[4]);reviewLabels[key]=['输料泵','增压泵1','增压泵2','循环泵1','循环泵2','清洗泵','补水泵'][i]+(key.endsWith('Note')?'其他连接形式说明':key.endsWith('CasingPressure')?'本区段所需壳体耐压':'已确认连接形式');}
for(const f of cipSourceFields)if(!Object.hasOwn(reviewLabels,f.key))reviewLabels[f.key]=f.label;
export function reviewLabel(key){const bom=otherEquipmentSpec(key);if(bom)return bom.label;if(reviewLabels[key])return reviewLabels[key];let m=key.match(/^pump(\d)(Model|Flow|Head|Power|Material|Count|Brand|Name|Standby|Hours|Load|UnitPrice|PriceSource|Source)$/);if(m)return ['输料泵','增压泵1','增压泵2','循环泵1','循环泵2','清洗泵','补水泵','计量泵','碱计量泵'][+m[1]]+({Model:'型号',Flow:'流量',Head:'扬程',Power:'功率',Material:'材质',Count:'数量',Brand:'品牌',Name:'名称',Standby:'备用数量',Hours:'本工况日运行时长',Load:'本工况电耗系数',UnitPrice:'确认单价',PriceSource:'单价依据及版本',Source:'选型依据及版本'}[m[2]]);const pipe=key.match(/^pipe(Feed|LoopA|LoopB|Makeup|Cleaning)(Parallel|DN|PN)$/);if(pipe)return pipeKinds.find(p=>p.key===pipe[1]).name+({Parallel:'同时运行泵数',DN:'实际口径DN',PN:'实际压力等级PN'}[pipe[2]]);m=key.match(/^sim(Feed|Area|Flux|Ratio|Instant|Discounted|Water)([0-2])$/);if(m)return `第${+m[2]+1}组`+({Feed:'进料流量',Area:'设计面积',Flux:'模拟设计通量',Ratio:'浓缩倍数',Instant:'实验瞬时通量',Discounted:'折扣后通量',Water:'补水流量'}[m[1]]);return key;}
export function reviewUnit(k){const cip=cipSourceFields.find(f=>f.key===k);if(cip)return cip.unit;if(k==='cipFlow')return 'm³/h';if(k==='cipFeedHead')return 'm';if(/^pump[0-6]CasingPressure$/.test(k))return 'bar';if(k==='permeateConductivity')return 'μS/cm';const bom=otherEquipmentSpec(k);if(bom)return bom.suffix==='Count'?bom.item.unit:bom.suffix==='UnitPrice'?'元/'+bom.item.unit:'';if(k==='annualDays')return '天';if(k==='electricityPrice')return '元/kWh';if(k.endsWith('Standby'))return '台';if(k.endsWith('Hours'))return 'h';if(k.endsWith('UnitPrice'))return '元/台';if(k==='cores')return '支/壳';if(k==='shells'||k.startsWith('shells'))return '支';if(k.startsWith('groups')||k==='loopGroups')return '组';if(k.includes('Flow')||k.startsWith('simFeed')||k.startsWith('simWater'))return /^pump[78]Flow$/.test(k)?'L/h':'m³/h';if(k.includes('Head'))return 'm';if(k.includes('Power'))return 'kW';if(k.includes('Count'))return '台';if(k.includes('Area'))return 'm²';if(k.includes('Flux')||k.includes('Instant')||k.startsWith('simDiscounted'))return 'LMH';if(k.includes('Ratio'))return '倍';if(k.toLowerCase().includes('discount'))return '%';return '';}
export const coilReviewKeys=[...otherEquipmentCatalog.flatMap(r=>otherEquipmentFields.map(k=>r.key+k)),...Object.keys(reviewLabels),...pipeKinds.flatMap(p=>['Parallel','DN','PN'].map(k=>'pipe'+p.key+k)),...Array.from({length:9},(_,i)=>['Model','Flow','Head','Power','Material','Count','Brand',...equipmentExtraFields.map(([k])=>k),...(i===7?['Name']:[])].map(k=>'pump'+i+k)).flat(),...Array.from({length:3},(_,i)=>['Feed','Area','Flux','Ratio','Instant','Discounted','Water'].filter(k=>!(i>0&&['Feed','Flux'].includes(k))&&!(i===0&&k==='Water')).map(k=>'sim'+k+i)).flat()].filter(reviewField);
export function equipmentSpec(key){const p=catalog.equipmentCatalog.profiles['中空超滤'];if(key.startsWith('v_')){const f=p.variables.find(f=>'v_'+f.key===key);return f?{label:f.label,unit:f.unit,type:'number',preservePrecision:true}:null;}const m=key.match(/^r_([a-zA-Z]+)_([a-zA-Z]+)$/);if(!m)return null;const row=p.rows.find(r=>r.key===m[1]);const labels={model:'型号与厂家',installed:'安装数量',running:'运行数量',capacity:'单机有效能力',duty:'工况总能力需求',dutyHead:'工况扬程需求',head:'可用扬程',pumpEfficiency:'泵效率',motorEfficiency:'电机效率',power:'额定电输入功率',gasPressure:'额定气压',condition:'实际工作点说明',evidence:'依据与版本',excluded:'不配置或共用',reason:'不配置或共用说明'};return row&&labels[m[2]]?{label:row.label+' '+labels[m[2]],type:['model','condition','evidence','excluded','reason'].includes(m[2])?'text':'number',preservePrecision:true}:null;}
export function reviewField(key){if(key==='pipeDetails')return true;if(otherEquipmentSpec(key))return true;if(/^pump[0-4]Material$|^pump[34]Count$/.test(key))return false;return Object.hasOwn(reviewLabels,key)||/^pump[0-8](?:Model|Flow|Head|Power|Material|Count|Brand|Name|Standby|Hours|Load|UnitPrice|PriceSource|Source)$|^pipe(?:Feed|LoopA|LoopB|Makeup|Cleaning)(?:Parallel|DN|PN)$|^sim(?:Feed|Area|Flux|Ratio|Instant|Discounted|Water)[0-2]$/.test(key);}

// Persist saved inputs and known calculation bindings. A bound result keeps
// its origin; unbound recommendations are never promoted to project data.
export function savedReviewInputs(values={},caseLinks=[]) {
 const keys=new Set(coilReviewKeys);
 const links=caseLinkKeys(caseLinks);return {version:1,values:Object.fromEntries(Object.entries(values).filter(([key,value])=>keys.has(key)&&typeof value==='string'&&value.length<=12000)),...(links.length?{caseLinks:links}:{})};
}
export function reviewInputSpec(key) {
 if(!coilReviewKeys.includes(key))return null;
 const cip=cipSourceFields.find(f=>f.key===key);if(cip)return {...cip,type:cip.type==='choice'?'text':cip.type,...(cip.type==='choice'?{options:['已确认可以','已确认不可以','待确认']}:{min:['cipFlow','cipFeedHead','cipHoldUp'].includes(key)?0.1:0}),maxLength:600,preservePrecision:false};
 return allGuidelineFields.find(f=>f.key===key)||selectionFields.find(f=>f.key===key)||otherEquipmentSpec(key)||{
  label:reviewLabel(key),unit:reviewUnit(key),type:/(?:Model|Material|Brand|Name|Source|Connection|ConnectionNote)$|^(arrangementNote|designBasis)$/.test(key)?'text':'number',min:0,preservePrecision:true,
  ...(key==='designBasis'?{options:['浓缩倍率','回收率']}:{})
 };
}
