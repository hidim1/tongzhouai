import {SOURCE_BACKFILL_PROFILE} from './membrane-source-backfill-ledger.mjs';
import {countSources} from './membrane-bom-evidence.mjs';
import {parseEquipmentTag} from '../shared/membrane-process-modules.mjs';
import {eligibleSourceComponents} from './membrane-source-backfill-evidence.mjs';
export function sourceDrawingCount(ledger,view,entry,sourceIds){
 const base={quantity:null,tags:[],handles:[],duplicates:[],customerOwned:false,rangeInvalid:false};
 if(entry.quantityMode==='module-device-count'){
  const n=ledger.moduleDeviceCount,valid=Number.isSafeInteger(n)&&n>0&&entry.quantity===n&&entry.quantitySource?.key==='deviceCount'&&entry.quantitySource.value===n;
  return{...base,quantity:valid&&sourceIds.length===0?n:null,quantityBasis:'按已确认台数规则计算；不冒充CAD图元数量'};
 }
 const expected=entry.sourceEvidence?.sourceIds||[],actual=sourceIds.map(id=>view.components.find(c=>c.id===id));
 if(expected.length!==sourceIds.length||expected.some(id=>!sourceIds.includes(id))||actual.some(c=>!c))return base;
 const count=countSources(view,sourceIds);if(count.duplicates.length||count.customerOwned||count.mixedOwnership||count.rangeInvalid)return{...count,quantity:null};
 if(entry.quantityMode==='source-drawing-cores'){
  const chosen=Number(ledger.savedReviewInputs?.values?.cores),cores=actual.map(c=>c.cores??(Number.isSafeInteger(chosen)&&chosen>0?chosen:null));
  if(cores.some(n=>!Number.isSafeInteger(n)||n<=0)||actual.some(c=>!c.tags.every(t=>parseEquipmentTag(t)?.type==='FM')))return{...count,quantity:null};
  return{...count,quantity:actual.reduce((sum,c,i)=>sum+cores[i]*c.tags.length,0),graphicQuantity:count.quantity,quantityBasis:'逐膜壳明确/选用装芯数计算设计膜芯用量；非实装证明'};
 }
 return count;
}
export function verifySourceDrawingMapping(scale,view,answer){
 const ledger=scale.projectEquipment;if(ledger.profile!==SOURCE_BACKFILL_PROFILE)throw Error('资料回填核对类型不匹配');
 if(view.id!==ledger.sourceBackfill.viewId)throw Error('不能将其他图纸视图合并到已选规模计算书');
 const covered=new Set(ledger.entries.flatMap(e=>e.sourceEvidence?.sourceIds||[]));
 const omitted=eligibleSourceComponents(view).filter(c=>(c.tags.some(t=>/^[A-Z][1-9]/.test(t))||c.connectionProof&&c.connectionProof.owner!=='0')&&!covered.has(c.id));
 if(omitted.length)throw Error('原图存在未进入物料清单的我方部件，请重新回填，不能沿用漏项结果');
 const repairs=[],rows=scale.rows.map(row=>{
  const entry=ledger.entries.find(e=>e.key===row.id),mapping=answer.rows.find(a=>a.rowId===row.id);if(!entry||!mapping)throw Error('核对缺少实际物料条目');
  const ids=entry.quantityMode==='module-device-count'?[]:entry.sourceEvidence?.sourceIds||[],count=sourceDrawingCount(ledger,view,entry,ids),confirmed=count.quantity!==null&&entry.quantity!==null&&count.quantity===entry.quantity&&entry.configuration==='design';
  if(confirmed&&(mapping.certainty!=='direct'||JSON.stringify([...mapping.sourceIds].sort())!==JSON.stringify([...ids].sort())))repairs.push({rowId:row.id,reason:'按已绑定原图的真实图元、位号及明确数量规则独立回读；未猜数量',original:mapping,verified:{sourceIds:ids,quantity:count.quantity}});
  return{...row,ledgerKey:entry.key,configuration:entry.configuration,quantityMode:entry.quantityMode,quantity:confirmed?count.quantity:null,tags:count.tags,sourceIds:ids,certainty:confirmed?'direct':'missing',status:confirmed?'identified':'pending',reason:entry.quantityBasis,issues:confirmed?[]:['图示范围、位号重复、装芯或数量依据待确认；不填零或猜数量'],designQuantity:true,actualInstallationConfirmed:false};
 });
 return{viewId:view.id,title:view.title,frameRef:view.frameRef,summary:'按上传原图及明确规则核对部件与数量；规格和厂家适用性独立待确认。',rows,unmapped:[],issues:answer.issues||[],mappingRepairs:repairs,projectEquipment:ledger,purchaseApproved:false,customerOwned:view.components.filter(c=>c.tags.some(t=>parseEquipmentTag(t)?.owner==='customer'))};
}
