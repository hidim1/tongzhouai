// Add a small, explicit input/control sheet without rewriting any original
// worksheet formatting, media, material references or independent process formula.
import {coilLoopFormula} from '../shared/membrane-coil-selection.mjs';
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const number=s=>typeof s==='string'&&s.trim()!==''&&Number.isFinite(Number(s))?Number(s):null;
const text=(cell,value)=>`<c r="${cell}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`;
const numeric=(cell,value)=>value===null?`<c r="${cell}"/>`:`<c r="${cell}"><v>${value}</v></c>`;
const formula=(cell,value)=>`<c r="${cell}"><f>${escape(value)}</f></c>`;
function patchFormula(xml,cell,value){
 let count=0;
 const out=xml.replace(new RegExp('(<c\\b[^>]*\\br="'+cell+'"[^>]*>)([\\s\\S]*?)(<\\/c>)'),(_,start,body,end)=>{
  if(!/<f(?:\s|>)/.test(body))throw Error('原表设计核对公式缺失');
  count++;return start+body.replace(/<f\b[^>]*>[\s\S]*?<\/f>/,`<f>${escape(value)}</f>`).replace(/<v\b[^>]*>[\s\S]*?<\/v>/g,'')+end;
 });
 if(count!==1)throw Error('原表设计核对位置不匹配');return out;
}
export async function addCoilBasisSheet(zip,paths,node,kind){
 if(paths.has('设计依据'))throw Error('原表已有设计依据页，请先核对模板版本');
 const name=kind==='scale'?'规模计算表':'压力驱动膜开发建议书',main=paths.get(name);
 if(!main)throw Error('原表工艺参数页不匹配');
 const ref=c=>`'${name}'!${c}`,basis=node?.review?.values?.designBasis||'',values=node?.values||{};
 const chosen=['浓缩倍率','回收率'].includes(basis)?basis:'';
 const factor=kind==='proposal'?formula('B3',ref('C41')):numeric('B3',number(values.concentrationFactor));
 const recovery=kind==='scale'?formula('B4',ref('C41')):numeric('B4',number(values.C12));
 const f=ref('C39'),w=ref('C44'),j=ref('F36'),t=ref('C40'),a=ref('F40');
 const area=`IF(B2="浓缩倍率",IF(AND(COUNT(${f},B3,${w},${j},${t})=5,${f}>=0,B3>=1,${w}>=0,${j}>0,${t}>0),(${f}-${f}/B3+${w})*1000/${j}/${t},""),IF(B2="回收率",IF(AND(COUNT(${f},B4,${j},${t})=4,${f}>=0,B4>=0,B4<=100,${j}>0,${t}>0),${f}*B4/100*1000/${j}/${t},""),""))`;
 const count=`IF(AND(COUNT(B5,${a})=2,B5>=0,${a}>0),B5/${a},"")`;
 let workbook=await zip.file('xl/workbook.xml').async('string'),rels=await zip.file('xl/_rels/workbook.xml.rels').async('string');
 const sheetId=Math.max(...[...workbook.matchAll(/\bsheetId="(\d+)"/g)].map(m=>Number(m[1])))+1;
 const rid='rId'+(Math.max(...[...rels.matchAll(/\bId="rId(\d+)"/g)].map(m=>Number(m[1])))+1);
 const file='xl/worksheets/sheet'+(Math.max(...Object.keys(zip.files).map(p=>Number(p.match(/^xl\/worksheets\/sheet(\d+)\.xml$/)?.[1]||0)))+1)+'.xml';
 const rows=[text('A1','卷式膜设计依据'),text('A2','本次设计依据')+text('B2',chosen),text('A3','浓缩倍率')+factor,text('A4','回收率（%）')+recovery,text('A5','本次所需膜面积（m²）')+formula('B5',area),text('A6','本次计算膜数量（支）')+formula('B6',count),text('A7','说明')+text('B7','两条计算链独立。本页只决定膜壳数量和富裕面积采用哪组结果。')];
 zip.file(file,`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:B7"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><cols><col min="1" max="1" width="34" customWidth="1"/><col min="2" max="2" width="84" customWidth="1"/></cols><sheetData>${rows.map((body,i)=>`<row r="${i+1}" ht="26" customHeight="1">${body}</row>`).join('')}</sheetData><dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="B2"><formula1>"浓缩倍率,回收率"</formula1></dataValidation></dataValidations><pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape"/></worksheet>`);
 workbook=workbook.replace('</sheets>',`<sheet name="设计依据" sheetId="${sheetId}" r:id="${rid}"/></sheets>`);
 rels=rels.replace('</Relationships>',`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${file.slice(3)}"/></Relationships>`);
 zip.file('xl/workbook.xml',workbook);zip.file('xl/_rels/workbook.xml.rels',rels);
 const types=await zip.file('[Content_Types].xml').async('string');zip.file('[Content_Types].xml',types.replace('</Types>','<Override PartName="/'+file+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'));
 if(kind==='scale'){
  let xml=await zip.file(main).async('string');
  xml=patchFormula(xml,'J37',`IF(AND(COUNT('设计依据'!B6,J36)=2,J36>0),ROUNDUP('设计依据'!B6/J36,0),"")`);
  xml=patchFormula(xml,'J41',`IF(COUNT(J40,'设计依据'!B5)=2,J40-'设计依据'!B5,"")`);
  zip.file(main,xml);
 }
}
// The flow-draft export retains the original sheet set. Keep the selected basis
// directly in the two existing checking formulas rather than adding a control sheet.
export async function addCoilBasisInline(zip,paths,node,kind){
 if(kind!=='scale')return;const main=paths.get('规模计算表');if(!main)throw Error('原表工艺参数页不匹配');
 const v=node?.values||{},basis=node?.review?.values?.designBasis,factor=number(v.concentrationFactor);
 const area=basis==='回收率'?'F44':basis==='浓缩倍率'&&factor!==null&&factor>=1?`IF(AND(COUNT(C39,C44,F36,C40)=4,C39>=0,C44>=0,F36>0,C40>0),(C39-C39/${factor}+C44)*1000/F36/C40,"")`:'""';
 let xml=await zip.file(main).async('string');xml=patchFormula(xml,'J37',`IF(AND(COUNT(${area},F40,J36)=3,F40>0,J36>0),ROUNDUP((${area})/F40/J36,0),"")`);xml=patchFormula(xml,'J41',`IF(COUNT(J40,${area})=2,J40-(${area}),"")`);
 // The template's {V1,V2,V3}->{12,12,16} omitted the model/form split and V2=13.
 xml=patchFormula(xml,'L46',coilLoopFormula('$F$39'));
 // Confirmed template defect: the row explicitly says average flux ×4 but omitted ×4.
 // Correct only the recognized original expression; leave every other formula untouched.
 const j49=xml.match(/<c\b[^>]*\br="J49"[^>]*>([\s\S]*?)<\/c>/)?.[1]?.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1];
 const labelCell=xml.match(/<c\b([^>]*\br="I49"[^>]*)>([\s\S]*?)<\/c>/);let label=labelCell?.[2]||'';
 if(labelCell?.[1]?.includes('t="s"')){const ss=zip.file('xl/sharedStrings.xml');if(ss){const items=[...(await ss.async('string')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)];label=items[Number(label.match(/<v>(\d+)<\/v>/)?.[1])]?.[1]||'';}}
 label=label.replace(/<[^>]+>/g,'').replace(/\s/g,'');
 if(/平均通量4倍/.test(label)&&['J40*F36/1000','F36*J40/1000'].includes(j49?.replace(/\$/g,'').replace(/\s/g,'')||''))xml=patchFormula(xml,'J49','J40*F36/1000*4');
 // The full feed requirement uses the experimental twofold flux times two.
 // This is explicit in the existing process case and engineering audit.
 const j48=xml.match(/<c\b[^>]*\br="J48"[^>]*>([\s\S]*?)<\/c>/)?.[1]?.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1];
 if(j48&&['J40*K48/1000','K48*J40/1000'].includes(j48.replace(/\$/g,'').replace(/\s/g,'')))xml=patchFormula(xml,'J48','IF(COUNT(J40,K48)=2,J40*K48/1000*2,"")');
 zip.file(main,xml);
}
