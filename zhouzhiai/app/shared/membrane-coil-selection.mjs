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
export function coilModelSelection(model=''){
 const text=String(model).trim().toUpperCase(),tokens=text.split(/[-_\s]+/),matches=channels.filter(c=>c.tokens.some(t=>tokens.includes(t)));
 const channel=matches.length===1?matches[0]:null,flat=/8040F|BT8042|BT8035/.test(text),cylinder=/8040C|8038C/.test(text),form=flat===cylinder?null:flat?'f':'c';
 const flow=channel&&form?channel[form]:null;
 return {channel:channel?.code??null,mil:channel?.mil??null,form:form==='f'?'8040F（含准则指定ST系列）':form==='c'?'8040C/8038C':null,recommended:flow?.[0]??null,maximum:flow?.[1]??null,filterMicron:channel?.micron??null,source:coilSelectionSource,engineeringSelected:false};
}
// A required interval admits an explicitly stated precision inside its bounds.
// This only compares the documented micron requirement, not a vendor's rating.
export function filterPrecisionMatches(model,requirement){
 const allowed=String(requirement).match(/^(\d+(?:\.\d+)?)(?:\s*[–~～-]\s*(\d+(?:\.\d+)?))?$/);
 const stated=[...String(model??'').matchAll(/(?<![\d.])([+-]?\d+(?:\.\d+)?)(?:\s*[–~～-]\s*(\d+(?:\.\d+)?))?\s*(?:μm|µm|um|微米)/gi)];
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
