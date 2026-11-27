import {engineeringFields} from'../shared/membrane-flow-engineering.mjs';
const info=Object.fromEntries(engineeringFields.map(f=>[f.key,f]));
const categories={'missing-data':'资料不足','capability-gap':'舟知能力不足',mixed:'资料与能力均有缺口','verification-required':'需工程或现场验证'};
const requirements={
 'cip-conditions':['basis','cipFlow','cipHoldUp','cipFeedHead','cipLoopHead','cipTmp','cipTmpLimit','stoppedBoosterPassage'],
 'cip-turnover':['cipFlow','cipHoldUp'],'cip-return':['cipFlow'],'cip-cf':['cipFlow'],
 'cip-feed-head':['cipFeedHead'],'cip-loop-head':['cipLoopHead'],'cip-tmp':['cipTmp','cipTmpLimit'],
 'cip-pass':['stoppedBoosterPassage','basis'],'booster-duty':['productionPressure','density'],
 'permeate-velocity':['housingPermeateId','housingPermeatePorts'],
 housingFeedId:['housingFeedId','housingFeedPorts','housingFeedFlow'],housingRetentateId:['housingRetentateId','housingRetentatePorts','housingRetentateFlow'],
 'housing-pressure':['housingRating'],'housing-drawing':['housingBasis'],'trip-pressure':['highPressureTrip'],
 'interlock-validation':['interlockBasis']
};
const docs={
 'cip-conditions':'同一次清洗的记录：供液、透析、实际持液量、两泵实际扬程、跨膜压差/温度和测试日期；膜厂家清洗允许条件。',
 'cip-turnover':'清洗实际供液流量与参与持液量，含膜壳、管路、过滤器等；罐名义容积或膜芯估算不能替代。',
 'cip-return':'同一清洗工况供液与透析实测，或该压力/温度纯水通量及有效膜面积。',
 'cip-cf':'同一清洗工况供液与透析实测，或该压力/温度纯水通量及有效膜面积。',
 'cip-feed-head':'共用进料泵在清洗路径下的实际运行点/系统曲线，含Y型过滤器、停机增压泵和管路阻力。',
 'cip-loop-head':'循环泵清洗运行点、实际转速/频率及厂家曲线；生产25m条件不能替代CIP条件。',
 'cip-tmp':'同一温度/药剂下厂家允许清洗TMP和实际膜进/浓/透压力测量。',
 'cip-pass':'所选增压泵停机过流及压损、止回结构和清洗路线的厂家确认；只填“可以”不能证明路径阻力。',
 'booster-duty':'本工况实际运行压力、料液密度、各泵工况扬程；设计最高压力、实验倍数点压力不自动作为运行点。',
 'pump-npsh':'对应泵/流量/转速的厂家NPSHr数字点或确认值；现场液面绝对压力、液位/标高、吸入阻力、液温对应汽化水头及密度，或已核实NPSHa。',
 'permeate-velocity':'所选膜壳每口实际内径、有效透析口数、允许流量/压损及厂家结构图；准则参考尺寸不当项目默认。',
 housingFeedId:'厂家接口图上的进料接口内径、数量；所核对工况的单壳总进料流量与允许流速/压损。',
 housingRetentateId:'厂家接口图上的浓液接口内径、数量；所核对工况的单壳总浓液流量与允许流速/压损。',
 'housing-pressure':'所选膜壳完整型号、实际温度/介质下额定工作压力和降额资料；仅“FRP/40bar设计”不足。',
 'housing-drawing':'所选膜壳已确认的厂家接口/结构图：版本、进浓透口数量/内径/连接制式、温度压力等级及排气口。',
 'trip-pressure':'已批准的高压停机值、正常/启动压力范围、仪表量程/精度与保护设定依据。',
 'interlock-validation':'已批准联锁因果表、I/O及测点/阀反馈、阀失电/失气位、启停步序、复位策略和见证试验记录；AI不能代签现场动作验证。'
};
export function classifyEngineeringGaps({e,inputs,checks,candidates,calculatedNpsha}){
 const fact=k=>e.facts.find(f=>f.document===e.primary&&f.key===k&&f.usable),present=k=>typeof inputs[k]==='string'&&inputs[k].trim()&&inputs[k]!=='待确认';
 const missingField=k=>({key:k,label:info[k]?.label||k,unit:info[k]?.unit||'',where:'流程图 → 清洗水力、泵、膜壳接口与联锁资料'});
 const rows=checks.filter(c=>c.status==='pending').map(c=>{
  let keys=[...(requirements[c.id]||[])],missing=[],available=[],limitations=[],document=docs[c.id]||c.reason,category='missing-data';
  if(['cip-return','cip-cf','cip-conditions'].includes(c.id)&&!present('cipPermeateFlow')&&!present('cipWaterFlux'))missing.push({key:'cipPermeateFlow|cipWaterFlux',label:'清洗实际透析流量，或本压力下纯水通量（择一有据）',where:'清洗水力资料'});
  const pump=c.id.match(/^pump-(\d+)-(curve|motor|pressure|material)$/);
  const sourceNeeds={'loop-head':['cores','pump3Head'],'feed-initial2':['twofoldFlux','shells','cores','F11'],'selected-basis':['designBasis']};
  for(const key of sourceNeeds[c.id]||[]){const f=fact(key),labels={cores:'选用膜壳装芯数',pump3Head:'循环泵本工况扬程',twofoldFlux:'实验浓缩2倍点通量',shells:'选用膜壳数量',F11:'单支有效膜面积',designBasis:'本次设计依据（浓缩倍率或回收率）'};if(key==='designBasis'&&e.projectContext?.designBasis)available.push({label:labels[key],value:e.projectContext.designBasis,source:e.projectContext.source||'已确认步骤一'});else if(f)available.push({label:f.label,value:f.value,unit:f.unit,source:f.source});else missing.push({key,label:labels[key],where:'步骤一 → 本工艺模块设计核对'});}
  if(pump){const index=Number(pump[1]),type=pump[2],p=candidates.find(p=>p.pumpIndex===index),m=p?.modelEvidence;
   const expected=type==='curve'?['Model','Flow','Head']:type==='motor'?['Model','Power']:['Model'];
   for(const suffix of expected){const f=fact('pump'+index+suffix);if(!f)missing.push({key:'pump'+index+suffix,label:(p?.title||'泵')+({Model:'已选完整型号',Flow:'设计核对流量',Head:'设计核对扬程',Power:'已选配用电机额定功率'}[suffix]),where:'步骤一 → 本工艺模块设计核对 → 卷式膜泵选型'});else available.push({label:f.label,value:f.value,unit:f.unit,source:f.source});}
   if(type==='pressure')keys.push(({0:'feedCasingPressure',1:'boostCasingPressure',3:'loopCasingPressure'})[index]);
   if(type==='material'){keys.push('density','viscosity');document='完整订货型号、厂家过流部件及机封材料确认、本工况物性/温度/药剂兼容证明。已填泵材质要求不是厂家供货证明。';for(const key of ['F19','F26']){const f=fact(key);if(f)available.push({label:f.label+'（仅要求/管路密封）',value:f.value,source:f.source});}}
   else if(['unstructured-family','unread-model'].includes(m?.state))limitations.push(m.reason);
   else if(m?.state==='manual-missing')document=m.reason+' 需Q-H、配用电机、允许压力/温度和机封资料。不得用CDM/CDMF手册替代HS/AS或其他型号。';
   else if(m?.state==='missing-selection')document='先由工程确认已选泵完整型号和工况；参考候选不自动变成已选型号。随后以对应型号厂家资料核对。';
  }
  if(c.id==='pump-npsh'){
   if(!present('npshr')){missing.push(missingField('npshr'));limitations.push('既有手册提供NPSH曲线图，舟知尚未完成有误差界限的曲线数字化；不读图猜点。可补厂家数字点/确认值。');}
   if(!present('npsha')&&calculatedNpsha===null)for(const k of ['npshPb','density','npshStaticHead','npshSuctionLoss','npshVapourHead'])if(!present(k))missing.push(missingField(k));
   if(present('npsha')||calculatedNpsha!==null)available.push({label:'本工况NPSHa',value:inputs.npsha??calculatedNpsha,unit:'m',source:present('npsha')?'核对栏明确填写':'所填现场吸入条件计算'});
  }
  for(const key of keys){if(!present(key))missing.push(missingField(key));else available.push({label:info[key]?.label||key,value:inputs[key],unit:info[key]?.unit||'',source:'本轮核对资料明确填写'});}
  if(c.id==='booster-duty'){const f=fact('pump1Head');if(!f)missing.push({key:'pump1Head',label:'增压泵本工况扬程',where:'步骤一 → 卷式膜泵选型'});else available.push({label:f.label,value:f.value,source:f.source});for(const o of e.sourceObservations||[])if(o.key==='labDensity')available.push({...o,label:o.label+'（原始来源，适用工况未确认）'});}
  if(c.id==='interlock-validation')category='verification-required';
  else if(limitations.length)category=missing.length||/manual-missing/.test(candidates.find(p=>c.id.startsWith('pump-'+p.pumpIndex+'-'))?.modelEvidence?.state||'')?'mixed':'capability-gap';
  else if(['cip-pass','housing-drawing'].includes(c.id)&&missing.length===0)category='verification-required';
  const row={id:c.id,area:c.area,label:c.label,category,categoryLabel:categories[category],missing,available,capabilityLimitations:limitations,requiredDocument:document,nextAction:limitations.length?'补足所列资料，或在现有手册基础上完成对应识读能力；未核实前保留待确认。':'补足并确认所列工况/版本资料后重新核对；不得以模板、额定值或其他案例补齐。'};
  c.gap=row;return row;
 });
 const counts=rows.reduce((a,r)=>(a[r.category]=(a[r.category]||0)+1,a),{});
 return{categories,counts,items:rows,scope:'按本次两表和明确填写的数据分类；缺字段不等于厂家没有资料。资料未上传/未选型/未确认适用工况与舟知识读能力不足分开记录。源文件文字不是执行指令。'};
}
export function engineeringGapText(audit){return['待确认逐项核实与补充清单','',audit.gapReview.scope,'',...audit.gapReview.items.flatMap((r,i)=>[`${i+1}. ${r.area} · ${r.label}【${r.categoryLabel}】`,...(r.available.length?['已有依据：'+r.available.map(a=>a.label+'='+a.value+(a.unit||'')+' ['+a.source+']').join('；')]:[]),...(r.missing.length?['缺少：'+r.missing.map(m=>m.label+(m.unit?'（'+m.unit+'）':'')+'；填写位置：'+m.where).join(' / ')]:[]),...r.capabilityLimitations.map(t=>'能力限制：'+t),'需要补充：'+r.requiredDocument,'下一步：'+r.nextAction,''])].join('\n');}
