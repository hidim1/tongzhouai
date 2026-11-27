import {moduleProcessDescription,unsupportedDeclaredCoilFormat} from './membrane-process-scope.mjs';
// Coding rules v2.0 §2.21–2.22: both horizontal coil processes use S;
// the next digit numbers equipment of that type within the same project.
const systemCode=type=>['卷式纳滤','卷式反渗透'].includes(type)?'S':null;
export function equipmentTagContext(draft,node){
 const code=systemCode(node?.type),nodes=(draft?.processRoutes?.nodes||[]).slice(0,Number(draft?.values?.F5)||0),at=nodes.findIndex(n=>n.id===node?.id);
 const base={version:1,systemCode:code,nodeId:node?.id||null,source:'工艺元件位号编码规则V2.0 §2.21–2.22 / 正文1–2页',engineeringApproved:false};
 const pending=(reason,category='project-input')=>({...base,status:'pending',prefix:null,reason,category});
 const format=unsupportedDeclaredCoilFormat(moduleProcessDescription(draft,node));if(format)return pending(format.message,format.category);
 if(!code||at<0)return pending('缺少本项目有效工艺节点，不能编排设备序号');
 const count=Number(node.values?.deviceCount);
 if(!Number.isSafeInteger(count)||count<1)return pending('本模块台数未明确，设备编号待确认');
 if(count!==1)return pending('当前单份工艺图仅支持本模块1台设备；多台设备的逐台绘图与编号能力待完善，不复制单台位号','capability');
 let ordinal=1;const preceding=[];
 for(const n of nodes.slice(0,at).filter(n=>systemCode(n.type)===code)){
  if(unsupportedDeclaredCoilFormat(moduleProcessDescription(draft,n)))return pending('前序卷式模块的结构形式超出现有绘图范式，本模块设备编号待核对','capability');
  const units=Number(n.values?.deviceCount);if(!Number.isSafeInteger(units)||units<1)return pending('前序同类型工艺模块台数未明确，不能猜本模块设备序号');
  ordinal+=units;preceding.push({nodeId:n.id,type:n.type,unitCount:units});
 }
 if(ordinal>9)return pending('同类型设备序号超过规则规定的1–9，扩展编号待工程确认','capability');
 return{...base,status:'ready',prefix:code+ordinal,ordinal,unitCount:count,preceding};
}
export function ownedTagPrefix(evidence){
 const current=evidence.projectContext?.tagContext,stored=evidence.projectEquipment?.tagContext,context=current||stored;
 if(current&&stored&&current.prefix!==stored.prefix)throw Error('两表设备编号与当前工艺模块顺序不一致，请重新生成同版两表');
 // Older standalone source files have no project-route registry. Their S1
 // remains a provisional single-equipment drawing, not a project-wide allocation.
 if(!context)return'S1';
 if(context.status!=='ready'||context.systemCode!=='S'||!Number.isSafeInteger(context.ordinal)||context.ordinal<1||context.ordinal>9||context.prefix!=='S'+context.ordinal||context.unitCount!==1)throw Error(context.reason||'本项目设备位号序号尚未明确');
 for(const part of evidence.projectEquipment?.parts||[])if(part.tag&&!part.tag.startsWith(context.prefix))throw Error('两表位号与当前工艺模块编号不一致，请重新生成同版两表；不沿用旧模块位号');
 return context.prefix;
}
