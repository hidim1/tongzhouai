import {invalidateBudget,versionChanged} from './preview-workflow.mjs';
export function validateDetailChanges(changes){
 if(!changes||typeof changes!=='object'||Array.isArray(changes)||!Object.keys(changes).length||Object.keys(changes).some(k=>!['spec','material'].includes(k)))throw Error('只能修改规格型号和材质');
 return Object.fromEntries(Object.entries(changes).map(([key,value])=>{
  if(typeof value!=='string'||value.length>(key==='spec'?2000:200)||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))throw Error(key==='spec'?'规格型号须为不超过2000字的文本':'材质须为不超过200字的文本');
  return[key,value.trim()];
 }));
}
export function updateManualDetails(version,{rowId,changes,revision}){
 const values=validateDetailChanges(changes);
 if(!Number.isSafeInteger(revision)||revision!==(version.revision||0))throw Object.assign(Error('清单已在其他页面更新，请刷新后再修改'),{status:409});
 const row=version.rows.find(r=>r.bomSource?.rowId===rowId);if(!row)throw Error('部件不存在');
 const changed=Object.entries(values).filter(([key,value])=>(row[key]||'')!==value);if(!changed.length)return version;
 const at=new Date().toISOString();row.detailOverrides||={};
 for(const[key,value]of changed){const prior=row.detailOverrides[key],from=row[key]||'';row.detailOverrides[key]={origin:'manual',originalValue:prior?.originalValue??from,history:[...(prior?.history||[]),{from,to:value,at}]};row[key]=value;}
 row.reviewed=false;row.reviewedAt=null;row.reviewNote='人工调整清单规格或材质；保留原图核对记录，未修改图纸或工艺设计参数';
 invalidateBudget(version,row);version.status='draft';versionChanged(version);return version;
}
