import {pumpLoadEstimate} from './membrane-pump-rules.mjs';
import {otherEquipmentLedger} from './membrane-bom.mjs';
export const pumpNames=['输料泵','增压泵1','增压泵2','循环泵1','循环泵2','清洗泵','补水泵','计量泵','碱计量泵'];
export const equipmentExtraFields=[['Standby','备用数量','台'],['Hours','本工况日运行时长','h/d'],['Load','本工况电耗系数',''],['UnitPrice','确认单价','元/台'],['PriceSource','单价依据及版本','text'],['Source','选型依据及版本','text']];
export const pipeKinds=[{key:'Feed',name:'输料管路',pump:0,column:'J'},{key:'LoopA',name:'循环1管路',pump:3,column:'L'},{key:'LoopB',name:'循环2管路',pump:4,column:'M'},{key:'Makeup',name:'补水管路',pump:6,column:'N'},{key:'Cleaning',name:'清洗进水管路',pump:5,column:'P'}];
export const number=v=>typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
const ok=x=>x!==null&&Number.isFinite(x),nn=x=>ok(x)&&x>=0,count=x=>nn(x)&&Number.isSafeInteger(x);
const multiply=(...v)=>v.every(nn)?v.reduce((a,b)=>a*b,1):null;
const total=(rows,key)=>rows.every(r=>nn(r[key]))?rows.reduce((s,r)=>s+r[key],0):null;
export function equipmentLedger(values={},notes={},state={},nodeId=''){
 const devices=number(values.deviceCount),deviceCount=count(devices)&&devices>0?devices:null;
 const material=values.F19==='其他'?(notes.F19?.trim()||''):(values.F19?.trim()||'');
 const rows=pumpNames.map((label,i)=>{
  const p='pump'+i,get=s=>state[p+s]?.trim()||'',num=s=>number(state[p+s]);
  const rawRunning=i===3?number(state.groupsA):i===4?number(state.groupsB):num('Count'),rawStandby=num('Standby');
  const running=count(rawRunning)?rawRunning:null,standby=count(rawStandby)?rawStandby:null,installed=multiply(1,running===null||standby===null?null:running+standby),inactive=installed===0;
  const rawPower=num('Power'),power=rawPower!==null&&rawPower>0?rawPower:null,flow=nn(num('Flow'))?num('Flow'):null,head=nn(num('Head'))?num('Head'):null;
  const loadEstimate=pumpLoadEstimate(i,get('Load')),load=loadEstimate.value,rawHours=num('Hours'),hours=nn(rawHours)&&rawHours<=24?rawHours:null;
  const price=nn(num('UnitPrice'))?num('UnitPrice'):null,priceSource=get('PriceSource');
  const installedPower=inactive?0:multiply(power,installed),runningPower=running===0?0:multiply(power,running),loadPower=running===0?0:multiply(runningPower,load),energy=running===0?0:multiply(loadPower,hours);
  const selectedMaterial=i<5?material:get('Material'),source=get('Source');
  const amount=inactive?0:priceSource&&get('Model')&&selectedMaterial&&source?multiply(installed,price):null;
  const missing=[];if(running===null)missing.push('运行数量');if(standby===null)missing.push('备用数量');
  if(!inactive){if(!get('Model'))missing.push('型号');if(!selectedMaterial)missing.push('材质');if(!source)missing.push('选型依据');if(power===null)missing.push('功率');if(load===null&&running!==0)missing.push('电耗系数');if(hours===null&&running!==0)missing.push('工况时长');if(amount===null)missing.push('单价及依据');}
  return {id:nodeId+':'+p,index:i,name:i===7?(get('Name')||label):label,model:get('Model'),flow,flowUnit:i>=7?'L/h':'m³/h',head,power,material:i<5?material:get('Material'),brand:get('Brand'),running,standby,installed,load,loadSource:loadEstimate.source,loadEstimated:loadEstimate.estimated,hours,price,priceSource,source:get('Source'),installedPower,runningPower,loadPower,energy,amount,nodeQuantity:multiply(installed,deviceCount),nodePower:multiply(installedPower,deviceCount),nodeAmount:multiply(amount,deviceCount),inactive,missing};
 });
 const pipes=pipeKinds.map(spec=>{
  const r=rows[spec.pump],raw=number(state['pipe'+spec.key+'Parallel']),parallel=count(raw)?raw:r.running===1?1:r.running===0?0:null;
  const validParallel=parallel!==null&&r.running!==null&&parallel<=r.running;
  const flow=validParallel?(parallel===0?0:multiply(r.flow,parallel)):null;
  const dn=number(state['pipe'+spec.key+'DN']),pn=number(state['pipe'+spec.key+'PN']);
  return {...spec,parallel:validParallel?parallel:null,flow,dn:dn!==null&&dn>0?dn:null,pn:pn!==null&&pn>0?pn:null,material:r.material,head:r.head,issue:!validParallel?'请确认本管路同时运行泵数':flow===null?'请补充选用泵流量':flow>0&&(!(dn>0)||!(pn>0))?'请确认实际口径和压力等级':''};
 });
 const installedPower=total(rows,'installedPower'),runningPower=total(rows,'runningPower'),loadPower=total(rows,'loadPower'),energy=total(rows,'energy'),amount=total(rows,'amount');
 const days=number(state.annualDays),price=number(state.electricityPrice),annualDays=days!==null&&days>0&&days<=366?days:null,electricityPrice=nn(price)?price:null;
 const feed=number(state.dailyFeedVolume),product=number(state.dailyProductVolume);
 const other=otherEquipmentLedger(state,deviceCount,nodeId),allAmount=amount!==null&&other.totals.amount!==null?amount+other.totals.amount:null;
 return {version:2,other,allEquipmentAmount:allAmount,allEquipmentNodeAmount:multiply(allAmount,deviceCount),deviceCount,rows,pipes,annualDays,electricityPrice,dailyFeedVolume:nn(feed)?feed:null,dailyProductVolume:nn(product)?product:null,totals:{running:total(rows,'running'),standby:total(rows,'standby'),installedPower,runningPower,loadPower,energy,amount,nodePower:multiply(installedPower,deviceCount),nodeAmount:multiply(amount,deviceCount),annualElectricity:multiply(energy,annualDays,electricityPrice)},known:{installedPower:rows.reduce((s,r)=>s+(r.installedPower??0),0),amount:rows.reduce((s,r)=>s+(r.amount??0),0)},pending:rows.flatMap(r=>r.missing.map(k=>r.name+'：'+k))};
}
