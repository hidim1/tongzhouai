import {pipeModule,processModules} from '../shared/membrane-process-modules.mjs';
import {requiredPipingModules} from '../shared/membrane-piping-coverage.mjs';
import {contactMaterial} from './membrane-contact-material.mjs';
// Reuse the existing scoped wetted-material requirements. No CIP default or
// cross-zone choice is introduced when a section has no dimensioned segments.
const materialRole={'2':'feedSelect','3':'feedPI','4':'filterPI','5':'memInPI','6':'memInPI','7':'retCV','8':'perCheck','1':'cipSelect'};
// A bill-of-materials assembly is not a conversion of metres, flanges or clamps.
// Those measurements remain unchanged in the drawing ledger and CAD attributes.
export function pipingSets(detail,parts,graph,values={},ruleModules=new Set()){
 const groups=new Map();
 for(const p of detail.pipes){
  if(p.owner==='客户')continue;
  const module=pipeModule(p.linkInfo);if(!module)continue;
  if(!groups.has(module.code))groups.set(module.code,{module,pipes:[]});groups.get(module.code).pipes.push(p);
 }
 // Keep every wet process section in the supplier's existing graph visible.
 // No dimensions, lengths, fittings or new equipment are inferred here.
 if(graph)for(const module of requiredPipingModules(parts,detail))if(!groups.has(module.code))groups.set(module.code,{module,pipes:[]});
 for(const module of processModules){
  if(!ruleModules.has(module.code)||groups.has(module.code))continue;
  if(detail.pipes.some(p=>pipeModule(p.linkInfo)?.code===module.code&&p.owner==='客户'))continue;
  groups.set(module.code,{module,pipes:[]});
 }
 return [...groups.values()].map(({module,pipes})=>{
  const ids=new Set(pipes.map(p=>p.id)),members=parts.filter(p=>p.origin==='piping'&&p.type!=='IF'&&ids.has(p.metadata.PIPE_ID));
  const known=pipes.length>0&&pipes.every(p=>p.source?.trim()&&p.owner==='我方'&&graph?.connections.some(e=>e.from===p.linkInfo.from&&e.to===p.linkInfo.to));
  const grade=known&&pipes[0].pressure&&pipes.every(p=>p.pressure===pipes[0].pressure&&p.eligible)&&/^PN\d+(?:\.\d+)?$/.test(pipes[0].pressure)?pipes[0].pressure:null;
  const materials=[...new Set(pipes.map(p=>p.material).filter(Boolean))];
  const requirement=!pipes.length&&materialRole[module.code]?contactMaterial({id:materialRole[module.code]},{},graph,[],values,true):null;
  return {key:'piping-set-'+module.code,row:null,piping:true,partType:'PIPESET',moduleCode:module.code,section:module.name,name:'管路',unit:'套',configuration:known?'design':'missing-data',quantity:known?1:null,
   quantityBasis:known?'按本模块已明确的我方管路范围计1套；管长、管径、壁厚及连接件仅作绘图与内部核对依据，不参与套数加总':'管路供货范围或来源尚未明确，套数待确认；不以未知米数填零或推算套数',
   partIds:members.map(p=>p.id),tags:[],quantityMode:'count-piping-sets',...(grade?{costSpec:'按设计，'+grade}:{}),model:'按本模块工艺设计',material:materials.length===1?materials[0]:materials.length?'按管段设计':requirement?.material||'',...(requirement?{materialScope:requirement.scope,materialSources:requirement.sources,materialIssues:requirement.issues}:{}),brand:'',unitPrice:null,priceSource:'',amount:null,referenceMaterial:null,catalogReference:false,
   drawingBasis:{pipeIds:pipes.map(p=>p.id),internalPartIds:members.map(p=>p.id),scope:known?'supplier-confirmed':'pending'},selectionStatus:pipes.length?'管路按套计列；不代表实际管长或工程选型已批准':'管路范围按当前工艺保留；管径、额定压力、壁厚及连接件待确认；'+(requirement?.material?'接液材质按本模块已填写要求保留':'接液材质待确认')};
 });
}
