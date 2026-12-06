// Source: process R&D guideline V2.0, printed pp.4-5 and 9 (PDF9-10,14).
// Reference conditions only; no brand/model, physical compatibility or procurement approval.
export const coilSelectionSource={sha256:'a324b6e9212f676fc0cb8aeb21bc3a2a18981dc946255932f4aeeb146898bed9',flow:'研发准则正文4–5页',filter:'研发准则正文9页'};
const channels=[
 {code:'V1',tokens:['V1'],mil:'31',f:[10,19],c:[12,22],micron:'5–10'},
 {code:'V2',tokens:['V2'],mil:'34',f:[11,20],c:[13,23],micron:'5–10'},
 {code:'V3/E3',tokens:['V3','E3'],mil:'46/47',f:[14,26],c:[16,29],micron:'25'},
 {code:'Y4',tokens:['Y4'],mil:'65',f:[17,32],c:[20,38],micron:'100'},
 {code:'Y5',tokens:['Y5'],mil:'80',f:[24,45],c:[29,55],micron:'180'}
];
export function coilHydraulicOptions(){return channels.flatMap(c=>['f','c'].map(form=>({channel:c.code,mil:c.mil,geometry:form==='f'?'8040F':'8040C/8038C',recommended:c[form][0],maximum:c[form][1],filterMicron:c.micron})));}
export function coilModelSelection(model=''){
 // Match the original Excel formula's explicit dash, underscore and ASCII-space
 // delimiters. Formatting controls or Unicode spaces cannot supply a channel.
 const text=String(model).toUpperCase(),tokens=text.split(/[-_ ]+/),matches=channels.filter(c=>c.tokens.some(t=>tokens.includes(t)));
 const channel=matches.length===1?matches[0]:null,flat=/8040F|BT8042|BT8035/.test(text),cylinder=/8040C|8038C/.test(text),form=flat===cylinder?null:flat?'f':'c';
 const flow=channel&&form?channel[form]:null;
 return {channel:channel?.code??null,mil:channel?.mil??null,form:form==='f'?'8040F（含准则指定ST系列）':form==='c'?'8040C/8038C':null,recommended:flow?.[0]??null,maximum:flow?.[1]??null,filterMicron:channel?.micron??null,source:coilSelectionSource,engineeringSelected:false};
}
// J46 is independently editable. The high-crossflow table supplies a proposal
// only for a matching hydraulic specification; it never changes the project model.
export function shellFlowRating(model, review={}) {
 const parsed=coilModelSelection(model);
 const geometry=parsed.form?.startsWith('8040F')?'8040F':parsed.form?'8040C/8038C':null;
 if((geometry&&review.selectionGeometry&&review.selectionGeometry!==geometry)||
    (parsed.channel&&review.selectionChannel&&review.selectionChannel!==parsed.channel))return null;
 if(parsed.recommended!==null)return parsed;
 if(String(model??'').trim()!=='8040'||review.selectionApplication!=='工业物料')return null;
 return coilHydraulicOptions().find(row=>row.geometry===review.selectionGeometry&&row.channel===review.selectionChannel)??null;
}
// Keep the same unit and interval parser for rule checks, the BOM and CAD.
function statedMicrons(model){
 return [...String(model??'').matchAll(/(?<![\d.])([+-]?\d+(?:\.\d+)?)(?:\s*[–~～-]\s*(\d+(?:\.\d+)?))?\s*(?:μm|µm|um|微米)/gi)];
}
export function feedFilterRating(model,required){
 const matches=statedMicrons(model);
 if(!matches.length)return {micron:required||null,declared:false};
 const values=new Set(matches.map(m=>Number(m[1])+(m[2]&&Number(m[2])!==Number(m[1])?'–'+Number(m[2]):'')));
 const micron=[...values][0];
 const uncertain=/待确认|待选|候选|参考|或|冲突|[<>≤≥±]|(?:\d|\.)\s*[/、]\s*\d/.test(String(model).split(/[；;，,]/).filter(s=>statedMicrons(s).length).join('；'));
 const compatible=filterPrecisionMatches(model,required||micron);
 return {micron:!uncertain&&values.size===1&&compatible===true?micron:null,declared:true};
}
// A required interval admits an explicitly stated precision inside its bounds.
// This only compares the documented micron requirement, not a vendor's rating.
export function filterPrecisionMatches(model,requirement){
 const allowed=String(requirement).match(/^(\d+(?:\.\d+)?)(?:\s*[–~～-]\s*(\d+(?:\.\d+)?))?$/);
 const stated=statedMicrons(model);
 if(!allowed||!stated.length)return null;
 const low=Number(allowed[1]),high=Number(allowed[2]??allowed[1]);
 return low>0&&high>=low&&stated.every(m=>{const a=Number(m[1]),b=Number(m[2]??m[1]);return Number.isFinite(a)&&Number.isFinite(b)&&a>0&&b>=a&&a>=low&&b<=high;});
}
// No dynamic-array/LET functions: ordinary Excel/WPS formulas recalculate after editing F39.
export function coilLoopFormula(reference){
 const text=`"-"&SUBSTITUTE(SUBSTITUTE(TRIM(${reference}),"_","-")," ","-")&"-"`,has=t=>`ISNUMBER(SEARCH("-${t}-",${text}))`;
 const group=channels.map(c=>c.tokens.length===1?has(c.tokens[0]):`OR(${c.tokens.map(has).join(',')})`),sum=group.map(x=>`IF(${x},1,0)`).join('+');
 const flat=`OR(ISNUMBER(SEARCH("8040F",${reference})),ISNUMBER(SEARCH("BT8042",${reference})),ISNUMBER(SEARCH("BT8035",${reference})))`,cylinder=`OR(ISNUMBER(SEARCH("8040C",${reference})),ISNUMBER(SEARCH("8038C",${reference})))`;
 const choose=form=>channels.reduceRight((tail,c,i)=>`IF(${group[i]},${c[form][0]},${tail})`,'""');
 return `IF(AND((${sum})=1,${flat}<>${cylinder}),IF(${flat},${choose('f')},${choose('c')}),"")`;
}

// Reference codes may size channels but cannot attest separation performance.
export function coilProductSpec(values,review){
 const product=String(review.sel_product||'').trim();
 const reference=String(values.F10||'').trim();
 if(product&&review.sel_manufacturerVersion?.trim()&&review.sel_basis?.trim()&&review.sel_materialConditions?.trim()&&(!reference||product.toUpperCase()===reference.toUpperCase()))return product;
 return '膜芯型号待确认';
}

// Compare a production duty with the published high-crossflow table. An exact
// recommended flow ranks a candidate; it does not identify the membrane chemistry.
import {seriesDuty} from './membrane-standard-design.mjs';
export function coilChannelDuty(values, review, industrialGraph = false, standardName = '') {
 const shape = coilModelSelection(values.F10);
 const geometry = shape.form?.startsWith('8040F') ? '8040F' : shape.form ? '8040C/8038C' : null;
 const family = String(values.F10 || '').match(/(?:^|[^0-9])(8040|8038)(?![0-9])/i)?.[1];
 const allowed = review.selectionApplication ? review.selectionApplication === '工业物料' : industrialGraph;
 const shells = Number(review.shellsA), pumpFlow = Number(review.pump3Flow);
 const grouped = Number(review.groupsA) === 1 && Number(review.groupsB) === 0 &&
  Number.isInteger(shells) && shells > 0 && shells === Number(review.shells) && pumpFlow > 0;
 const duty=seriesDuty(standardName,shells);
 const required=duty&&pumpFlow===duty.rated&&Number(review.loopFlowA)*shells===duty.required?duty.required:pumpFlow;
 const calculated = grouped ? required / shells : null;
 const stated = Number(review.loopFlowA) > 0 ? Number(review.loopFlowA) : null;
 const flow = stated ?? calculated;
 const conflict = (stated !== null && calculated !== null && Math.abs(stated - calculated) > 0.05) ||
  Boolean(geometry && review.selectionGeometry && geometry !== review.selectionGeometry) ||
  Boolean(shape.channel && review.selectionChannel && shape.channel !== review.selectionChannel);
 const options = coilHydraulicOptions().filter(c =>
  (!(review.selectionGeometry || geometry) || c.geometry === (review.selectionGeometry || geometry)) &&
  (!(review.selectionChannel || shape.channel) || c.channel === (review.selectionChannel || shape.channel)) &&
  !(family === '8038' && c.geometry === '8040F'));
 const multipleGroups = Number(review.groupsB)>0;
 const applicable = !multipleGroups && allowed && Boolean(family || geometry || review.selectionGeometry) && flow > 0 && !conflict &&
  review.sel_operationProfile !== '批次停机清洗无内循环';
 const candidates = applicable ? options.filter(c => flow >= c.recommended && flow <= c.maximum) : [];
 const exact = candidates.filter(c => Math.abs(flow - c.recommended) < 1e-8);
 return {family,flow,calculated,stated,conflict,applicable,candidates,exact,source:coilSelectionSource.flow};
}
export function coilDesignSpec(values, review, duty) {
 const selected = coilProductSpec(values, review);
 if (selected !== '膜芯型号待确认') return selected;
 const parts = [];
 if (duty.family) parts.push(duty.family);
 if (Number(values.F11) > 0) parts.push(Number(values.F11) + ' m²/支');
 if (duty.exact.length) {
  const describe = c => c.geometry + ' ' + (c.channel === 'V3/E3' ? 'V3（46 mil）或 E3（47 mil）' : c.channel+'（'+c.mil+' mil）');
  parts.push('水力候选 '+duty.exact.map(describe).join('、'));
 }
 if (parts.length) parts.push(duty.conflict ? '流道工况有冲突；厂家型号待确认' : '流道及厂家型号待确认');
 return parts.join('；') || selected;
}
