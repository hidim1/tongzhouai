// CDM/CDMF 260915, PDF 5. All inputs refer to one inlet at one duty.
// No catalogue curve, system pressure or water properties are assumed.
export const suctionRevision='suction-20261204-1';
export function suctionDuty(n){
 const [pb,rho,z,loss,vapour,entered,required]=['npshPb','density','npshStaticHead','npshSuctionLoss','npshVapourHead','npsha','npshr'].map(n);
 const reserve=0.5;
 const pressureHead=pb>0&&rho>0?pb*100000/(rho*9.80665):null;
 const net=pressureHead!==null&&loss!==null&&vapour!==null?pressureHead-loss-vapour:null;
 const calculated=net!==null&&z!==null?net+z:null;
 const maximumLift=net!==null&&required!==null?net-required-reserve:null;
 const available=[entered,calculated].filter(x=>x!==null);
 const lower=available.length?Math.min(...available):null;
 const difference=available.length===2?Math.abs(entered-calculated):null;
 const rawMargin=lower!==null&&required!==null?lower-required:null;
 // Only absorb floating point error, never round a marginal shortfall up.
 const epsilon=Math.min(1e-12,8*Number.EPSILON*Math.max(1,...available.map(Math.abs),Math.abs(required),Math.abs(calculated===null?0:pressureHead)));
 const margin=rawMargin!==null&&Math.abs(rawMargin-reserve)<=epsilon?reserve:rawMargin;
 const disagreement=difference!==null&&difference>0.1+epsilon;
 const belowVapour=lower!==null&&lower < -epsilon;
 return {entered,calculated,required,reserve,maximumLift,difference,disagreement,belowVapour,
  margin,meets:margin!==null&&!disagreement&&margin>=reserve,
  scope:'仅核对所填吸入口同一工况。厂家要求值须对应具体泵、转速和可能最大流量，其他泵及清洗工况分别核实。'};
}
