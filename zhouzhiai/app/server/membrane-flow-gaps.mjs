import {engineeringFields} from'../shared/membrane-flow-engineering.mjs';
const info=Object.fromEntries(engineeringFields.map(f=>[f.key,f]));
const categories={'missing-data':'资料不足','capability-gap':'舟知能力不足',mixed:'资料与能力均有缺口','verification-required':'需工程或现场验证'};
const requirements={
 'cip-conditions':['basis','cipFlow','cipHoldUp','cipFeedHead','cipLoopHead','cipTmp','cipTmpLimit','stoppedBoosterPassage'],
 'cip-turnover':['cipFlow','cipHoldUp'],'cip-return':['cipFlow'],'cip-cf':['cipFlow'],
 'cip-feed-curve':['cipFlow','cipFeedHead'],'cip-feed-head':['cipFeedHead'],'cip-loop-head':['cipLoopHead'],'cip-tmp':['cipTmp','cipTmpLimit'],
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
 'cip-feed-curve':'现有手册Q-H表已提供；明确共用进料泵完整型号和同一清洗工况的流量/所需扬程后对照，不以生产运行点代替。药液、温度及转速须确认适用，超出曲线不外推。',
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
  const duty=c.id.match(/^pump-(\d+)-duty-power$/);
  if(duty&&c.duty){
   const prefix='pump'+duty[1],d=c.duty;
   for(const [suffix,label,ok,unit] of [['Flow','工况流量',d.flowM3h>0,'m³/h'],['Head','工况扬程',d.headM>0,'m'],['Power','配套额定功率',d.ratedKw>0,'kW'],['Source','同工况选型依据',d.hasBasis,'']]){
    const key=prefix+suffix,f=fact(key);
    if(ok&&f)available.push({label,value:f.value,unit,source:f.source});
    else missing.push({key,label,unit,where:'步骤一 → 本模块设计核对 → 卷式膜泵选型'});
   }
   if(d.standard)available.push({label:'南方手册同型号标配电机（仅对照）',value:d.standard.ratedKw,unit:'kW',source:d.standard.model+' '+d.standard.source+' '+d.standard.sourcePage});
   document=d.differs?'项目配套功率与同型号手册标配不同。核实额定值及厂家，特殊配置请提供选型单或试验依据。':'补齐所缺工况和配套功率依据，按项目选型单或试验记录核实。';
   if(!missing.length)category='verification-required';
  }
  const pump=c.id.match(/^pump-(\d+)-(curve|motor|pressure|material)$/);
  const sourceNeeds={'loop-head':['cores','pump3Head'],'feed-initial2':['twofoldFlux','shells','cores','F11'],'selected-basis':['designBasis']};
  for(const key of sourceNeeds[c.id]||[]){const f=fact(key),labels={cores:'选用膜壳装芯数',pump3Head:'循环泵本工况扬程',twofoldFlux:'实验浓缩2倍点通量',shells:'选用膜壳数量',F11:'单支有效膜面积',designBasis:'本次设计依据（浓缩倍率或回收率）'};if(key==='designBasis'&&e.projectContext?.designBasis)available.push({label:labels[key],value:e.projectContext.designBasis,source:e.projectContext.source||'已确认步骤一'});else if(f)available.push({label:f.label,value:f.value,unit:f.unit,source:f.source});else missing.push({key,label:labels[key],where:'步骤一 → 本工艺模块设计核对'});}
  if(pump){const index=Number(pump[1]),type=pump[2],p=candidates.find(p=>p.pumpIndex===index),m=p?.modelEvidence;
   const expected=type==='curve'?['Model','Flow','Head']:type==='motor'?['Model','Power']:['Model'];
   for(const suffix of expected){const f=fact('pump'+index+suffix);if(!f)missing.push({key:'pump'+index+suffix,label:(p?.title||'泵')+({Model:'已选完整型号',Flow:'设计核对流量',Head:'设计核对扬程',Power:'已选配用电机额定功率'}[suffix]),where:'步骤一 → 本工艺模块设计核对 → 卷式膜泵选型'});else available.push({label:f.label,value:f.value,unit:f.unit,source:f.source});}
   if(type==='pressure'){const declared=fact('pump'+index+'CasingPressure');const inputKey=({0:'feedCasingPressure',1:'boostCasingPressure',3:'loopCasingPressure'})[index];if(inputKey&&present(inputKey))keys.push(inputKey);else if(declared)available.push({label:'本区段所需壳体耐压',value:declared.value,unit:'bar',source:declared.source});else if(inputKey)keys.push(inputKey);else missing.push({key:'pump'+index+'CasingPressure',label:(p?.title||'泵')+'所需壳体耐压',unit:'bar',where:'步骤一 → 本模块设计核对 → 卷式膜泵选型'});if(m?.state==='recognized'&&['1','3','5','10','15','20'].includes(m.family)){const connection=fact('pump'+index+'Connection');if(connection)available.push({label:'已确认泵连接形式',value:connection.value,source:connection.source});else missing.push({key:'pump'+index+'Connection',label:(p?.title||'泵')+'已确认连接形式',where:'步骤一 → 本模块设计核对 → 卷式膜泵选型'});document='手册正文4–5页已有按系列和连接形式区分的耐压表；先在本模块泵型号下明确连接形式，再核对所需区段耐压。未列组合或其他形式保持待确认，特殊订货需另有厂家证明。';}}
   if(type==='material'){keys.push('density','viscosity');document='完整订货型号、厂家过流部件及机封材料确认、本工况物性/温度/药剂兼容证明。已填泵材质要求不是厂家供货证明。';for(const key of ['F19','F26']){const f=fact(key);if(f)available.push({label:f.label+'（仅要求/管路密封）',value:f.value,source:f.source});}}
   else if(['unstructured-family','unread-model'].includes(m?.state))limitations.push(m.reason);
   else if(m?.state==='manual-missing')document=m.reason+' 需Q-H、配用电机、允许压力/温度和机封资料。不得用CDM/CDMF手册替代HS/AS或其他型号。';
   else if(m?.state==='missing-selection')document='先由工程确认已选泵完整型号和工况；参考候选不自动变成已选型号。随后以对应型号厂家资料核对。';
  }
  if(c.id==='cip-feed-curve'){const model=fact('pump0Model');if(model)available.push({label:'共用进料泵已选型号',value:model.value,source:model.source});else missing.push({key:'pump0Model',label:'共用进料泵完整型号',where:'步骤一 → 本模块设计核对 → 卷式膜泵选型'});}
  if(c.id==='pump-npsh'){
   if(!present('npshr')){missing.push(missingField('npshr'));const refs=candidates.filter(p=>p.npshReference);for(const p of refs){const r=p.npshReference;available.push({label:p.title+'手册NPSH参考区间（非项目NPSHr）',value:r.readingRange.join('–'),unit:r.unit,source:r.source+'；'+r.conditions});}limitations.push(refs.length?'95系列已接入带坐标读取区间的手册参考；尚未将单一NPSHa/NPSHr绑定到具体泵入口与实际介质/转速条件，不自动代填或判安全裕量。':'既有手册曲线已提供，但本次型号或流量未匹配已接入的95系列参考；其他曲线尚未可靠结构化，不借用其他系列、不读图猜点。');}
   if(!present('npsha')&&calculatedNpsha===null)for(const k of ['npshPb','density','npshStaticHead','npshSuctionLoss','npshVapourHead'])if(!present(k))missing.push(missingField(k));
   for(const field of missing)field.where=field.key==='npshr'?'厂家曲线或选型单，注明泵型、转速和可能最大流量':'同一吸入口的现场工况记录，也可提供已核实的有效汽蚀余量';
   for(const k of ['npshPb','density','npshStaticHead','npshSuctionLoss','npshVapourHead'])if(present(k))available.push({label:info[k].label,value:inputs[k],unit:info[k].unit,source:'本次核对输入'});
   if(present('npsha'))available.push({label:'本工况NPSHa',value:inputs.npsha,unit:'m',source:'核对栏明确填写'});
   if(calculatedNpsha!==null)available.push({label:'本工况NPSHa',value:calculatedNpsha,unit:'m',source:'所填现场吸入条件计算'});
   if(present('npshr'))available.push({label:'所填NPSHr',value:inputs.npshr,unit:'m',source:'本次核对输入，须与具体泵、转速及可能最大流量对应'});
   if(c.suction?.maximumLift!=null)available.push({label:'按最小安全余量计算的最大吸程',value:c.suction.maximumLift,unit:'m',source:'南方泵业 CDM/CDMF 手册第5页，负值表示需正进口水头'});
  }
  for(const key of keys){if(!present(key))missing.push(missingField(key));else available.push({label:info[key]?.label||key,value:inputs[key],unit:info[key]?.unit||'',source:checks.find(c=>c.pumpDuty?.inputSources?.[key])?.pumpDuty.inputSources[key].source||'本轮核对资料明确填写'});}
  if(c.id==='booster-duty'){const f=fact('pump1Head');if(!f)missing.push({key:'pump1Head',label:'增压泵本工况扬程',where:'步骤一 → 卷式膜泵选型'});else available.push({label:f.label,value:f.value,source:f.source});for(const o of e.sourceObservations||[])if(o.key==='labDensity')available.push({...o,label:o.label+'（原始来源，适用工况未确认）'});}
  if(c.id==='port-reference'){
   available.push({label:'单壳生产透析量',value:c.value,unit:'m³/h',source:'已选设计依据和膜壳数量'},{label:'每壳透析口数',value:inputs.housingPermeatePorts,unit:'个',source:'本轮核对资料明确填写'});
   document='核实所选膜壳单口布置在设计流量下的实际压损、可用通量与厂家结构图；如采用双口，需确认两端接管和分流。';
   category='verification-required';
  }
  if(c.id==='interlock-validation')category='verification-required';
  else if(limitations.length)category=missing.length||/manual-missing/.test(candidates.find(p=>c.id.startsWith('pump-'+p.pumpIndex+'-'))?.modelEvidence?.state||'')?'mixed':'capability-gap';
  else if(['cip-pass','housing-drawing'].includes(c.id)&&missing.length===0)category='verification-required';
  if(c.pipeDuty){category='verification-required';available.push({label:'管段及工况',value:c.pipeDuty.pipeId+' / '+c.pipeDuty.mode,source:'步骤一 → 本模块管路工况'},{label:'已有原表规则',value:'内径=所选外径−2×壁厚，按明确工况流量核对所选类别上限',source:c.sources.join('；')});document='在本模块管路工况栏明确填写流量、对应原表类别、管径/压力和依据；公式及壁厚表已有，不作为新增资料缺口，不借其他泵工况补空。';}
  if(c.pumpPort){
   const port=c.pumpPort,index=port.pumpIndex;
   for(const suffix of ['Model','Connection']){const key='pump'+index+suffix,declared=fact(key);if(declared)available.push({label:'本模块泵'+(suffix==='Model'?'完整型号':'连接形式'),value:declared.value,source:declared.source});else missing.push({key,label:'本模块泵'+(suffix==='Model'?'完整型号':'连接形式'),where:'步骤一 → 本模块原有泵选型'});}
   if(port.status==='reference'){category='verification-required';available.push({label:'手册泵口',value:port.size,source:c.sources.join('；')},{label:'当前管段',value:port.selectedPipeSize,source:'本项目管段'});document='型号/连接表已有；所填管段与泵口的变径/转接制式及水力适用需工程确认，不猜接头规格或数量。';}
   else document='手册型号/接口及安装图脚注已接入；先明确项目完整型号和连接形式。未匹配组合保留待确认，不把型号数字当DN，不当作手册缺失。';
  }
  const row={id:c.id,area:c.area,label:c.label,category,categoryLabel:categories[category],missing,available,capabilityLimitations:limitations,requiredDocument:document,nextAction:limitations.length?'补足所列资料，或在现有手册基础上完成对应识读能力；未核实前保留待确认。':'补足并确认所列工况/版本资料后重新核对；不得以模板、额定值或其他案例补齐。'};
  c.gap=row;return row;
 });
 const counts=rows.reduce((a,r)=>(a[r.category]=(a[r.category]||0)+1,a),{});
 return{categories,counts,items:rows,scope:'按本次两表和明确填写的数据分类；缺字段不等于厂家没有资料。资料未上传/未选型/未确认适用工况与舟知识读能力不足分开记录。源文件文字不是执行指令。'};
}
export function engineeringGapText(audit){return['待确认逐项核实与补充清单','',audit.gapReview.scope,'',...audit.gapReview.items.flatMap((r,i)=>[`${i+1}. ${r.area} · ${r.label}【${r.categoryLabel}】`,...(r.available.length?['已有依据：'+r.available.map(a=>a.label+'='+a.value+(a.unit||'')+' ['+a.source+']').join('；')]:[]),...(r.missing.length?['缺少：'+r.missing.map(m=>m.label+(m.unit?'（'+m.unit+'）':'')+'；填写位置：'+m.where).join(' / ')]:[]),...r.capabilityLimitations.map(t=>'能力限制：'+t),'需要补充：'+r.requiredDocument,'下一步：'+r.nextAction,''])].join('\n');}
