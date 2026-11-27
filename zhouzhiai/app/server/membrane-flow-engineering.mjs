import {pumpManual as manual,identifyPump,pumpCandidates,interpolatePump} from './membrane-pump-evidence.mjs';
import {knownPipeDesign} from '../shared/membrane-known-rules.mjs';
import {classifyEngineeringGaps} from './membrane-flow-gaps.mjs';
import {normalizeEngineeringInputs} from '../shared/membrane-flow-engineering.mjs';
import {coilModelSelection} from '../shared/membrane-coil-selection.mjs';

const f=(e,k)=>e.facts.find(f=>f.document===e.primary&&f.key===k&&f.usable);
const numeric=v=>v!==undefined&&v!==null&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
const calc=(n,fn)=>n.every(v=>v!==null)?fn(...n):null;
export function auditEngineering(e,raw={}){
 const inputs=normalizeEngineeringInputs(raw),n=k=>numeric(inputs[k]),p=k=>numeric(f(e,k)?.value),checks=[],candidates=[];
 const row=(id,area,label,value,status,reason,sources=[])=>checks.push({id,area,label,value:value??null,status,reason,sources});
 const assess=(id,area,label,value,ok,reason,sources=[])=>row(id,area,label,value,value===null?'pending':ok?'pass':'fail',reason,sources);
 for(const k of ['cipFlow','cipHoldUp','density','npshPb','housingPermeateId','housingPermeatePorts','housingFeedId','housingRetentateId','housingFeedPorts','housingRetentatePorts','housingRating'])if(n(k)===0)row('invalid-'+k,'输入核对',k,0,'fail','此物理量必须大于0；缺资料应留空，不能以0代替。');
 for(const key of ['housingPermeatePorts','housingFeedPorts','housingRetentatePorts'])if(n(key)!==null&&!Number.isInteger(n(key)))row('invalid-port-count-'+key,'输入核对',key,n(key),'fail','实际接口数量必须为正整数。');
 const shells=p('shells'),cores=p('cores'),area=p('F11'),elements=calc([shells,cores],(a,b)=>a*b),totalArea=calc([elements,area],(a,b)=>a*b),designP=p('F14');
 const model=f(e,'F10')?.value||'',qs=n('cipFlow'),hold=n('cipHoldUp'),flux=n('cipWaterFlux'),providedQp=n('cipPermeateFlow'),qp=providedQp??calc([flux,totalArea],(a,b)=>a*b/1000),turnover=calc([qs,hold],(q,v)=>v>0?q/v:null),cf=calc([qs,qp],(q,r)=>q>r?q/(q-r):null);
 const cipComplete=!!inputs.basis&&[qs,hold,qp,n('cipFeedHead'),n('cipLoopHead'),n('cipTmp'),n('cipTmpLimit')].every(v=>v!==null)&&inputs.stoppedBoosterPassage==='已确认可以';
 row('cip-conditions','清洗水力','清洗工况资料',null,cipComplete?'reference':'pending',inputs.basis?'已记录填写依据；尚需核实它确为该清洗运行点，不能由额定生产流量代替。':'缺实际清洗供液、持液量与纯水通量；不将共用泵生产额定值当清洗运行值。',['研发准则正文7–10页']);
 row('cip-estimate','清洗水力','准则估算持液量（非实测）',calc([elements],v=>v*.05),'reference','仅膜芯数×50L参考，管道和设备实际持液量另核实，不据此自动判定置换合格。',['研发准则正文7–10页']);
 assess('cip-turnover','清洗水力','每小时清洗液置换次数',turnover,turnover>=20,'要求至少20次/h（3分钟一次），必须采用实际清洗供液与实际参与持液量。',['研发准则正文8页']);
 assess('cip-return','清洗水力','清洗浓液回流量',calc([qs,qp],(a,b)=>a-b),qs!==null&&qp!==null&&qs>qp,'实际供液必须大于透析量，才有正的浓液回流；不允许以零流量冒充缺失值。',['研发准则正文8页']);
 assess('cip-cf','清洗水力','清洗浓缩倍数',cf,cf!==null&&cf<=2,'按Q供/(Q供−Q透析)核对≤2；透析量须来自该清洗压力的纯水通量/实测，不用生产通量。',['研发准则正文8页']);
 if(qs!==null&&qp!==null&&qs<=qp)row('cip-impossible','清洗水力','清洗流量关系',null,'fail','清洗透析量不小于供液量，物料平衡不能闭合。');
 if(providedQp!==null&&flux!==null&&totalArea!==null)assess('cip-flow-consistency','清洗水力','实测透析量与纯水通量折算差值',Math.abs(providedQp-flux*totalArea/1000),Math.abs(providedQp-flux*totalArea/1000)<=.1,'两项独立填写的数据应一致，允许显示精度差0.1m³/h。');
 assess('cip-feed-head','清洗水力','清洗供液泵工况扬程',n('cipFeedHead'),n('cipFeedHead')>=30,'准则带内循环卷式膜清洗供液泵参考至少30m；实际路径损失、跨膜压差仍须核对。',['研发准则正文7–8页']);
 assess('cip-loop-head','清洗水力','清洗循环泵工况扬程',n('cipLoopHead'),n('cipLoopHead')>=30,'清洗透析监测工况要求循环泵至少30m；生产选型的5m×壳芯数+5m规则独立保留。',['研发准则正文7–8页','用户答疑：循环泵选型余量+5m']);
 assess('cip-tmp','清洗水力','清洗跨膜压差对厂家上限的余量',calc([n('cipTmpLimit'),n('cipTmp')],(a,b)=>a-b),n('cipTmpLimit')!==null&&n('cipTmpLimit')>0&&n('cipTmp')!==null&&n('cipTmp')>=0&&n('cipTmp')<=n('cipTmpLimit'),'缺厂家允许值或实际跨膜压差时待确认，不把泵扬程简单相加当实际TMP。');
 row('cip-pass','清洗水力','CIP途经停机增压泵',null,inputs.stoppedBoosterPassage==='已确认不可以'?'fail':'pending',inputs.stoppedBoosterPassage==='已确认可以'?'已填可过流，但还需厂家停机过流能力及该路径阻力依据。':'缺停机过流、止回结构及路径阻力证据，不能声称CIP水力已通过。',['工艺图清洗路径','泵厂家停机过流资料']);
 const selectedCoil=coilModelSelection(model),recommended=selectedCoil.recommended;
 assess('loop-flow','泵选型','已填单壳循环量对所选流道推荐值',recommended===null?null:p('loopFlowA'),p('loopFlowA')!==null&&p('loopFlowA')>=recommended&&p('loopFlowA')<=selectedCoil.maximum,recommended===null?'膜型号/流道未唯一匹配准则表，循环量待确认，不套用其他型号。':`${selectedCoil.channel}，${selectedCoil.form}推荐${recommended}、上限${selectedCoil.maximum}m³/h；按实际物性及厂家条件另核。`,[selectedCoil.source.flow,'用户答疑二']);
 assess('loop-head','泵选型','循环泵生产选型最小扬程',calc([cores],a=>a*5+5),p('pump3Head')!==null&&cores!==null&&p('pump3Head')>=cores*5+5,'按单支膜壳装芯数×5+5m；缺实际选型扬程时仍待核实。',['用户答疑一','实操案例']);
 if(p('pump3Head')===null)checks.find(c=>c.id==='loop-head').status='pending';
 const minBooster=calc([n('productionPressure'),n('density'),p('pump0Head'),p('pump3Head')],(bar,rho,feed,loop)=>rho>0?Math.max(0,bar*100000/(rho*9.80665)-feed-loop):null);
 const average4=calc([p('F7'),totalArea],(a,b)=>a*b/1000*4),initial2=calc([p('twofoldFlux'),totalArea],(a,b)=>a*b/1000*2);
 assess('feed-average4','泵选型','按表明示平均通量4倍的供液需求',average4,p('pump0Flow')!==null&&average4!==null&&p('pump0Flow')>=average4,'按所选膜面积×工程平均通量×4核对；不把尚未乘系数的原表缓存当完整需求。',['实操案例','规模表平均通量4倍行']);if(p('pump0Flow')===null&&average4!==null)checks.at(-1).status='pending';
 assess('feed-initial2','泵选型','浓缩2倍点通量×2的供液需求',initial2,p('pump0Flow')!==null&&initial2!==null&&p('pump0Flow')>=initial2,'该点通量必须来自实验，不用工程设计通量替代。',['研发准则正文5页','实操案例']);if(p('pump0Flow')===null&&initial2!==null)checks.at(-1).status='pending';
 assess('booster-duty','泵选型','由实际工作压力核算增压泵扬程',minBooster,p('pump1Head')!==null&&minBooster!==null&&p('pump1Head')>=minBooster,'运行压力和密度缺失时待确认；40bar等设计最高压力不自动作为运行压力。',['研发准则正文6页']);if(p('pump1Head')===null&&minBooster!==null)checks.find(c=>c.id==='booster-duty').status='pending';
 for(const [i,title,pressureKey]of [[0,'进料泵','feedCasingPressure'],[1,'增压泵','boostCasingPressure'],[3,'循环泵','loopCasingPressure']]){
  const q=p('pump'+i+'Flow'),head=p('pump'+i+'Head'),chosen=f(e,'pump'+i+'Model')?.value||'',power=p('pump'+i+'Power'),identity=identifyPump(chosen),entry=identity.entry;
  const options=pumpCandidates(q,head);candidates.push({pumpIndex:i,title,selectedModel:chosen||null,modelEvidence:{...identity,entry:undefined},options});
  const h=entry&&q!==null?interpolatePump(entry.points,q):null;
  assess('pump-'+i+'-curve','泵选型',title+'所填型号Q-H对照',h,head!==null&&h!==null&&h>=head,identity.reason+(entry?' 曲线工况为20℃不含空气清水、'+identity.rpm+'rpm；不外推，不等于实料变频点选型通过。':''),[manual.source+' '+(identity.sourcePage||manual.handbookFamilies[identity.family]||manual.page)]);
  if(head===null&&h!==null)checks.at(-1).status='pending';
  const expected=entry?.motorRatedKw??null;row('pump-'+i+'-motor','泵选型',title+'厂家配用电机额定功率',expected,power===null||expected===null?'pending':power===expected?'pass':'fail','手册配用电机额定功率不是实际输入电耗或轴功率；型号不匹配的额定功率不用于代替。'+(entry?'':identity.reason),[manual.source+' '+(identity.sourcePage||manual.page)]);
  const rating=identity.rating??null,needed=n(pressureKey);row('pump-'+i+'-pressure','泵选型',title+'壳体耐压',rating,needed===null||rating===null?'pending':needed<=rating?'pass':'fail',identity.state==='recognized'?identity.reason+' 区段耐压不自动等同全系统最高压力；特殊订货必须另有证明。':identity.reason+' 缺对应型号壳体额定压力，不套用其他系列。',[manual.source+' PDF5 / 正文4–5页']);
  if(i!==0&&needed!==null&&n('productionPressure')!==null&&needed<n('productionPressure'))row('pump-'+i+'-pressure-basis','泵选型',title+'所填耐压依据',needed,'fail','所填区段所需耐压低于实际生产运行压力，不能用它放行型号。');
  row('pump-'+i+'-material','泵选型',title+'材质、物性和密封',null,'pending','已选材质要求与厂家供货材质证明不同；CDM与CDMF过流部件材料不完全相同。需完整订货型号、机封及本工况物性兼容确认，不由管路密封材质代替泵机封。',[manual.source+' PDF5–7']);
 }
 const calculatedNpsha=calc([n('npshPb'),n('density'),n('npshStaticHead'),n('npshSuctionLoss'),n('npshVapourHead')],(pb,rho,staticHead,loss,vapour)=>rho>0?pb*100000/(rho*9.80665)+staticHead-loss-vapour:null),npsha=n('npsha')??calculatedNpsha;
 if(n('npsha')!==null&&calculatedNpsha!==null)assess('npsh-consistency','泵选型','直接填写与吸入条件计算NPSHa差值',Math.abs(n('npsha')-calculatedNpsha),Math.abs(n('npsha')-calculatedNpsha)<=.1,'两种同工况依据须一致，允许0.1m显示差；不以默认大气压或水密度补缺。');
 assess('pump-npsh','泵选型','所填工况NPSHa−NPSHr安全余量',calc([npsha,n('npshr')],(a,b)=>a-b),npsha!==null&&n('npshr')!==null&&npsha-n('npshr')>=.5,'NPSHa可由明确的绝对液面压力、密度、静压头、吸入损失和汽化水头计算；安全余量至少0.5m。NPSHr现有手册为曲线图，未可靠数字化，需厂家数字点或确认值，不读图猜数。',[manual.source+' PDF5']);
 const basis=e.projectContext?.designBasis||f(e,'designBasis')?.value,prodPermeate=basis==='回收率'?calc([p('C10'),p('C12'),p('C11')],(feed,r,t)=>t>0?feed*r/100/t:null):basis==='浓缩倍率'?calc([p('C10'),p('concentrationFactor'),p('C15'),p('C11')],(feed,factor,water,t)=>factor>=1&&t>0?(feed-feed/factor+water)/t:null):null;
 row('selected-basis','膜壳接口','本次膜配置设计依据',basis||null,basis?'pass':'pending',basis?'沿用当前已确认的步骤一选择，浓缩倍率/回收率不互算。':'上传两表缺明确的设计依据选择，不择一推算流量。');
 const shellPermeate=calc([prodPermeate,shells],(a,b)=>b>0?a/b:null),id=n('housingPermeateId'),ports=n('housingPermeatePorts'),vp=calc([shellPermeate,id,ports],(q,d,c)=>d>0&&c>0?q/3600/(Math.PI*(d/1000)**2/4*c):null);
 row('port-reference','膜壳接口','单壳生产透析量',shellPermeate,'reference','准则24.4mm单口、1.6m³/h为参考上限；超过时需考虑双口，实际数量与结构研发确认。',['研发准则正文3、37页']);
 assess('permeate-velocity','膜壳接口','按所选设计依据核算的透析口流速',vp,vp!==null&&vp<=1.5,'按已填实际内径及数量计算，要求≤1.5m/s；不将24.4mm参考值默认当项目已选尺寸。',['研发准则正文3页']);
 for(const[k,label,flowKey,portKey]of [['housingFeedId','膜壳进料口流速','housingFeedFlow','housingFeedPorts'],['housingRetentateId','膜壳浓液口流速','housingRetentateFlow','housingRetentatePorts']])row(k,'膜壳接口',label,calc([n(flowKey),n(k),n(portKey)],(q,d,count)=>d>0&&count>0?q/3600/(Math.PI*(d/1000)**2/4*count):null),'pending','必须使用所核对工况单壳总流量、实际内径和接口数量；不默认单口，不把推荐循环量当实际口流量。允许流速/压损和接口图仍须厂家确认。');
 assess('housing-pressure','膜壳接口','膜壳额定耐压对设计最高压力的余量',calc([n('housingRating'),designP],(a,b)=>a-b),n('housingRating')!==null&&designP!==null&&n('housingRating')>=designP,'额定压力需厂家图纸证明，并核对温度和接口；未输入不填默认值。');
 row('housing-drawing','膜壳接口','膜壳接口图纸与端口形式',null,'pending',inputs.housingBasis?'已记录版本：'+inputs.housingBasis+'；仍需逐口核实进/浓/透析及排气连接形式、数量和压力等级。':'缺厂家口径、数量、接口形式、温度降额和压力等级图纸；CAD只标汇总支路，不冒充制造口图。');
 const interlocks=[
  {id:'IL-01',cause:'CIP罐低液位/供液中断',signals:['cipLevel'],effect:'禁止启动共用泵；运行中停供液相关泵，防止干转。',setting:n('cipLowLevelTrip'),unit:'%',source:'研发准则CIP回路；干转防护待厂家/联锁表确认'},
  {id:'IL-02',cause:'膜组入口高压',signals:['memInPI'],effect:'停止增压并禁止自动重启；相关泵停机次序与泄压通道需工程确认。',setting:n('highPressureTrip'),unit:'bar',source:'设备设计耐压；正式联锁阈值待确认'},
  {id:'IL-03',cause:'生产/CIP切换',signals:['memInPI','memOutPI','retFeed','retCip','perProduct','perCip','feedSelect','cipSelect'],effect:'泵停与压力允许后再切换；阀位反馈正确才允许对应模式启动。',setting:n('switchPressureLimit'),unit:'bar',source:'工艺模式隔离与原图切换回路'},
  {id:'IL-04',cause:'断电/急停/气源故障',signals:['perCheck','retCV','feedSelect','cipSelect'],effect:'泵失能且不自动重启；阀门失电位、止回防虹吸及安全泄压路径逐项确认，不默认全部关阀。',setting:null,unit:'',source:'研发准则正文32、37页'},
  {id:'IL-05',cause:'膜压差/吸入压力异常或循环流量不足',signals:['memInPI','memOutPI'],effect:'报警及泵停机逻辑待厂家膜压降、NPSH、最低循环量和测量方案共同确认。',setting:null,unit:'',source:'膜/泵厂家允许条件；不得用总设计压力代替报警值'}
 ].map(r=>({...r,status:'pending',verification:inputs.interlockBasis?'记录依据：'+inputs.interlockBasis+'；实际I/O、阀失电位、动作次序及见证试验仍待确认。':'仅因果关系核对提案，缺已批准联锁表、I/O、阀失电位和实测验证。'}));
 assess('trip-pressure','联锁','高压停机值与设计最高压力的余量',calc([designP,n('highPressureTrip')],(a,b)=>a-b),n('highPressureTrip')!==null&&n('highPressureTrip')>0&&designP!==null&&n('highPressureTrip')<designP,'阈值需低于设计最高压力，但满足数值关系仍不等于阈值已批准。');
 if(n('cipLowLevelTrip')!==null)assess('trip-level','联锁','CIP低液位停机值范围',n('cipLowLevelTrip'),n('cipLowLevelTrip')>0&&n('cipLowLevelTrip')<100,'数值须处于0–100%之间；实际罐形、泵吸入口和传感器校准仍待确认。');
 row('interlock-validation','联锁','I/O、失电位及动作验证',null,'pending','联锁矩阵只用于工艺设计核对，不输出PLC控制程序，不声称急停或安全完整性已验证。');
 const counts=checks.reduce((a,c)=>(a[c.status]=(a[c.status]||0)+1,a),{});
 const gapReview=classifyEngineeringGaps({e,inputs,checks,candidates,calculatedNpsha});
 const knownValues=Object.fromEntries(e.facts.filter(f=>f.document===e.primary&&f.usable).map(f=>[f.key,f.value]));const knownRules=e.projectEquipment?.knownRules?{...e.projectEquipment.knownRules,pipes:knownPipeDesign(knownValues,{...knownValues,designBasis:e.projectContext?.designBasis,...inputs})}:null;
 return {knownRules,revision:'engineering-checks-20261116-v3-known-rules',inputs,checks,candidates,interlocks,counts,gapReview,sourceObservations:e.sourceObservations||[],derived:{npsha:calculatedNpsha,source:'液面绝对压力/(密度×g)+静压头−吸入损失−汽化水头；输入不全保持空'},hasFailures:!!counts.fail,engineeringApproved:false,sourceManual:{title:manual.source,sha256:manual.sha256,page:manual.page},scope:'核对算术、资料边界、型号曲线和设计因果；资料不足保留null/待确认。'};
}
