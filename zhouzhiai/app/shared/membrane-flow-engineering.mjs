export const sharedFeedCipKeys=['cipFlow','cipFeedHead'];
export const engineeringFields=[
 ['basis','资料依据与版本','', 'text','说明'],
 ['cipFlow','清洗实际供液流量','m³/h','number','清洗水力'],
 ['cipHoldUp','参与清洗的实际持液量','m³','number','清洗水力'],
 ['cipWaterFlux','清洗压力下纯水通量','LMH','number','清洗水力'],
 ['cipPermeateFlow','清洗实际透析流量','m³/h','number','清洗水力'],
 ['cipFeedHead','清洗工况供液泵实际扬程','m','number','清洗水力'],
 ['cipLoopHead','清洗工况循环泵实际扬程','m','number','清洗水力'],
 ['cipTmp','清洗实际跨膜压差','bar','number','清洗水力'],
 ['cipTmpLimit','膜厂家确认的清洗跨膜压差上限','bar','number','清洗水力'],
 ['stoppedBoosterPassage','增压泵停机时CIP可过流','', 'choice','清洗水力'],
 ['productionPressure','实际生产运行压力','bar','number','泵与物性'],
 ['density','泵工况料液密度','kg/m³','number','泵与物性'],
 ['viscosity','泵工况动力黏度','mPa·s','number','泵与物性'],
 ['feedCasingPressure','进料泵壳体所需耐压','bar','number','泵与物性'],
 ['boostCasingPressure','增压泵壳体所需耐压','bar','number','泵与物性'],
 ['loopCasingPressure','循环泵壳体所需耐压','bar','number','泵与物性'],
 ['npsha','已核实的有效汽蚀余量NPSHa','m','number','泵与物性'],
 ['npshPb','吸入液面绝对压力','bar(abs)','number','泵与物性'],
 ['npshStaticHead','液面相对泵吸入口静压头（低于泵为负）','m','number','泵与物性'],
 ['npshSuctionLoss','吸入管路损失','m','number','泵与物性'],
 ['npshVapourHead','本温度汽化压力水头','m','number','泵与物性'],
 ['npshr','厂家曲线要求的NPSHr','m','number','泵与物性'],
 ['housingPermeateId','单个透析接口实际内径','mm','number','膜壳接口'],
 ['housingPermeatePorts','每只膜壳透析出口数','个','number','膜壳接口'],
 ['housingFeedId','膜壳进料口实际内径','mm','number','膜壳接口'],
 ['housingRetentateId','膜壳浓液口实际内径','mm','number','膜壳接口'],
 ['housingFeedPorts','每只膜壳进料接口数','个','number','膜壳接口'],
 ['housingRetentatePorts','每只膜壳浓液接口数','个','number','膜壳接口'],
 ['housingFeedFlow','所核对工况单壳进料总流量','m³/h','number','膜壳接口'],
 ['housingRetentateFlow','所核对工况单壳浓液总流量','m³/h','number','膜壳接口'],
 ['housingRating','膜壳厂家确认耐压','bar','number','膜壳接口'],
 ['housingBasis','膜壳图纸或厂家确认版本','', 'text','膜壳接口'],
 ['highPressureTrip','已确认高压停机值','bar','number','联锁'],
 ['cipLowLevelTrip','已确认CIP罐低液位停机值','%','number','联锁'],
 ['switchPressureLimit','已确认模式切换允许压力','bar','number','联锁'],
 ['interlockBasis','联锁表、失电位及试验依据版本','', 'text','联锁']
].map(([key,label,unit,type,group])=>({key,label,unit,type,group,signed:key==='npshStaticHead'}));
// Reuse existing CIP input definitions for project/file sources; this does not
// add form controls or include the separate electrical/interlock specialty.
export const cipSourceFields=engineeringFields.filter(f=>f.group==='清洗水力'||f.key==='basis');
export const cipSourceKeys=cipSourceFields.map(f=>f.key);
export function normalizeEngineeringInputs(value={}){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!engineeringFields.some(f=>f.key===k)))throw Error('绘图核对参数包含未知字段');
 const out={};for(const f of engineeringFields){const v=value[f.key];if(v==null||v==='')continue;if(typeof v!=='string'||v.length>600)throw Error('核对参数格式无效：'+f.label);const s=v.trim();if(!s)continue;if(f.type==='number'&&(!(f.signed?/^-?\d+(?:\.\d+)?$/:/^\d+(?:\.\d+)?$/).test(s)||!Number.isFinite(+s)||Math.abs(+s)>1e7))throw Error('请填写有效非负数：'+f.label);if(f.type==='choice'&&!['已确认可以','已确认不可以','待确认'].includes(s))throw Error('请选择已知状态：'+f.label);out[f.key]=s;}return out;
}

export function cipSourceInputIssues(values={}){
 const issues=[];
 for(const f of cipSourceFields){const raw=values[f.key];if(raw===undefined||raw===null||raw==='')continue;
  try{const value=normalizeEngineeringInputs({[f.key]:raw})[f.key];if(value===undefined)continue;
   if(f.type==='number'){const n=Number(value),positive=['cipFlow','cipFeedHead','cipHoldUp'].includes(f.key);if((positive&&n<=0)||Math.abs(n*10-Math.round(n*10))>1e-7)throw Error('清洗工况'+(positive?'须为大于0的数，':'')+'最多一位小数');}
  }catch(error){issues.push({key:f.key,message:error.message});}
 }
 return issues;
}
