// 压力驱动膜装置工艺研发准则 V2.0，正文第 3、4、6 页。
// 研发档位用于系统分类。保留实际设计压力，管段 PN 和仪表量程独立核算。
export const coilGrades=Object.freeze([6,10,16,25,40,63,100,120,160]);
export function coilClass(value){
 const p=Number(value);
 if(!(p>0&&Number.isFinite(p)))return null;
 const grade=coilGrades.find(g=>p<=g)??null;
 return {p,grade,band:p<=16?'低压':p<=40?'中压':'高压',protect:p>40,radial:p>=40};
}
export function trialHousing(v,r){
 const c=coilClass(v.F14);
 if(!c?.grade||v.F21&&v.F21!=='FRP'||v.B17&&v.B17!=='工业级'||
    r.selectionApplication&&!['工业物料','待确认'].includes(r.selectionApplication)||
    r.selectionHotSanitation==='是'||v.C35==='需要')return null;
 if(c.protect)return {cores:r.selectionPoorFeed==='是'?4:6,reason:r.selectionPoorFeed==='是'?'进料较差时可选四芯高压 FRP':'常规工业物料优先六芯高压 FRP，进料较差时另核四芯'};
 return r.selectionHighSolids==='是'?{cores:3,reason:'高悬浮物料可考虑三芯 FRP'}:{cores:4,reason:'常规工业物料按四芯 FRP，高悬浮时另核三芯'};
}
