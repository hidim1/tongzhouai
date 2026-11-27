// Executable arithmetic from the supplied process case, guideline and answered questions.
// Estimates and selected/actual values deliberately remain distinct.
export const CASE_DESIGN_REVISION='case-qa-design-20261118-v3-operation-scope';
export const caseSources={case:'实操案例：膜壳、分组、选泵、流速计算与位号清单',answers:'膜预算平台资料疑问：已回复的四项',guideline:'研发准则正文4–9页'};
const n=x=>typeof x==='string'&&x.trim()!==''&&Number.isFinite(Number(x))?Number(x):null;
const positive=x=>x!==null&&x>0,nonnegative=x=>x!==null&&x>=0;
const mul=(...a)=>a.every(nonnegative)?a.reduce((x,y)=>x*y,1):null;
export function coilCaseDesign(v={},r={}){
 const noLoop=r.sel_operationProfile==='批次停机清洗无内循环';
 const feed=n(v.C10),hours=n(v.C11),recovery=n(v.C12),factor=n(v.concentrationFactor),water=n(v.C15),flux=n(v.F7),elementArea=n(v.F11),cores=n(r.cores),shells=n(r.shells);
 const permeate=r.designBasis==='回收率'&&nonnegative(feed)&&nonnegative(recovery)&&recovery<=100?feed*recovery/100:r.designBasis==='浓缩倍率'&&nonnegative(feed)&&factor>=1&&nonnegative(water)?feed-feed/factor+water:null;
 const requiredArea=nonnegative(permeate)&&positive(flux)&&positive(hours)?permeate*1000/flux/hours:null,requiredElements=requiredArea!==null&&positive(elementArea)?requiredArea/elementArea:null;
 const requiredShells=requiredElements!==null&&Number.isSafeInteger(cores)&&cores>0?Math.ceil(requiredElements/cores):null,selectedElements=Number.isSafeInteger(shells)&&shells>0&&Number.isSafeInteger(cores)&&cores>0?shells*cores:null,selectedArea=selectedElements!==null&&positive(elementArea)?selectedElements*elementArea:null;
 const groups=['A','B'].map(s=>{const count=n(r['groups'+s]),size=n(r['shells'+s]),q=s==='A'?n(r.loopFlowA):null;return{key:s,count,shellsEach:size,shells:count===0?0:mul(count,size),flow:mul(size,q),pumpCount:Number.isSafeInteger(count)&&count>=0?count:null};});
 const arrangedShells=groups.every(g=>g.shells!==null)?groups.reduce((a,g)=>a+g.shells,0):null,arrangedGroups=groups.every(g=>g.count!==null)?groups.reduce((a,g)=>a+g.count,0):null;
 const mediumLarge=r.cipSizingMethod==='中大型卷式膜准则估算',actualHold=r.cipSizingMethod==='按实际持液量估算'?n(r.cipSizingHoldUp):null;
 const estimatedHold=selectedElements===null?null:selectedElements*.05,estimatedFlow=estimatedHold===null?null:estimatedHold*20,applicableFlow=mediumLarge?estimatedFlow:positive(actualHold)?actualHold*20:null;
 const actualFlow=n(r.cipFlow),checks=[];
 const requiredAverageFlux = positive(hours) && positive(selectedArea) && nonnegative(permeate) ? permeate*1000/hours/selectedArea : null;
 const add=(id,label,value,status,reason,extra={})=>checks.push({id,label,value,status,reason,source:caseSources.case+'；'+caseSources.answers,blocking:status==='conflict',...extra});
 add('case-membrane-area','设计膜面积余量',selectedArea!==null&&requiredArea!==null?selectedArea-requiredArea:null,selectedArea===null||requiredArea===null?'pending':selectedArea+1e-9<requiredArea?'conflict':'pass','按明确选择的设计依据计算；膜壳数量向上取整，设计膜数量按完整装芯计算。',{unit:'m²',key:'shells'});
 add('case-installed-area-flux','按设计装芯面积折算的批次平均通量',requiredAverageFlux,requiredAverageFlux===null?'pending':'reference',
  '按所选设计依据的透析液总量÷工作时间÷设计装芯面积折算，保留原设计通量与实验数据。',{unit:'LMH',key:'F7'});
 add('case-arrangement','分组排列膜壳数',noLoop?null:arrangedShells,noLoop?'not-applicable':arrangedShells===null||shells===null?'pending':arrangedShells===shells?'pass':'conflict',noLoop?'已明确无内循环，此项不适用；不要求将膜壳分配给不存在的循环组。':'排列一与排列二的膜壳数之和必须等于已选膜壳总数；不能借案例5支或5-3备注补缺。',{unit:'支',key:'shellsA'});
 const loopGroups=n(r.loopGroups);add('case-groups','循环组数与排列一致',noLoop?null:arrangedGroups,noLoop?'not-applicable':arrangedGroups===null||loopGroups===null?'pending':arrangedGroups===loopGroups?'pass':'conflict',noLoop?'已明确无内循环，不套循环组数核算。':'循环泵运行数量关联对应排列组数；备用数量另行确认。',{unit:'组',key:'groupsA'});
 add('case-cip-estimate','准则估算清洗供液量',applicableFlow??estimatedFlow,applicableFlow===null?'pending':'recommendation',mediumLarge?'已选择中大型估算：膜支数×0.05m³/支×20次/h；不写入实际清洗流量。':positive(actualHold)?'按明确填写的实际参与持液量×20次/h估算；不代替泵实际运行点。':'中大型可按膜支数×0.05×20估算；尚未确认本项目适用范围，不能当实测或已选工况。',{unit:'m³/h',key:'cipSizingMethod',estimate:true});
 // The two design bases remain independent. In the factor branch, permeate
 // includes added wash water, so feed - permeate would deduct water twice.
 const concentrate=r.designBasis==='浓缩倍率'&&nonnegative(feed)&&factor>=1?feed/factor:r.designBasis==='回收率'&&nonnegative(feed)&&nonnegative(recovery)&&recovery<=100?feed*(1-recovery/100):null;
 const netFeed=nonnegative(feed)&&positive(hours)?feed/hours:null,netPermeate=nonnegative(permeate)&&positive(hours)?permeate/hours:null,netConcentrate=nonnegative(concentrate)&&positive(hours)?concentrate/hours:null,netMakeup=r.designBasis==='浓缩倍率'&&nonnegative(water)&&positive(hours)?water/hours:null;
 if(v.C8==='连续式')add('case-continuous-feed','连续式平均生产进料需求',netFeed,netFeed===null?'pending':n(r.pump0Flow)===null?'recommendation':n(r.pump0Flow)<netFeed?'conflict':'pass','按总进料量÷设计工作时间折算；兼砂滤反洗的选用泵流量不是所有生产管段的实际流量，反洗/CIP路径分别核对。',{unit:'m³/h',key:'pump0Flow'});
 const pressure=n(v.F14),averageFactor=r.feedAverageFactor?n(r.feedAverageFactor):4,averageDemand=v.C8==='批次式'&&pressure>0&&pressure<=40&&averageFactor>=3&&averageFactor<=5&&selectedArea!==null&&nonnegative(flux)?selectedArea*flux*averageFactor/1000:null,twofold=n(r.twofoldFlux),initialDemand=v.C8==='批次式'&&selectedArea!==null&&nonnegative(twofold)?selectedArea*twofold*2/1000:null;
 const productionRequired=v.C8==='连续式'?netFeed:v.C8==='批次式'&&pressure>40?initialDemand:averageDemand!==null&&initialDemand!==null?Math.max(averageDemand,initialDemand):null,cleaningSizing=positive(actualFlow)?actualFlow:applicableFlow;
 const sharedFeedSizing=productionRequired!==null&&cleaningSizing!==null?Math.max(productionRequired,cleaningSizing):null;
 add('case-shared-feed-sizing','共用进料泵供液需求核算',sharedFeedSizing,sharedFeedSizing===null?'pending':'recommendation','先分别计算对应运行模式的生产需求、两倍点需求和清洗需求；仅在确认进料泵兼清洗时取最大。估算不写入实际运行点，任一必要工况缺失保留待确认。',{unit:'m³/h',key:'pump0Flow',estimate:actualFlow===null});
 const loopHead=!noLoop&&r.selectionApplication==='工业物料'&&Number.isSafeInteger(cores)&&cores>0?cores*5+5:null;
 add('case-loop-head','生产循环泵参考扬程',loopHead,noLoop?'not-applicable':loopHead===null?'pending':'recommendation',noLoop?'已明确无内循环，不要求或推荐循环泵扬程。':'仅适用对应工业物料工况，按单壳装芯数×5＋5m；答疑明确余量＋5m。清洗所需扬程独立核对。',{unit:'m',key:'pump3Head'});
 return{revision:CASE_DESIGN_REVISION,designBasis:r.designBasis||null,permeate,requiredArea,requiredAverageFlux,requiredElements,requiredShells,selectedElements,selectedArea,production:{averageDemand,initialDemand,productionRequired,sharedFeedSizing},groups,arrangedShells,arrangedGroups,netFlows:{feed:netFeed,permeate:netPermeate,concentrate:netConcentrate,makeup:netMakeup,meaning:'所选计算链的平均物料平衡；浓缩倍率链计入加水，回收率链独立且不联入加水；不代替分阶段或各管段实际运行点'},cleaning:{method:r.cipSizingMethod||null,estimatedHold,estimatedFlow,applicableFlow,actualFlow,source:'研发准则正文8页：0.05m³/支×20次/h',actualDutyConfirmed:false},loopHead,checks,engineeringApproved:false};
}

// The laboratory section is project-wide. Use it as a module design basis
// only for an unambiguous, single-module project.
export function projectFluxBasis(draft, node) {
 const active=draft.processRoutes.nodes.slice(0, Number(draft.values.F5)||draft.processRoutes.nodes.length);
 if(active.length!==1 || active[0].id!==node.id) return {};
 const v=draft.values, area=n(v.labArea), count=n(v.labCount), hours=n(v.labHours), litres=n(v.labFiltrate);
 const measured=n(v.labFlux);
 const calculated=positive(area)&&Number.isSafeInteger(count)&&count>0&&positive(hours)&&nonnegative(litres)
  ? litres/(area*count*hours) : null;
 const average=measured??calculated, design=n(node.values.F7);
 const factorPoints=(draft.points||[]).filter(p=>n(p[0])===2&&positive(n(p[1])));
 const readings=[...new Set(factorPoints.map(p=>n(p[1])))];
 return {average,calculated,measured,discount:positive(average)&&positive(design)?design/average:null,
  twofold:readings.length===1?readings[0]:null,ambiguousTwofold:readings.length>1};
}
