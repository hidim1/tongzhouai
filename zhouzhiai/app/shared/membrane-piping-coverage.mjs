import {partModule,pipeModule,parseEquipmentTag,processModules} from './membrane-process-modules.mjs';

// Assemblies follow the actual wet equipment and routing scope, independently
// of whether an individual pipe has a selected diameter/wall or measured length.
const wetTypes=new Set(['PK','FM','FB','TK','VP','VB','VC','VR','VG','VS','SV','VE']);
export function requiredPipingModules(parts=[],detail={}){
 const codes=new Set();
 for(const part of parts){
  if(part.origin==='piping')continue;
  const parsed=parseEquipmentTag(part.tag);
  if(parsed?.owner==='customer'||!wetTypes.has(part.type||parsed?.type))continue;
  const module=partModule(part);if(module)codes.add(module.code);
 }
 return processModules.filter(m=>{if(!codes.has(m.code))return false;const declared=(detail.pipes||[]).filter(p=>pipeModule(p.linkInfo)?.code===m.code);return !declared.length||!declared.every(p=>p.owner==='客户');});
}
export function pipingCoverage(ledger,components=[]){
 if(ledger?.profile!=='industrial-coil-batch-one-loop')return{applicable:false,passed:true,missing:[],duplicate:[]};
 const actual=components.filter(c=>c.ledgerId===ledger.id).flatMap(c=>(c.tags||[]).map(tag=>({tag,type:parseEquipmentTag(tag)?.type})));
 const modules=requiredPipingModules([...(ledger.parts||[]),...actual],ledger.piping),entries=ledger.entries||[];
 const count=m=>entries.filter(e=>e.name==='管路'&&e.piping===true&&(e.moduleCode===m.code||e.section===m.name)).length;
 const missing=modules.filter(m=>count(m)===0),duplicate=modules.filter(m=>count(m)>1);
 return{applicable:true,passed:!missing.length&&!duplicate.length,required:modules,missing,duplicate};
}
export function assertPipingCoverage(ledger,components=[]){
 const result=pipingCoverage(ledger,components);
 if(!result.passed)throw Object.assign(Error('部件清单完整性核对未通过：'+[result.missing.length?'缺少'+result.missing.map(m=>m.name+'管路套项').join('、'):'',result.duplicate.length?'重复'+result.duplicate.map(m=>m.name+'管路套项').join('、'):''].filter(Boolean).join('；')+'。请按当前参数重新生成规模计算表，不沿用旧核对结论。'),{code:'PROJECT_BOM_INCOMPLETE'});
 return result;
}
