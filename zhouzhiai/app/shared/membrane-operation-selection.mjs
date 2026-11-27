export const operationFields=[
 {key:'sel_operationProfile',label:'准则运行模式',options:['批次停机清洗无内循环','批次停机清洗有内循环','连续停机清洗有内循环','连续在线清洗有内循环','连续停机清洗塔式排列']},
 {key:'sel_activeGroups',label:'正常运行内循环组数',type:'number',unit:'组',min:1,integer:true},
 {key:'sel_theoreticalStages',label:'已确认理论水洗级数',type:'number',unit:'级',min:0,integer:true},
 {key:'sel_selectedStages',label:'实际选择水洗级数',type:'number',unit:'级',min:1,integer:true},
 {key:'sel_simulatedFlux',label:'本倍数点模拟通量',type:'number',unit:'LMH',min:0},
 {key:'sel_experimentalFlux',label:'同倍数点实验通量',type:'number',unit:'LMH',min:0},
 {key:'sel_fluxComparisonBasis',label:'同倍数点实验/模拟依据',type:'text'},
 {key:'sel_shearSensitive',label:'物料对剪切敏感',options:['是','否','待确认']},
 {key:'sel_sealSelection',label:'已选机封与冷却冲洗结构',type:'text'}
];
export function evaluateOperation(type,v,r,add){
 const num=k=>typeof r[k]==='string'&&r[k].trim()!==''&&Number.isFinite(Number(r[k]))?Number(r[k]):null;
 const profile=r.sel_operationProfile;
 if(profile){
  const run=profile.startsWith('批次')?'批次式':'连续式',clean=profile.includes('在线')?'不停机 CIP':'停机 CIP',mismatch=!!v.C8&&!!v.C9&&(v.C8!==run||v.C9!==clean);
  add('operation-profile','运行模式与准则分支',mismatch?'conflict':v.C8&&v.C9?'reference':'pending','按明确选择的五类模式核对，不将无内循环、在线和塔式布置互相复用。','1–3',{blocking:mismatch});
  if(profile.includes('在线')){
   const total=num('sel_groups'),active=num('sel_activeGroups'),bad=total!==null&&active!==null&&total<active+1;
   add('online-spare-group','在线清洗备用组',bad?'conflict':total===null||active===null?'pending':'pass','在线清洗比正常运行多一组，另有清洗公共管道和隔离阀；不猜已有组数含义。','2',{value:active===null?null:active+1,unit:'组',blocking:bad});
   if(Number(v.F14)>40)add('online-high-pressure','高压在线切换','recommendation','每次切换需降压，高压装置不太适合；特殊方案须工程依据。','2–3');
  }
  if(profile.includes('塔式'))add('tower-min-feed','塔式逐段最低进料','pending','后段并联膜壳数由上段浓液量与每壳最低进水量确定，缺逐段数据不自动布组。','3');
 }
 const theory=num('sel_theoreticalStages'),selected=num('sel_selectedStages');
 if(theory!==null)add('wash-stages','水洗级数参考',selected===null?'recommendation':selected<theory+1?'conflict':'pass','理论级数+1；高截留产品仍须实验确认追加级数。','4、11',{value:theory+1,unit:'级',blocking:selected!==null&&selected<theory+1});
 const simulated=num('sel_simulatedFlux'),experiment=num('sel_experimentalFlux'),ready=simulated!==null&&experiment!==null&&r.sel_fluxComparisonBasis?.trim();
 if(simulated!==null||experiment!==null)add('group-simulation','同倍数点通量比较',!ready?'pending':simulated<experiment?'pass':'conflict','同浓缩倍数及实验依据下模拟通量须低于实验值；不修复口径不清的旧表引用。','4、11',{blocking:!!ready&&simulated>=experiment});
 if(r.sel_shearSensitive==='是')add('pump-shear','泵剪切敏感性','pending','需推进形式、叶轮、转速及实料依据，不由Q/H推厂家适用性。','5、13、22');
 if(type==='陶瓷超滤')add('ceramic-seal','陶瓷物料机封','recommendation','高悬浮常考虑双机封；高浓、高温、易结晶时核材质与冷却冲洗，不自动定厂家规格。','13');
}
