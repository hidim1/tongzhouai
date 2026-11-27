import {sharedFeedCleaningEvidence} from './membrane-case-workflow.mjs';
import {coilCaseDesign} from './membrane-case-design.mjs';

export const PUMP_RULE_REVISION='membrane-pump-duties-20261119-v1';
const number=x=>typeof x==='string'&&x.trim()!==''&&Number.isFinite(Number(x))?Number(x):null;
const coils=['卷式纳滤','卷式反渗透'];
// These are guideline consumption estimates, never hydraulic efficiency or a
// replacement for a manufacturer's rated motor power. Explicit input wins.
export function pumpLoadEstimate(index,raw){
 const value=number(raw);
 if(typeof raw==='string'&&raw.trim()!=='')return {value:value!==null&&value>=0&&value<=1?value:null,source:'本项目明确填写',estimated:false};
 return {value:[1,2,3,4].includes(index)?.8:1,source:'研发准则正文32页：增压/循环泵0.8，其他泵满频估算',estimated:true};
}

// Complete the existing per-module rule results. This does not select vendors,
// mutate project input, infer missing quantities, or populate design-check placeholders.
export function completePumpSelection(type,v,r,checks,add){
 const supported=[...coils,'陶瓷超滤','管式膜','中空超滤','DTRO'];
 const val=k=>number(r['sel_'+k]),raw=k=>number(r[k]),find=id=>checks.find(c=>c.id===id),need=id=>find(id)?.value??null;
 const yes=k=>r['sel_'+k]==='是',basis=!!r.sel_basis?.trim();
 const emit=(id,label,value,selected,page,reason,unit='m³/h')=>add(id,label,value===null?'pending':selected===null?'recommendation':selected+1e-8<value?'conflict':'pass',reason,page,{value,selected,unit,blocking:value!==null&&selected!==null&&selected+1e-8<value});
 const duties=[];
 const duty=(role,label,{flow=null,head=null,selectedFlow=null,selectedHead=null,pumpIndex=null,flowKey=null,headKey=null,count=null,page='36–37',reason=''}={})=>{
  duties.push({role,label,requiredFlow:flow,requiredHead:head,selectedFlow,selectedHead,pumpIndex,flowKey,headKey,requiredCount:count,source:'研发准则正文'+page+'页',reason,flowUnit:role==='dose'?'L/h':'m³/h',engineeringApproved:false});
 };
 if(!supported.includes(type))return {revision:PUMP_RULE_REVISION,applicable:false,duties,engineeringApproved:false};
 if(type==='中空超滤'){
  if(r.sel_ufSide!=='外压式')return {revision:PUMP_RULE_REVISION,applicable:false,duties,reason:'内压式或未明确过滤方式，需具体厂家手册',engineeringApproved:false};
  duty('feed','进水泵',{flow:need('uf-feed'),head:need('uf-feed-head'),selectedFlow:val('feedFlow'),selectedHead:val('feedHead'),flowKey:'sel_feedFlow',headKey:'sel_feedHead',page:'28–29'});
  duty('backwash','反洗泵',{flow:need('uf-backwash'),head:need('uf-backwash-head'),selectedFlow:val('bwFlow'),selectedHead:val('bwHead'),count:need('uf-backwash-count'),flowKey:'sel_bwFlow',headKey:'sel_bwHead',page:'29–30',reason:'流量为单台需求；泵台数独立，不因两台配置而将单泵流量减半'});
  duty('cip','清洗泵',{flow:need('uf-cip'),head:need('uf-cip-head'),selectedFlow:val('cipFlow'),selectedHead:val('cipHead'),flowKey:'sel_cipFlow',headKey:'sel_cipHead',page:'30'});
  duty('dose','加药泵',{flow:need('uf-dose'),head:need('uf-dose-head'),selectedFlow:val('doseFlow'),selectedHead:val('doseHead'),flowKey:'sel_doseFlow',headKey:'sel_doseHead',page:'30–31',reason:'仅明确浓度、剂量及适用口径后计算；不从药剂表自动确认本项目参数'});
 }else if(type==='DTRO'){
  duty('cip','DT组件清洗泵',{selectedFlow:val('cipFlow'),selectedHead:val('cipHead'),flowKey:'sel_cipFlow',headKey:'sel_cipHead',page:'7',reason:'1m³/h及接近10bar仅为组件清洗说明，缺完整组件曲线、串并联及路径损失，不能作为整机选型值'});
 }else if(coils.includes(type)){
  const design=coilCaseDesign(v,r),prod=design.production.productionRequired;
  duty('feed','输料泵生产工况',{flow:prod,selectedFlow:raw('pump0Flow'),selectedHead:raw('pump0Head'),pumpIndex:0,flowKey:'pump0Flow',headKey:'pump0Head',page:'5–6'});
  duty('boost','增压泵',{flow:raw('pump0Flow'),selectedFlow:raw('pump1Flow'),selectedHead:raw('pump1Head'),pumpIndex:1,flowKey:'pump1Flow',headKey:'pump1Head',page:'6'});
  duty('loop','循环泵生产工况',{flow:raw('shellsA')!==null&&raw('loopFlowA')!==null?raw('shellsA')*raw('loopFlowA'):null,head:design.loopHead,selectedFlow:raw('pump3Flow'),selectedHead:raw('pump3Head'),pumpIndex:3,flowKey:'pump3Flow',headKey:'pump3Head',page:'6–7',reason:'生产扬程余量按已答疑+5m；清洗扬程单独核对'});
  duty('cip','清洗供液工况',{flow:design.cleaning.actualFlow>0?design.cleaning.actualFlow:design.cleaning.applicableFlow,head:r.sel_remoteCIP==='否'&&r.sel_operationProfile&&r.sel_operationProfile!=='批次停机清洗无内循环'?30:null,selectedFlow:raw('cipFlow'),selectedHead:raw('cipFeedHead'),pumpIndex:v.C24==='需要'?5:null,flowKey:'cipFlow',headKey:'cipFeedHead',page:'7–8'});
  if(r.sel_operationProfile&&r.sel_operationProfile!=='批次停机清洗无内循环')emit('pump-loop-cip-duty','循环泵清洗工况最低扬程',30,raw('cipLoopHead'),'7','清洗工况需至少30m，生产5×装芯数+5不能代替清洗工况扬程。','m');
 }else{
  const ceramic=type==='陶瓷超滤',remote=r.sel_remoteFeed,feedHead=remote==='否'?(ceramic?35:25):null;
  emit('pump-feed-head',ceramic?'陶瓷输料泵同位扬程':'管式输料泵常规最低扬程',feedHead,val('feedHead'),ceramic?'13':'22–23',ceramic?'同位参考35m；跨层或远距离的新增损失须另有依据。':'常规25–30m；需保证公共管路1.5–2bar，跨层或远距离不直接套常规值。','m');
  const production=v.C8==='连续式'?need('continuous-feed'):need(ceramic?'ceramic-feed':'tubular-feed');
  duty('feed','输料泵生产工况',{flow:production,head:feedHead,selectedFlow:val('feedFlow'),selectedHead:val('feedHead'),flowKey:'sel_feedFlow',headKey:'sel_feedHead',page:ceramic?'13':'22–23'});
  let loopFlow=ceramic?need('ceramic-loop'):null,loopHead=ceramic?need('ceramic-head'):null;
  if(!ceramic){
   const series=val('selectedSeries')??val('series'),elements=val('elementsPerGroup'),experimental=val('experimentalLoop'),geometric=need('tubular-flow');
   const seriesConflict=val('selectedSeries')!==null&&val('series')!==null&&val('selectedSeries')!==val('series');
   if(seriesConflict)add('pump-tubular-series-input','管式串联数量口径冲突','conflict','串联数量两处不同，停止循环流量和扬程关联，需统一本工况。','21–23',{blocking:true});
   const single=experimental!==null&&r.sel_experimentalBasis?.trim()?experimental:geometric;
   const parallel=!seriesConflict&&Number.isSafeInteger(series)&&series>0&&Number.isSafeInteger(elements)&&elements>0&&elements%series===0?elements/series:null;
   loopFlow=single!==null&&parallel!==null?single*parallel:null;
   emit('pump-tubular-loop-flow','管式循环泵按实际串并联流量',loopFlow,val('selectedLoop'),'19、22–23','有依据的单组件实验流量优先；其余按所选型号通道几何流量×明确并联路数。单组膜数必须能被串联数整除，不把全项目数量当单组数量。');
   const unit=val('unitLoss'),other=val('otherLoss'),density=val('finalDensity')??raw('density');
   loopHead=!seriesConflict&&series>0&&unit>0&&other!==null&&density>0?(unit*series+other)*100000/(density*9.80665):null;
   emit('pump-tubular-loop-head','管式循环泵总压损换算扬程',loopHead,val('loopHead'),'21–23','采用明确的单支含弯头压损×串联数＋其他管损，按本介质密度换算；缺管损或密度不按水补值。','m');
   const common=val('commonPressure');if(common!==null)add('pump-tubular-common-pressure','管式公共管路压力',common<1.5?'conflict':common>2?'recommendation':'pass','常规应保证公共管路1.5–2bar；更高工况需结合组件最高进压复核。','22–23',{value:common,unit:'bar',blocking:common<1.5});
  }
  duty('loop','循环泵生产工况',{flow:loopFlow,head:loopHead,selectedFlow:val('selectedLoop'),selectedHead:val('loopHead'),flowKey:'sel_selectedLoop',headKey:'sel_loopHead',page:ceramic?'12–14':'19、21–23'});
  const turnover=need('turnover'),cipBase=ceramic?need('ceramic-cip'):turnover,qp=val('cipPermeate');
  const cipFlow=cipBase!==null&&turnover!==null&&qp!==null?Math.max(cipBase,turnover,2*qp):null;
  emit('pump-cip-combined','清洗供液综合需求',cipFlow,val('cipFlow'),ceramic?'14–15':'23','同时核清洗路径/置换量及清洗透析量；由Q供/(Q供−Q透析)≤2推得Q供≥2Q透析。实际持液量缺失仍保留置换项待确认。');
  duty('cip','清洗供液工况',{flow:cipFlow,head:ceramic?need('ceramic-cip-head'):null,selectedFlow:val('cipFlow'),selectedHead:val('cipHead'),flowKey:'sel_cipFlow',headKey:'sel_cipHead',page:ceramic?'14–15':'23',reason:ceramic?'清洗供液20m与清洗循环至少25m分别核对':'准则未给管式膜统一清洗扬程，需实际路径及透析监测压力'});
  if(ceramic)duty('drain','打渣泵',{flow:need('ceramic-drain'),selectedFlow:val('drainFlow'),selectedHead:val('drainHead'),flowKey:'sel_drainFlow',headKey:'sel_drainHead',page:'15',reason:'按2–5min排空实际死体积；30/60/100m³/h及7.5/11/22kW仅为参考组合，不自动选用'});
 }
 if(!['中空超滤','DTRO'].includes(type)){
  const feed=duties.find(d=>d.role==='feed'),cip=duties.find(d=>d.role==='cip'),shared=r.sel_feedCipShared||(v.C24==='不需要'&&sharedFeedCleaningEvidence(v.processRequirement).confirmed?'是':v.C24==='需要'?'否':'待确认');
  if(shared==='是'){
   const q=feed.requiredFlow!==null&&cip.requiredFlow!==null?Math.max(feed.requiredFlow,cip.requiredFlow):null;
   emit('pump-shared-flow','输料兼清洗两工况供液能力',q,feed.selectedFlow, type==='陶瓷超滤'?'13–14':type==='管式膜'?'22–23':'5–8','只在明确共用时取两工况所需流量较大值；扬程、介质、转速与厂家曲线仍按两个工作点分别核对。');
   add('pump-shared-curve','共用泵两个工作点','pending','已保留生产与清洗两组Q/H；必须逐点对照同一型号的适用曲线，不能只取最大Q和最大H认作已通过。',type==='陶瓷超滤'?'13–14':type==='管式膜'?'22–23':'5–8',{duties:[feed,cip]});
  }
  if(type==='陶瓷超滤'||v.C8==='连续式')duty('makeup','补水泵',{flow:type==='陶瓷超滤'?need('ceramic-makeup'):val('makeup'),head:type==='陶瓷超滤'&&v.C8==='连续式'?40:null,selectedFlow:val('makeupPump'),selectedHead:val('makeupHead'),flowKey:'sel_makeupPump',headKey:'sel_makeupHead',page:type==='陶瓷超滤'?'15':'8、23',reason:'补水注入点压力须单独核对，不由流量反推扬程'});
 }
 for(const d of duties){
  const isMain=d.role!=='dose',model=r['sel_'+d.role+'PumpModel']|| (d.pumpIndex!==null?r['pump'+d.pumpIndex+'Model']:'')||'',power=number(r['sel_'+d.role+'PumpPower'])??(d.pumpIndex!==null?raw('pump'+d.pumpIndex+'Power'):null);
  Object.assign(d,{selectedModel:model||null,ratedPower:power,powerSource:power!==null?'本项目填写；按同一工况流量、扬程和功率依据核对':null,material:v.F19==='其他'?null:v.F19||null,selectionStatus:'未完成厂家定型'});
  if(power!==null&&power<=0)add('pump-'+d.role+'-power','泵额定功率','conflict','已选泵额定功率必须大于0；未知应留空。','36',{blocking:true});
  d.pending=['同一工况流量、扬程与配套功率表或试验记录','实际介质、温度、接液材质及机封适用性',...(d.requiredFlow===null?['本工况流量依据']:[]),...(d.requiredHead===null?['本工况扬程依据']:[])];
  if(isMain&&type==='中空超滤')d.preferredPumpType='单级离心泵';
 }
 return {revision:PUMP_RULE_REVISION,applicable:true,type,duties,sharedFeedCIP:yes('feedCipShared')||v.C24==='不需要'&&sharedFeedCleaningEvidence(v.processRequirement).confirmed,basisRecorded:basis,engineeringApproved:false};
}
