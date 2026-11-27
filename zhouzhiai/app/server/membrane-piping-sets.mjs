import {pipeModule} from '../shared/membrane-process-modules.mjs';
// A bill-of-materials assembly is not a conversion of metres, flanges or clamps.
// Those measurements remain unchanged in the drawing ledger and CAD attributes.
export function pipingSets(detail,parts,graph){
 const groups=new Map();
 for(const p of detail.pipes){
  if(p.owner==='客户')continue;
  const module=pipeModule(p.linkInfo);if(!module)continue;
  if(!groups.has(module.code))groups.set(module.code,{module,pipes:[]});groups.get(module.code).pipes.push(p);
 }
 return [...groups.values()].map(({module,pipes})=>{
  const ids=new Set(pipes.map(p=>p.id)),members=parts.filter(p=>p.origin==='piping'&&p.type!=='IF'&&ids.has(p.metadata.PIPE_ID));
  const known=pipes.every(p=>p.source?.trim()&&p.owner==='我方'&&graph?.connections.some(e=>e.from===p.linkInfo.from&&e.to===p.linkInfo.to));
  const materials=[...new Set(pipes.map(p=>p.material).filter(Boolean))];
  return {key:'piping-set-'+module.code,row:null,piping:true,partType:'PIPESET',moduleCode:module.code,section:module.name,name:'管路',unit:'套',configuration:known?'design':'missing-data',quantity:known?1:null,
   quantityBasis:known?'按本模块已明确的我方管路范围计1套；管长、管径、壁厚及连接件仅作绘图与内部核对依据，不参与套数加总':'管路供货范围或来源尚未明确，套数待确认；不以未知米数填零或推算套数',
   partIds:members.map(p=>p.id),tags:[],quantityMode:'count-piping-sets',model:'按本模块工艺设计',material:materials.length===1?materials[0]:materials.length?'按管段设计':'',brand:'',unitPrice:null,priceSource:'',amount:null,referenceMaterial:null,catalogReference:false,
   drawingBasis:{pipeIds:pipes.map(p=>p.id),internalPartIds:members.map(p=>p.id),scope:known?'supplier-confirmed':'pending'},selectionStatus:'管路按套计列；不代表实际管长或工程选型已批准'};
 });
}
