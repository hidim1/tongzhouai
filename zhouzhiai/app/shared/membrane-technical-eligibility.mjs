// Quantity acceptance permits a technical draft, never a quotation or engineering approval.
export function hasCurrentQuantityAcceptance(v){
 const a=v?.bomAudit?.quantityAcceptance;
 return Boolean(v?.mode==='live'&&v.status==='draft'&&v.rows?.length&&a?.at&&Number.isSafeInteger(a.revision)&&a.revision===(v.revision||0));
}
export function canCompileTechnicalDraft(v){return Boolean(v&&v.mode!=='demo'&&(v.status==='reviewed'||hasCurrentQuantityAcceptance(v)));}
