import {moduleFields,moduleConditions,pressureResults} from '../shared/membrane-step-one.mjs';
import {catalog} from '../shared/membrane-step-one-catalog.mjs';

// Pass the existing saved field definitions and units, rather than asking the
// writer to reconstruct units from a numeric summary or an equipment name.
export function technicalProjectContext(project,version){
 if(version.bomAudit?.networkContext)return version.bomAudit.networkContext;
 const draft=project.stepOne?.draft,id=version.bomAudit?.projectEquipment?.nodeId;
 const node=draft?.processRoutes?.nodes?.find(n=>n.id===id);
 if(!node)return null;
 const scoped=moduleConditions(node,draft.values,draft.notes),values={...draft.values,...node.values,...scoped.values};
 const fields=new Map([...catalog.schema.fields,...moduleFields(node.type)].map(f=>[f.cell,f]));
 const keys=['C10','C11','C12','concentrationFactor','C15','F7','F10','F11','F12','F13','F14','deviceCount','designCapacity','C7','rawTankCount','C8','C9','C20','C24','C25','C26','C27','C28','F19','F20','F21','F22','F23','F24','F25','F26','F27','F28'];
 const inputs=keys.filter(key=>typeof values[key]==='string'&&values[key].trim()).map(key=>{
  const f=fields.get(key);return{key,label:f?.label||key,value:values[key],unit:f?.unit||'',note:scoped.notes[key]||node.notes?.[key]||draft.notes?.[key]||'',source:'本项目已保存步骤一字段及系统字段单位'};
 });
 const p=pressureResults(node.values),computed=['卷式纳滤','卷式反渗透'].includes(node.type)?[
  ['回收率链透析液总体积',p.C16,'m³/批'],['回收率链浓缩液总量',p.C13,'m³/批'],['回收率链计算膜面积',p.F15,'m²'],
  ['浓缩倍率链透析液总体积',p.factorFiltrate,'m³/批'],['浓缩倍率链浓缩液总量',p.factorConcentrate,'m³/批'],['浓缩倍率链计算膜面积',p.factorArea,'m²'],
 ].filter(([,value])=>value!==null).map(([label,value,unit])=>({label,value,unit,source:'步骤一现有独立计算公式'})):[];
 const review=node.review?.values||{};
 if(review.loopGroups)inputs.push({key:'loopGroups',label:'内循环组数',value:review.loopGroups,unit:'组'});
 const equipment=version.bomAudit?.projectEquipment;
 const interfaces=(equipment?.piping?.interfaces||[]).map(i=>({
  id:i.id,location:i.endpointInfo?.label,equipment:i.equipment,direction:i.direction,owner:i.owner,
  connection:i.connectionType,size:i.pipe?.size,pressure:i.pipe?.pressure,material:i.pipe?.material,source:i.source
 }));
 return{interfaces,selectionNotes:equipment?.dutySelection?.notes||[],nodeId:node.id,moduleType:node.type,sourceRevision:project.stepOne.revision,designBasis:node.review?.values?.designBasis||null,inputs,computed,
  processDescription:node.values.processRequirement||'',sourceStatement:draft.values.B31||'',
  interpretation:'已给出的字段值及单位应准确沿用。软件测试/待厂家确认的适用性与单位是否已知分别表述；不将已知单位反复写为待确认。回收率与浓缩倍率两计算链独立，不自行转换或绑定。数量采用以当前已采用清单为准，差异单列，不覆盖清单或步骤一。',engineeringApproved:false};
}
