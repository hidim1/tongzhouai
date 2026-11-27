import {partModule,pipeModule,groupByProcessModule} from '../shared/membrane-process-modules.mjs';
import {pipingSets} from './membrane-piping-sets.mjs';
import {digest} from './membrane-ledger-package.mjs';
import {coilModelSelection,filterPrecisionMatches} from '../shared/membrane-coil-selection.mjs';
const valveTypes=new Set(['VP','VB','VC','VG','VS','VR','SV','VE']);
const fallbackNames={PK:'泵',FC:'变频器',PI:'压力表',PIT:'压力传感器',TIT:'温度传感器',LIT:'液位传感器',FIT:'流量测点',FB:'过滤器',TK:'罐',FM:'膜壳',VP:'自动阀门',VB:'手动阀门',VC:'调节阀',VR:'止回阀',VE:'排气阀'};
function linkedPipes(part,graph,detail){
 const ids=new Set([part.id]);
 // An instrument branch may inherit the main line's pressure requirement, never its DN.
 if(graph?.nodes.find(n=>n.id===part.id)?.kind==='instrument')for(const e of graph.connections.filter(e=>e.measurement&&e.to===part.id))ids.add(e.from);
 return detail.pipes.filter(p=>p.source&&p.owner!=='待确认'&&p.linkInfo&&(ids.has(p.linkInfo.from)||ids.has(p.linkInfo.to)));
}
export function partSpecification(part,base,graph,detail,values={}){
 const pipes=linkedPipes(part,graph,detail),specSources=[],issues=[];
 const unique=k=>[...new Set(pipes.map(p=>p[k]).filter(Boolean))];
 const sizes=unique('size'),pressures=unique('pressure'),materials=unique('material');
 const isValve=valveTypes.has(part.type),instrument=graph?.nodes.find(n=>n.id===part.id)?.kind==='instrument';
 let inherited=[];
 if(isValve){if(sizes.length===1)inherited.push(sizes[0]);else if(sizes.length>1)issues.push('相邻管径不同，阀门实际通径待确认');}
 if(isValve||instrument||part.id==='cipY'){
  if(pressures.length===1)inherited.push('承压要求'+pressures[0]);
  else if(pressures.length>1)issues.push('相邻压力等级不同，需核对压力分区与阀件额定等级');
  for(const p of pipes)specSources.push({pipeId:p.id,link:p.link,size:p.size,pressure:p.pressure,source:p.source});
 }
 if(isValve&&part.type==='VC')issues.push('调节阀需核对实际通径和物料/清洗两种工况，法兰DN不等于实际通径');
 if(instrument)issues.push('量程及仪表取压/安装接口待确认，不能照抄主管DN');
 if(part.id==='cipY')inherited.unshift('过滤精度1mm；滤篮卡口式');
 if(/^bag\d+$/.test(part.id)){const selected=coilModelSelection(values.F10),micron=selected.filterMicron;if(micron){inherited.unshift('滤袋精度'+micron+'μm（准则要求）');specSources.push({source:selected.source.filter,sourceSha256:selected.source.sha256,membraneModel:values.F10});if(filterPrecisionMatches(base.model,micron)===false)issues.push('所填滤袋精度不符合已选膜流道的准则范围，需核实，不视为选型通过');}}
 const explicit=base.model||'',model=[explicit,...inherited.filter(x=>!explicit.includes(x)),...(instrument?['量程/安装接口待确认']:part.type==='VC'?['实际通径待确认']:[])].filter(Boolean).join('；');
 return{model,material:base.material||((isValve||part.id==='cipY')&&materials.length===1?materials[0]:''),specSources,specIssues:issues,engineeringSelected:false};
}
export function actualProjectEntries(catalog,parts,graph,detail,review,values){
 const output=[],covered=new Set();
 for(const original of catalog){
  if(original.piping)continue;
  if(original.configuration==='excluded')continue;
  const selected=original.partIds.map(id=>parts.find(p=>p.id===id)).filter(Boolean);
  if(selected.length){
   const groups=new Map();for(const part of selected){const module=partModule(part);if(!module)throw Error('部件位号缺少有效工艺段，不能按模板行猜归属：'+part.id);const spec=partSpecification(part,original,graph,detail,values),key=JSON.stringify([module.code,spec.model,spec.material,original.brand]);if(!groups.has(key))groups.set(key,{module,spec,parts:[]});groups.get(key).parts.push(part);covered.add(part.id);}
   for(const [key,g]of groups){const quantity=original.quantityMode==='sum-cores'?g.parts.reduce((n,p)=>n+p.cores,0):g.parts.length;output.push({...original,key:groups.size===1?original.key:original.key+'-'+digest(key).slice(0,10),row:null,legacyRow:original.row,moduleCode:g.module.code,section:g.module.name,quantity,partIds:g.parts.map(p=>p.id),tags:g.parts.map(p=>p.tag),...g.spec,referenceMaterial:null,catalogReference:false});}
  }else if(original.inputDeclaration?.state==='配置'){
   // A declared additional part is retained as pending until there is drawing evidence.
   output.push({...original,row:null,legacyRow:original.row,section:original.section==='其他模块'?'其他已确认需求':original.section,referenceMaterial:null,catalogReference:false});
  }else if(original.key==='cost-61'&&/触摸|自动/.test(values.C20||''))output.push({...original,row:null,legacyRow:original.row,section:'电气与控制模块',name:'控制系统',quantity:null,configuration:'needs-design',quantityBasis:'项目明确选择控制方式；控制柜数量、配置及供货边界尚待确认',model:values.C20,referenceMaterial:null,catalogReference:false});
 }
 // New graph components are not limited by the old workbook's material rows.
 for(const p of parts.filter(p=>p.origin!=='piping'&&!covered.has(p.id))){const module=partModule(p);if(!module)throw Error('新增部件缺少工艺段：'+p.id);const base={model:'',material:''},spec=partSpecification(p,base,graph,detail,values);output.push({key:'part-'+p.id,row:null,section:module.name,moduleCode:module.code,name:fallbackNames[p.type]||p.name,unit:['TK','PK','FC','FM'].includes(p.type)?'台':'个',configuration:'design',quantity:1,quantityBasis:'本项目真实设计图元；未沿用模板行数量',partIds:[p.id],tags:[p.tag],quantityMode:'count-parts',...spec,brand:'',referenceMaterial:null,catalogReference:false,unitPrice:null,priceSource:'',amount:null});}
 output.push(...pipingSets(detail,parts,graph));
 return groupByProcessModule(output);
}
