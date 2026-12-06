import {worksheetCells} from './membrane-ledger-package.mjs';

export const countFormula = "IF(AND(COUNT('规模计算表'!F34)=1,'规模计算表'!F34>0,MOD('规模计算表'!F34,1)=0),'规模计算表'!F34,\"\")";
const decode = s => s.replaceAll('&apos;',"'").replaceAll('&quot;','"').replaceAll('&gt;','>');
const formula = body => decode(body?.match(/<f>([^<]*)<\/f>/)?.[1] || '');
function count(cell) {
  if (!cell || /<f\b/.test(cell.body) || /\bt="(?!n")/.test(cell.attributes)) return null;
  const n = Number(cell.body.match(/<v>([^<]+)<\/v>/)?.[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// Only evaluate our own quantity links from the final sheet. Never trust a
// saved formula result, a shared-string index, or a missing source as zero.
export async function cacheProjectQuantities(zip, paths) {
  const scale = paths.get('规模计算表'), cost = paths.get('成本核算表');
  if (!scale || !cost) return;
  const xml = await zip.file(scale).async('string'), cells = worksheetCells(xml);
  const shells = count(cells.get('J38')), cores = count(cells.get('J36'));
  const product = formula(cells.get('J39')?.body) === 'IF(COUNT(J38,J36)=2,J38*J36,"")';
  const total = product ? shells * cores : count(cells.get('J39'));
  const quantities = new Map([[countFormula,count(cells.get('F34'))],["'规模计算表'!J38",shells],["'规模计算表'!J39",total]]);
  function refresh(text, source) {
    return text.replace(/<c\b[^>]*\/>|<c\b([^>]*?)>([\s\S]*?)<\/c>/g,(raw,attrs,body)=>{
      const addr = attrs?.match(/\br="([^"]+)"/)?.[1], f = formula(body);
      if (source ? !(product && addr === 'J39') : !(/^D\d+$/.test(addr) && quantities.has(f))) return raw;
      const n = source ? total : quantities.get(f);
      const clean = body.replace(/<v\s*\/>|<v\b[^>]*>[\s\S]*?<\/v>/g,'');
      const value = Number.isSafeInteger(n) && n > 0 ? '<v>'+n+'</v>' : '';
      return '<c'+attrs.replace(/\s+t="[^"]*"/,'')+'>'+clean.replace('</f>','</f>'+value)+'</c>';
    });
  }
  zip.file(scale,refresh(xml,true));
  zip.file(cost,refresh(await zip.file(cost).async('string'),false));
}

import {flowFormulaValue} from './membrane-flow-formula.mjs';
import {expandSharedFormulas} from './membrane-shared-formulas.mjs';

// Evaluate the final, project-specific XML only. Keep the original formula,
// styles and shared formula groups. Unsupported expressions stay uncached.
export async function cacheDesignResults(zip,paths){
 const sheets=new Map(), workbook={getWorksheet:name=>sheets.get(name)};
 const unescape=s=>decode(s).replaceAll('&lt;','<').replaceAll('&amp;','&');
 const stringValue=s=>[...s.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>unescape(m[1])).join('');
 const strings=zip.file('xl/sharedStrings.xml')?Array.from((await zip.file('xl/sharedStrings.xml').async('string')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g),m=>stringValue(m[1])):[];
 for(const [name,path] of paths){
  if(!['规模计算表','压力驱动膜开发建议书','电气功率表','成本核算表','运行成本分析'].includes(name))continue;
  const xml=await zip.file(path).async('string'),cells=worksheetCells(expandSharedFormulas(xml)),index=new Map();
  for(const [address,{attributes,body}] of cells){
   const f=body.match(/<f\b[^>]*>([\s\S]*?)<\/f>/),type=attributes.match(/\bt="([^"]+)"/)?.[1],raw=body.match(/<v>([^<]+)<\/v>/)?.[1];
   if(f){index.set(address,{address,formula:unescape(f[1]).replace(/("(?:[^"]|"")*"|'(?:[^']|'')*')|([\u3400-\u9fff]+)!/g,(all,quoted,name)=>quoted||"'"+name+"'!"),value:null});continue;}
   const value=type==='s'?strings[Number(raw)]:type==='inlineStr'?stringValue(body):
    (!type||type==='n')&&raw?.trim()&&Number.isFinite(Number(raw))?Number(raw):null;
   index.set(address,{address,value});
  }
  sheets.set(name,{name,path,xml,workbook,getCell:(a,col)=>{
   let letters='';
   for(let c=col;c>0;c=Math.floor((c-1)/26))letters=String.fromCharCode(65+(c-1)%26)+letters;
   const address=letters+String(a).toUpperCase();
   return index.get(address)||{address,value:null};
  }});
 }
 for(const sheet of sheets.values()){
  zip.file(sheet.path,sheet.xml.replace(/<c\b[^>]*\/>|<c\b([^>]*?)>([\s\S]*?)<\/c>/g,(raw,attrs,body)=>{
   if(!body||!/<f\b/.test(body))return raw;
   const address=attrs.match(/\br="([^"]+)"/)?.[1];
   const value=flowFormulaValue(sheet,address,true);
   if(value===null)return raw;
   const clean=body.replace(/<v\s*\/>|<v\b[^>]*>[\s\S]*?<\/v>/g,'');
   const isText=typeof value==='string';
   const encoded=String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
   return '<c'+attrs.replace(/\s+t="[^"]*"/,'')+(isText?' t="str"':'')+'>'+clean.replace(/<f\b[^>]*\/>|<\/f>/,f=>f+'<v>'+encoded+'</v>')+'</c>';
  }));
 }
}
