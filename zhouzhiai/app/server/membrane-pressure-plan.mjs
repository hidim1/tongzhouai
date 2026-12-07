import {normalizePiping,pipeLinks,qualifiedPipeWall} from '../shared/membrane-piping.mjs';
import {branchSourceKnown} from './membrane-branch-ratings.mjs';
import {coilClass,trialHousing} from '../shared/membrane-pressure-class.mjs';
import {evaluateGuidelineSelection} from '../shared/membrane-guideline-selection.mjs';
import {deriveCaseWorkflow} from '../shared/membrane-case-workflow.mjs';
import {projectFluxBasis} from '../shared/membrane-case-design.mjs';

const round=x=>String(+x.toFixed(3));
const positive=x=>Number.isFinite(+x)&&+x>0?+x:null;
const count=x=>Number.isSafeInteger(+x)&&+x>0?+x:null;
const coils=['卷式纳滤','卷式反渗透'];
const other=['陶瓷超滤','管式膜','中空超滤','DTRO'];

// Pressure zones are functional boundaries. Never propagate the system rating
// to pump suction, filtrate, a throttled return, CIP, or instrument spans.
export function pressurePlan(d,node,conditions,rows){
 const type=node.type,v={C35:d.values.C35,...node.values,...conditions},r=node.review?.values||{},p=positive(v.F14);
 if(![...coils,...other].includes(type)||!p)return null;
 const checks=evaluateGuidelineSelection(type,v,r,node.notes||{}).checks;
 const notes=[],warnings=[];
 const warn=t=>{if(t&&!warnings.includes(t))warnings.push(t)};
 const rating=positive(coils.includes(type)?r.housingRating:r.sel_pressureRating);
 if(rating&&rating<p)warn('已填耐压 '+rating+' bar 低于设计最高压力 '+p+' bar，须重新选型。');
 const title='设计最高压力 '+p+' bar';
 if(!coils.includes(type)){
  for(const x of checks.filter(x=>x.status==='conflict'&&['tubular-match','tubular-temperature','dtroCheck','dtroSample','high-pressure-check'].includes(x.id)))warn(x.label+'与项目条件冲突，'+x.reason);
  if(type==='陶瓷超滤'){
   notes.push('常规按 6 bar 设计，一般设备耐压 8 bar。');
   if(p>6)warn(p>8?'超出一般陶瓷设备耐压，须专项核对组件及膜压差。':'超过常规设计值，核对膜压差和选型依据。');
  }
  if(type==='管式膜'){
   const model=positive(checks.find(x=>x.id==='tubular-pressure')?.value);
   const channel=({6:8,8:8,12:7})[Number(r.sel_channel)];
   if(model&&channel&&model!==channel)warn('管式膜型号和流道对应的耐压不一致。');
   const limit=model&&channel?Math.min(model,channel):model||channel;
   if(!limit)warn('须明确管式膜型号或流道内径。6、8 mm 对应 8 bar，12 mm 对应 7 bar。');
   else{
    notes.push('管式膜进压上限 '+limit+' bar，允许反压另核。');
    if(p>limit)warn('设计最高压力超过管式膜进压上限 '+limit+' bar。');
    const a=r.sel_commonPressure,b=r.sel_otherLoss,loss=positive(r.sel_unitLoss);
    if(loss&&[a,b].every(x=>String(x??'').trim()!==''&&Number.isFinite(+x)&&+x>=0)){
     const n=Math.max(0,Math.floor((Math.min(p,limit,rating??Infinity)-a-b)/loss+1e-10));
     notes.push('按公共压力和逐支压损核算，单列最多串联 '+n+' 支。');
     if(!n||count(r.sel_selectedSeries)>n)warn('当前串联方案压差不足，请复核排列。');
    }
   }
  }
  if(type==='中空超滤')notes.push('气擦洗设计压力 1–1.5 bar，气源与过滤、反洗压力分别核对。');
  if(type==='DTRO'){
   notes.push('各膜组件透析出口分别配置止回阀和取样阀，清洗压损按实际组件核算。');
   for(const x of rows.filter(x=>x.sourceKey?.startsWith('dtro-')))notes.push(x.name+'，本模块合计 '+(x.qty??'待确认')+(x.qty==null?'':' 台'));
  }
  if(!rating)warn('组件额定耐压待厂家型号及温度条件确认。');
  return {title,notes,warnings,dtro:type==='DTRO'};
 }
 const instruments=rows.filter(x=>x.sourceKey?.startsWith('study-')&&x.qty!==0);
 if(instruments.length){
  notes.push('测点按同标准号工艺材料清单。量程须复核峰值和温压适用条件。以下数量为本模块合计。');
  for(const x of instruments)notes.push([x.section.split(' · ').at(-1),x.name,x.spec,x.material,x.qty==null?'数量待确认':x.qty+' '+x.unit].filter(Boolean).join('  '));
 }
 const c=coilClass(p);
 const pipes=normalizePiping(r.pipeDetails).pipes;
 for(const pipe of pipes.filter(x=>x.source&&branchSourceKnown(x)&&x.pressure&&x.link)){
  const label=pipeLinks.find(x=>x.key===pipe.link)?.label||pipe.link;
  const wall=qualifiedPipeWall(pipe);
  if(['membrane-in','loop-return','retHeader__retCV'].includes(pipe.link)&&/^PN[0-9.]+$/.test(pipe.pressure)&&+pipe.pressure.slice(2)<p)
   warn(label+' 的 '+pipe.pressure+' 低于系统最高设计压力，须核对本段实际压力边界。');
  if(!wall)warn(label+' 缺匹配的材质、尺寸或壁厚依据，不跨档套用。');
  notes.push([label,pipe.size,pipe.material,pipe.pressure,wall?.thickness?'壁厚 '+wall.thickness+' mm':''].filter(Boolean).join(' · '));
 }
 if(v.C9==='不停机 CIP'){
  notes.push('在线清洗时各组透析出口设无弹簧止回阀。');
  if(c.protect)warn('高压在线清洗切换须核对降压、隔离和联锁。');
 }
 if(v.C9==='停机 CIP')notes.push('停机清洗按独立透析总管设置止回阀。');
 if(/^研发标准号 /m.test(v.processRequirement||'')&&p!==40)warn('压力已改变，不沿用 40 bar 标准泵组合和配套清单，须复核原装芯、排列和清洗配置。');
 if(!c.grade)warn('超过准则最高 160 bar 档，须专项设计，不外推压力档或壁厚。');
 const wf=deriveCaseWorkflow(v,r,[],projectFluxBasis(d,node),node.review?.standardName);
 const flow=wf.caseDesign.production.productionRequired;
 if(flow>0&&v.C8==='批次式')notes.push('生产输料需求 '+round(flow)+' m³/h，增压段按同流量核算，兼清洗时另核峰值。');
 else if(v.C8==='批次式')warn(c.protect?'高压批次输料需两倍浓缩点通量和装膜面积，按该点透析流量的两倍核算。':'批次输料须同时满足平均透析流量的 3–5 倍和两倍浓缩点透析流量的两倍。');
 if(v.C8==='连续式'){
  const q=positive(r.sel_productionFeed);
  if(q)notes.push('连续生产输料及增压流量按 '+q+' m³/h 核算。');
  else warn('连续运行需明确单位时间进料量，另核清洗和反洗峰值。');
 }
 if(wf.requiredBoostHead>0)notes.push('增压段总扬程 '+wf.requiredBoostHead+' m，按选泵工况 '+r.casePumpPressure+' bar 核算。');
 else if(!positive(r.pump1Head))warn('增压扬程需选泵工况压力、密度和各泵扬程分配依据。');
 for(const t of wf.conflicts)warn(t);
 const trial=trialHousing(v,r);
 if(!count(r.cores)&&trial)notes.push(trial.reason+'，装芯数待确认。');
 if(c.protect&&+r.cores===4&&r.selectionPoorFeed!=='是'&&r.selectionApplication==='工业物料')warn('高压工业物料优先六芯，当前四芯须核对污染条件或特殊布置。');
 if(r.selectionApplication==='食品/卫生级'||r.selectionApplication==='水处理'&&p<15&&r.selectionHotSanitation==='是'){
  notes.push('该工况优先不锈钢膜壳，核对温度降额。');
  if(v.F21==='FRP')warn('已填 FRP 与该工况的膜壳材质要求不一致。');
 }
 const perShell=count(r.cores)*positive(v.F11)*positive(v.F7)/1000;
 if(perShell>0){
  notes.push('按装芯及设计通量核算，单壳透析 '+round(perShell)+' m³/h。');
  if(perShell>1.6)warn('单壳透析超过 1.6 m³/h，核对双口出水、实际通径和峰值流速。');
 }
 if(c.radial)notes.push('压力表优先径向安装，量程按测点工况选取。');
 if(c.protect){
  notes.push('高压泵前设止回保护。按独立进泵管路核量，校核反向耐压。');
  notes.push('浓液调节阀前后分别核压。本阀选型压力超过 40 bar 时选两级或多级降噪型，噪声低于 80 dB。');
  if(r.sel_highPressureCheck==='否')warn('已选不设泵前止回，与高压保护要求冲突。');
  if(!rows.some(x=>x.sourceKey==='extra-high-pressure-inlet-check'&&x.qty>0))warn('高压泵前止回数量或供货范围待确认。');
 }
 if(p>120)warn('原标准壁厚表未覆盖本压力，需补充管材和壁厚核算依据。');
 const zone=link=>{
  const items=pipes.filter(x=>x.link===link&&x.source&&branchSourceKnown(x)&&/^PN[0-9.]+$/.test(x.pressure));
  const ratings=[...new Set(items.map(x=>x.pressure))];
  if(ratings.length>1)warn('同一管段存在多个耐压等级，请核实分界。');
  return ratings.length===1?ratings[0]:'耐压待核';
 };
 const zones={inlet:zone('booster-in'),membrane:zone('membrane-in'),before:zone('retHeader__retCV'),after:zone('retCV__retSelector'),product:zone('product-out')};
 return {zones,title:title+' · '+c.band+'系统'+(c.grade?' · 研发档 '+c.grade+' bar':' · 超出分档'),notes,warnings,high:c.protect};
}

// Draw the protection boundary even when a detailed single-unit P&ID is
// unavailable. No scale, pipe designation or number of inlet branches implied.
export function drawPressure(m,y,{text,line,box}){
 const p=m.pressure;
 text(0,y,m.ref+'   '+m.type+'   '+p.title,'UNIT',4);y-=12;
 if(p.dtro){
  box(0,y,80,18,'UNIT');text(4,y-11,'单个 DTRO 膜组件','UNIT',3);
  line([80,y-9],[144,y-9]);line([144,y-9],[140,y-7]);line([144,y-9],[140,y-11]);
  box(144,y,110,18,'UNIT');text(148,y-11,'透析出口止回及取样','UNIT',3);
  text(265,y-11,'逐组件配置，安装次序和接口另核','NOTE',3);y-=32;
 }
 if(p.zones){
  const z=p.zones;
  for(const [x,w,t] of [[0,104,'供液侧 '+z.inlet],[145,100,p.high?'高压泵':'供压段按项目配置'],[278,113,'膜组入口 '+z.membrane],[435,100,'浓液阀前 '+z.before],[555,65,'阀后 '+z.after]]){
   box(x,y,w,18,'UNIT');text(x+4,y-11,t,'UNIT',3);
  }
  for(const [a,b] of [[104,145],[245,278],[391,435],[535,555]]){
   line([a,y-9],[b,y-9]);for(const sign of [-1,1])line([b-4,y-9+sign*2],[b,y-9]);
  }
  if(p.high)for(const [a,b] of [[[120,5],[120,13]],[[120,5],[129,9]],[[120,13],[129,9]],[[129,5],[129,13]]])line([a[0],y-a[1]],[b[0],y-b[1]]);
  if(p.high)text(109,y-23,'泵前止回','FLOW',3);
  line([334,y-18],[334,y-32]);line([334,y-32],[438,y-32]);
  for(const sign of [-1,1])line([434,y-32+sign*2],[438,y-32]);
  text(442,y-33,'透析产品侧 '+z.product,'FLOW',3);
  text(0,y-45,'压力分区示意。并联支数、阀门位置及供货界面以确认图纸为准。','NOTE',3);
  y-=56;
 }
 for(const s of [...p.notes,...p.warnings])for(const t of s.match(/.{1,105}/gu)||[]){text(0,y,t,'NOTE',3);y-=8}
 return y-16;
}

// All four paired material schedules agree on these measurement locations.
// Do not derive a range from PN. Do not add a second set over a supplied drawing.
export function addStudyInstruments(m,node,rows,warnings,schedule,detached,control){
 const v=node.values,r=node.review?.values||{};
 const own=rows.filter(x=>x.module===m.id);
 const add=(key,area,name,spec,material,per,unit='台')=>{
  rows.push({id:m.id+'/'+key,module:m.id,sourceKey:key,section:m.label+' · '+area,
   name,spec,material,brand:'',unit,per,qty:per===null?null:per*m.count});
 };
 if(detached){
  for(const [key,area,name,match] of [['feed','进料模块','输料泵',/输料泵|进料泵/],['boost','增压模块','增压泵',/增压泵/],['control','浓液模块','浓液调节阀',/调节阀/]]){
   if(!own.some(x=>match.test(x.name))&&!(key==='feed'&&r.pump0Count==='0'||key==='boost'&&r.pump1Count==='0'||key==='control'&&r.bom39State==='不配置'))
    add('reselect-'+key,area,name,'按设计','',null);
  }
  return;
 }
 if(!schedule||m.detail||control!=='触摸屏全自动'||v.F25!=='316L'||v.F20!=='变频电机'||
   !r.bom47Source?.startsWith(schedule.match.name+' 同标准号')||r.bom47State!=='配置')return;
 const conflicts=own.some(x=>/压力表|压力传感器|温度传感器|调节阀/.test(x.name))||
  Object.entries(r).some(([k,x])=>x&&/^(?:bom(?:6|7|15|16|23|24|32|33|39|43)\w+|casePumpPressure|.*(?:GaugeRange|SensorRange))$/.test(k));
 if(conflicts){warnings.push(m.ref+' 已有测点或阀门选型，未叠加研发清单。');return}
 const valveDN=({5:40,8:50,12:65,18:80})[schedule.match.shells];
 for(const [key,area,count,span] of [['filter','保安过滤模块',2,'0–1 MPa'],['high','增压与内循环',3,'0–4 MPa'],['product','透析模块',1,'0–0.16 MPa']]){
  add('study-'+key+'-gauge',area,'压力表',span+'，径向','316L',count,'个');
  if(key!=='product')add('study-'+key+'-sensor',area,'压力传感器',span,'316Ti',2);
 }
 add('study-control','浓液模块','电动调节阀','DN'+valveDN+'，PN40','316L',1);
 add('study-temperature','浓液模块','温度传感器','0–100 ℃，插深 50 mm','316',1);
}
