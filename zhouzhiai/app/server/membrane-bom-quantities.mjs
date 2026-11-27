import {invalidateBudget,versionChanged} from './preview-workflow.mjs';
export function validateManualQuantity(quantity){
 if(quantity!==null&&(typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<0||quantity>1e9||Math.abs(quantity*10-Math.round(quantity*10))>1e-6))throw Error('数量须为非负数，最多一位小数；留空表示待确认');
 return quantity;
}
export function quantityVersions(versions,auditId){return Object.fromEntries(versions.filter(v=>v.bomAudit?.auditId===auditId).map(v=>[v.bomAudit.viewId,{id:v.id,revision:v.revision||0,acceptance:v.bomAudit.quantityAcceptance||null,costWriteback:v.bomAudit.costWriteback||null,details:Object.fromEntries(v.rows.filter(r=>r.detailOverrides).map(r=>[r.bomSource.rowId,Object.fromEntries(Object.keys(r.detailOverrides).map(key=>[key,r[key]||'']))])),quantities:Object.fromEntries(v.rows.filter(r=>r.quantityOverride).map(r=>[r.bomSource.rowId,r.quantity]))}]));}
export function updateManualQuantity(version,{rowId,quantity,revision}){
 validateManualQuantity(quantity);
 if(!Number.isSafeInteger(revision)||revision!==(version.revision||0))throw Object.assign(Error('清单已在其他页面更新，请刷新后再修改'),{status:409});
 const row=version.rows.find(r=>r.bomSource?.rowId===rowId);if(!row)throw Error('部件不存在');
 const at=new Date().toISOString();
 row.quantityOverride={origin:'manual',originalQuantity:row.quantityOverride?row.quantityOverride.originalQuantity:row.quantity,history:[...(row.quantityOverride?.history||[]),{from:row.quantity,to:quantity,at}]};
 row.quantity=quantity;row.action=quantity===null?'待确认':quantity===0?'删除':'新增';row.reviewed=false;row.reviewedAt=null;row.reviewNote='人工调整数量；保留原图核对记录，不代表图纸或步骤一已同步修改';
 invalidateBudget(version,row);version.status='draft';versionChanged(version);return version;
}
