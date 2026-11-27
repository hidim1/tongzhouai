import {missingArrangementValues} from '../shared/membrane-case-workflow.mjs';
import {createHash} from 'node:crypto';
import {engineeringKey} from '../shared/membrane-step-one.mjs';
// The original file fingerprint excludes UI position/revision counters, but
// includes all engineering inputs, the template and current equipment rules.
export function projectDocumentFingerprint({kind,draft,templateHash,nodeId=null,originalSheetsOnly=true,ledger}){
 const selected=draft.processRoutes?.nodes?.find(n=>n.id===nodeId)||draft.processRoutes?.nodes?.[0];
 const derived=missingArrangementValues(selected);
 const arrangementVersion=Object.keys(derived).length?'|arrangement-v1|'+JSON.stringify(derived):'';
 const scaleFormulaVersion=kind==='scale' && originalSheetsOnly?'|simulation-balance-v2|recovery-balance-v2':'';
 return createHash('sha256').update(kind+'|original-v24-external-formula-warning-20261116|'+originalSheetsOnly+'|'+templateHash+'|'+(nodeId||'')+'|'+engineeringKey(draft)+'|'+(ledger?.commercialRevision||'')+'|'+(ledger?.id||'')+arrangementVersion+scaleFormulaVersion).digest('hex');
}
