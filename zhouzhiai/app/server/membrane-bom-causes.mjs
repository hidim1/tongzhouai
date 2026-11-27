// Report observed evidence limits, not a model's claim that an absent source does not exist.
export function classifyBomCause(row,{issues,proofs,scale}){
 if(!issues.length&&proofs.length)return {category:'recognition_fixed',label:'识别能力不足已修复',reason:'已根据实际放置符号、端口和明确连线核验数量；无独立位号的符号仍保留原图元编号。',needed:[]};
 if(!issues.length)return null;
 if(/膜元件|膜芯/.test(row.name)){
  const basis=scale.engineering.filter(e=>/设计膜数量|选用膜壳数量|装?芯数|计算总膜数量/.test(e.label));
  return {category:'data_conflict',label:'资料依据待统一',reason:'规模表设计数量、理论计算数量、成本表数量及图示膜壳容量不能互相替代；图示容量不证明实际装芯。',needed:['确认采用的设计膜数量和实际装芯清单'],basis};
 }
 if(/备品|备件/.test(row.section))return {category:'data_missing',label:'本次资料不足',reason:'流程图表示在用部件，未取得独立、已确认的备件供货清单；成本表预填数不能证明备用数量。',needed:['备件名称、备用数量和批准的供货范围']};
 if(/管路|框架/.test(row.name))return {category:'data_missing',label:'本次资料不足',reason:'流程示意不能确定整套管路或框架的工程用量。',needed:[/框架/.test(row.name)?'结构布置图及型材明细':'管路布置或轴测图、口径及长度明细']};
 if(/控制柜|动力柜|PLC|触摸屏|电缆|桥架/.test(row.name))return {category:'data_missing',label:'本次资料不足',reason:'当前规模表和流程图不足以确定电气配置及施工范围；电机功率不等于柜体、控制器或电缆数量。',needed:['电气原理图、控制方案及对应设备/材料明细']};
 if(/自动阀/.test(row.name)&&/清洗/.test(row.section))return {category:'data_missing',label:'本次资料不足',reason:'有清洗自动阀实体，但未取得逐位号的阀体材质明细；管线材质不能代替阀体材质，不能按两行预填数量拆分。',needed:['清洗自动阀逐位号的阀体材质与供货范围']};
 return {category:'mapping_uncertain',label:'用途或识别对应待核对',reason:'已保留本视图实体和连接证据，仍不能唯一对应成本条目。不能据此断言原图缺失，也不能猜数量。',needed:['确认该条目的功能边界和对应位号；必要时补充清晰标注的局部图']};
}
