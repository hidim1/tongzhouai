import {declaredDuplexGrade} from '../shared/membrane-duplex-grade.mjs';
// These are requirements for wetted parts, not a selection of instrument cases,
// valve seats, diaphragms or seals. The material choice belongs to this module.
const labels={F23:'供料浓缩管路材质',F24:'高压管路材质',F25:'透析管路材质',sel_cipPipeMaterial:'清洗管路接液材质'};
const roles={feedSelect:['F23'],feedPI:['F23'],filterPI:['F23'],memInPI:['F24'],memOutPI:['F24'],memTT:['F24'],retCV:['F24','F23'],retFeed:['F23'],retCip:['F23'],retDischarge:['F23'],perCheck:['F25'],perProduct:['F25'],perCip:['F25'],perFIT:['F25'],cipSelect:['sel_cipPipeMaterial'],cipDrain:['sel_cipPipeMaterial'],cipY:['sel_cipPipeMaterial']};
const concrete=value=>{
 const raw=String(value||'').trim().toUpperCase();
 // Normalize only complete, unambiguous grade labels. A descriptive prefix
 // does not make an explicit 2205/2507 choice missing; alternatives and pending
 // qualifiers must still fail rather than taking the first digits in the text.
 const metal=raw.match(/^(?:不锈钢|SUS|SS)\s*(304|316L?)$/);
 const s=declaredDuplexGrade(raw)||metal?.[1]||raw;
 return /^(?:304|316|316L|2205|2507|UPVC|PVC|CPVC|PVDF|PTFE|PP|PPR)$/.test(s)?s:null;
};
const supplyLinks=new Set(['cipTank__cipBottom','cipBottom__cipY','cip-in','cipSelect__suction']);
function commonSupplyMaterial(part,graph,allPipes){
 if(!['cipSelect','cipY'].includes(part.id)||graph?.decision?.cipPump!=='shared-feed')return null;
 const edges=[['cipY','cipSelect'],['cipSelect','suction'],['suction','feedPump'],['feedPump','guardIn']];
 if(!edges.every(([from,to])=>graph.connections.some(e=>e.from===from&&e.to===to)))return null;
 if(allPipes.some(p=>supplyLinks.has(p.link)&&p.material))return null;
 const common=allPipes.find(p=>p.link==='feed-pump'&&p.graphPresent===true&&p.owner==='我方'&&p.source);
 if(!concrete(common?.material))return null;
 return {value:common.material,pipeId:common.id,link:common.link,source:common.source,
  reference:true,reason:'进料泵兼清洗，按同一共用供液回路的接液材质作参考；清洗介质相容性待确认'};
}

export function contactMaterial(part,base,graph,pipes,values,applicable,allPipes=[]){
 if(!applicable)return{material:base.material||'',sources:[],issues:[],scope:null};
 const sources=[],issues=[];
 // Adjoining project segments take precedence over a general material choice.
 // Do not propagate materials through arbitrary nodes or across CIP boundaries.
 const pipeInputs=pipes.filter(p=>p.material).map(p=>({value:p.material,pipeId:p.id,link:p.link,source:p.source}));
 const keys=roles[part.id]||(/^bag\d+(?:Vent)?$/.test(part.id)?['F23']:[]);
 const reference=!base.material&&!pipeInputs.length&&!String(values.sel_cipPipeMaterial||'').trim()
  ?commonSupplyMaterial(part,graph,allPipes):null;
 const inputs=reference?[reference]:pipeInputs.length?pipeInputs:keys.map(key=>({value:values[key],key,source:'本模块步骤一 / '+labels[key]}));
 const candidates=[...new Set(inputs.map(i=>concrete(i.value)).filter(Boolean))];
 for(const i of inputs)if(i.value)sources.push({...i,scope:'接液材质要求'});
 const complete=inputs.length>0&&inputs.every(i=>concrete(i.value));
 const inherited=complete&&candidates.length===1?candidates[0]:'';
 if(candidates.length>1)issues.push('关联管段或材质分区要求不同，接液材质待确认，不自动择一');
 else if(!complete&&!concrete(base.material))issues.push('该工艺部件缺少明确接液材质依据，泛称材质及清洗段不自动套用其他分区');
 const explicit=base.material||'';
 if(explicit&&inherited&&concrete(explicit)!==inherited)issues.push('明确填写的部件材质与关联管路接液材质要求不同，需核对，不自动覆盖');
 return{material:explicit||inherited,reference:reference?.reason||null,sources,issues,scope:'接液部件；不包含仪表外壳、阀座、膜片、衬里及密封件的独立选型'};
}
