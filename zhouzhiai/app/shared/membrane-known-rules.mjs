import {valveNoiseReview} from './membrane-valve-noise.mjs';
import {needsDuplexGrade} from './membrane-duplex-grade.mjs';
import basis from './membrane-known-basis.json' with {type:'json'};
import {pressureResults} from './membrane-step-one.mjs';
import {equipmentLedger,number} from './membrane-equipment.mjs';
import {coilModelSelection} from './membrane-coil-selection.mjs';
export {basis as knownRuleBasis};
const nn=x=>x!==null&&Number.isFinite(x)&&x>=0;
const divide=(a,b)=>nn(a)&&b>0?a/b:null;
export function velocityAt(flow,innerDiameter){return nn(flow)&&innerDiameter>0?flow/3600*1e6/(basis.pi/4*innerDiameter**2):null;}
// Guideline p.8 specifies a design flux for the return-to-CIP-tank line.
function returnDesignFlux(values,review,moduleType){
 const measured=number(review.cipWaterFlux);
 if(measured!==null)return measured;
 if(!['卷式纳滤','卷式反渗透'].includes(moduleType)||values.C25!=='需要'||values.C9!=='停机 CIP')return null;
 const pressure=number(values.F14);
 if(pressure>40)return 15;
 if(pressure>0&&review.selectionApplication==='水处理'&&['中水','纯水'].includes(values.labMaterial?.trim()))return 5;
 return null;
}
// The two independent operating inputs may differ by one displayed tenth.
// A guideline sizing flux is not an independent operating measurement.
export function cipFlowsAgree(measured,calculated){
 const roundoff=Number.EPSILON*Math.max(1,Math.abs(measured),Math.abs(calculated))*4;
 return Math.abs(measured-calculated)<=.1+roundoff;
}
export function knownPipeDesign(values={},review={},moduleType){
 const results=pressureResults(values),selected=review.designBasis,filtrate=selected==='回收率'?results.C16:selected==='浓缩倍率'?results.factorFiltrate:null;
 const permeate=divide(filtrate,number(values.C11)),ledger=equipmentLedger(values,{},review),flow=k=>ledger.pipes.find(p=>p.key===k)?.flow??null;
 const cip=number(review.cipFlow),cipPermeate=number(review.cipPermeateFlow),returnFlux=returnDesignFlux(values,review,moduleType),cleaningPermeate=cipPermeate??(returnFlux!==null&&number(review.shells)!==null&&number(review.cores)!==null&&number(values.F11)!==null?returnFlux*Number(review.shells)*Number(review.cores)*Number(values.F11)/1000:null);
 const measuredFlux=number(review.cipWaterFlux),areaInputs=[number(review.shells),number(review.cores),number(values.F11)];
 const calculated=measuredFlux!==null&&areaInputs.every(x=>x>0)?measuredFlux*areaInputs.reduce((a,b)=>a*b,1)/1000:null;
 const splitIssue=cipPermeate!==null&&calculated!==null&&!cipFlowsAgree(cipPermeate,calculated)?'透析量与通量折算不符':
  nn(cip)&&nn(cleaningPermeate)&&cip<=cleaningPermeate?'清洗供液须大于透析量':null;
 const flows={J:flow('Feed'),K:permeate,L:flow('LoopA'),M:flow('LoopB'),N:divide(number(values.C15),number(values.C11)),O:nn(flow('Feed'))&&nn(permeate)?flow('Feed')-permeate:null,P:cip,Q:cleaningPermeate,R:nn(cip)&&nn(cleaningPermeate)?cip-cleaningPermeate:null};
 return {returnFlux,revision:basis.revision,source:basis.file,sourceSha256:basis.sha256,designBasis:selected||null,scope:'原表流速尺寸系列的参考选径；不据此确认实际壁厚、压力等级或采购型号',rows:basis.columns.map(c=>{if(splitIssue&&['Q','R'].includes(c.column))return {...c,flow:c.column==='Q'?cleaningPermeate:null,status:'invalid',splitIssue,candidate:null,options:basis.sizes.map(s=>({...s,velocity:null})),reason:splitIssue+'，核对后再选回罐管径'};
 const q=flows[c.column],options=basis.sizes.map(s=>({...s,velocity:velocityAt(q,s.innerDiameter)})),candidate=q>0?options.find(s=>s.velocity!==null&&s.velocity<=c.limit)||null:null;return{...c,flow:q,status:q===null?'pending':q<0?'invalid':q===0?'inactive':candidate?'reference':'out-of-range',candidate,options,reason:q===null?'缺对应工况流量或所选计算依据':q<0?'流量平衡为负，需核对输入':q===0?'已明确流量为0，不按最小管径配置':candidate?'按原表尺寸系列选择首个不超流速上限的参考管径；实际系列和压力另核':'原表尺寸范围不满足要求'};})};
}
export function knownCableDesign(ledger,review={}){
 const pumps=ledger.parts.filter(p=>p.type==='PK'),drives=ledger.parts.filter(p=>p.type==='FC');
 const unverified=pumps.filter(p=>p.pumpIndex===null||number(review['pump'+p.pumpIndex+'Standby'])!==0),vfdPumps=pumps.filter(p=>drives.some(d=>d.id===p.id+'-vfd'));
 const complete=pumps.length>0&&!unverified.length,allVfd=complete&&vfdPumps.length===pumps.length;
 return {source:basis.electrical.source,sourceSha256:basis.electrical.sha256,scope:'仅按本项目图示及明确无备用的常规回路核算根数；不含长度、截面选型及现场增加控制点',rows:basis.electrical.rules.map(r=>{let devices=null,partIds=[];if(r.id==='motor-power'){partIds=pumps.map(p=>p.id);devices=complete?pumps.length:null;}if(r.id==='vfd-control'){partIds=vfdPumps.map(p=>p.id);devices=allVfd?vfdPumps.length:null;}if(r.id==='direct-control'&&allVfd)devices=0;return{...r,partIds,devices,quantity:devices===null?null:devices*r.per,status:devices===null?'pending':'reference',reason:devices===null?'回路电压、供电、驱动方式、备用配置或阀岛/现场布置未确认':r.id==='motor-power'?'根数按明确回路核算，截面和长度待工程选型':'按明确变频回路及准则系数核算；现场额外控制点另核'};}),mainFeeder:{quantity:null,reason:'仅技术协议要求时核算客户至动力柜主电缆；柜数及供货范围未确认'},cabinetInterconnect:{quantity:null,model:'YJV',spec:'5×6 mm²',reason:'动力柜至控制柜按柜数核算，柜体划分未确认'}};
}
export function knownSelectionChecks(values={},review={},notes={}){
 const p=number(values.F14),conductivity=number(review.permeateConductivity),conductivitySource=typeof review.permeateConductivitySource==='string'?review.permeateConductivitySource.trim():'',coil=coilModelSelection(values.F10);
 const duplex=['F19','F21','F22','F23','F24','F25'].some(key=>needsDuplexGrade(values[key]==='其他'?notes[key]:values[key]));
 const valveNoise=valveNoiseReview(review.bom39Model,review.selectionValveNoise);
 return [{id:'vfd-pumps',label:'增压、循环、清洗泵变频要求',status:'reference',rule:'准则要求配置变频器；不凭电机型号推定实装回路',source:'准则正文32页'},
 {id:'feed-vfd-exception',label:'输料泵可不配变频的例外',status:[number(review.pump0Head),number(review.pump0Power)].every(nn)?'reference':'pending',rule:'仅不作流量压力控制且扬程<30m、功率≤15kW时可不配；控制功能未明确不自动免配',source:'准则正文32页'},
 {id:'pressure-gauge-mount',label:'压力表安装形式',status:p===null?'pending':'reference',rule:p>=40?'设备设计压力≥40bar，压力表优先径向安装；测点量程及接口仍待确认':'未触发≥40bar径向安装优先条件',source:'准则正文37页'},
 {id:'control-valve-pressure',label:'高压比例调节阀',status:valveNoise.status,rule:valveNoise.reason+' 实际通径按走料与清洗工况分别核对。',source:'准则正文32、37页'},
 {id:'flowmeter-conductivity',label:'透析电磁流量计适用性',status:conductivity===null||conductivity<0||!conductivitySource?'pending':'reference',rule:conductivity===null||conductivity<0||!conductivitySource?'需填写本模块透析液/纯水电导率及依据；进料电导率不替代透析液':conductivity<5?'透析液电导率<5μS/cm，不采用电磁流量计':'透析液电导率未触发<5μS/cm禁用条件；仍需厂家适用性确认',source:'准则正文37页'},
 {id:'coil-loop-reference',label:'膜芯流道与循环量',status:coil.recommended===null?'pending':'reference',rule:coil.recommended===null?'需明确选用膜芯规格及流道；不套用其他型号的循环量':`${coil.channel}，${coil.form}：单壳推荐${coil.recommended}、上限${coil.maximum}m³/h；只作本流道参考，不替代实际物性/厂家核对`,source:coil.source.flow},
 {id:'coil-filter-reference',label:'进料滤袋精度',status:coil.filterMicron===null?'pending':'reference',rule:coil.filterMicron===null?'选用膜芯流道未明确，滤袋精度待确认':`${coil.mil}mil流道：滤袋精度${coil.filterMicron}μm；过滤器数量仍需同时覆盖生产与清洗`,source:coil.source.filter},
 {id:'coil-housing-reference',label:'膜壳配置适用条件',status:'reference',rule:'≤40bar工业物料常规四芯FRP，高悬浮物需考虑三芯；高压、卫生级及热消毒分别核对。已填装芯数不代表材质和厂家耐压已确认',source:'准则正文3–4页'},
 {id:'membrane-element-reference',label:'膜芯性能选型',status:'reference',rule:'膜芯需按分离目标、实验截留/通量及物料和清洗兼容性确认；型号字样、膜面积和膜壳装芯数不能替代分离性能证明',source:'实操案例：实验与工程通量；膜分离术语：MWCO；准则正文5、36页'},
 {id:'contact-material-reference',label:'接液材质',status:duplex?'pending':'reference',rule:duplex?'双相钢尚未唯一确认2205或2507；按最终浓缩物的密度、黏度、pH及温度、介质兼容性选材，不由名称自动代选牌号':'按最终浓缩物的密度、黏度、pH及温度、介质兼容性核对泵、膜壳、管路和密封材质；准则未给出的腐蚀阈值不猜',source:'准则正文32页第7项、36页第1–2项及37页'},
 {id:'pipe-wall-pressure-reference',label:'管径、壁厚与承压',status:'reference',rule:'管径按对应生产/CIP工况及实际内径限速核对；壁厚按原表管径系列和PN精确查取。DN不等于内径，壁厚查表不代表材质/温压适用性已批准；区段耐压不直接套系统最高压力',source:'规模计算表管路公式、标准壁厚表；准则正文6、36–37页'}];
}
