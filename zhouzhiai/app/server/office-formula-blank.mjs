// Prove only bounded blank branches from planned cells, never from saved caches.
// Unsupported conditions and cycles remain unknown and cannot authorize a blank.
import {formulaProvesText} from './office-formula-text.mjs';
const ref='\\$?[A-Z]{1,3}\\$?[1-9]\\d*',address=s=>s.replace(/\$/g,'').toUpperCase();
function args(text){
 const out=[];let depth=0,quoted=false,start=0;
 for(let i=0;i<text.length;i++){
  if(text[i]==='"'){if(quoted&&text[i+1]==='"'){i++;continue;}quoted=!quoted;}
  if(quoted)continue;
  if(text[i]==='(')depth++;else if(text[i]===')'){if(--depth<0)return null;}
  else if(text[i]===','&&depth===0){out.push(text.slice(start,i).trim());start=i+1;}
 }
 if(depth||quoted)return null;out.push(text.slice(start).trim());return out;
}
export function formulaProvesBlank(formula,planned,seen=new Set()){
 if(typeof formula!=='string'||formula.length>8192||seen.size>=32||seen.has(formula))return false;seen=new Set(seen).add(formula);
 const match=formula.match(/^IF\s*\(([\s\S]*)\)$/i),parts=match&&args(match[1]);if(parts?.length!==3)return false;
 const [condition,yes,no]=parts,blank=v=>v===null||v===undefined||v==='';
 // Status-gated amounts commonly use IF(J9="已确认",C9*G9,"").
 // Only literal planned text proves which branch is selected; saved results,
 // formula dependencies and missing references cannot authorize a blank.
 const textEqual=condition.match(new RegExp(`^(${ref})\\s*=\\s*("(?:[^"]|"")*")$`,'i'));
 if(textEqual){
  const key=address(textEqual[1]),value=planned.get(key);
  if(planned.has(key)&&typeof value==='string'){
   const literal=textEqual[2].slice(1,-1).replace(/""/g,'"');
   if((value.toUpperCase()===literal.toUpperCase()?yes:no)==='""')return true;
  }
 }
 const isEmpty=raw=>{
  const key=address(raw);if(!planned.has(key))return undefined;const value=planned.get(key);
  return value?.formula?(formulaProvesBlank(value.formula,planned,seen)?true:undefined):blank(value);
 };
 const isNumber=raw=>{
  const key=address(raw);if(!planned.has(key))return undefined;const value=planned.get(key);
  if(value?.formula)return formulaProvesBlank(value.formula,planned,seen)||formulaProvesText(value.formula,planned,seen)!==undefined?false:undefined;
  if(value===null||value===undefined||['string','boolean'].includes(typeof value))return false;
  if(typeof value==='number'&&Number.isFinite(value)||value instanceof Date&&Number.isFinite(+value))return true;
  return undefined;
 };
 const old=condition.match(new RegExp(`^(${ref})\\s*=\\s*""$`,'i'));
 if(yes==='""'){
  if(old&&isEmpty(old[1])===true)return true;
  const or=condition.match(/^OR\s*\(([\s\S]*)\)$/i),terms=or&&args(or[1]);
  if(terms?.length){
   const values=terms.map(term=>{
    const empty=term.match(new RegExp(`^(${ref})\\s*=\\s*""$`,'i'));if(empty)return isEmpty(empty[1]);
    const zero=term.match(new RegExp(`^(${ref})\\s*=\\s*0$`,'i'));if(!zero)return undefined;
    const key=address(zero[1]);if(!planned.has(key))return undefined;const value=planned.get(key);
    // A literal empty cell compares equal to zero in Excel. Formula results,
    // text, errors and unknown references cannot be inferred from a cache.
    return value===null||value===undefined?true:typeof value==='number'&&Number.isFinite(value)?value===0:undefined;
   });
   // Excel boolean functions can propagate errors. An unknown reference is
   // not a harmless false operand, even when another operand is true.
   if(values.every(v=>typeof v==='boolean')&&values.includes(true))return true;
  }
 }
 if(no!=='""')return false;
 const direct=condition.match(new RegExp(`^ISNUMBER\\s*\\(\\s*(${ref})\\s*\\)$`,'i'));
 if(direct)return isNumber(direct[1])===false;
 const and=condition.match(/^AND\s*\(([\s\S]*)\)$/i),terms=and&&args(and[1]);if(!terms?.length)return false;
 const predicates=[];
 for(const term of terms){
  const number=term.match(new RegExp(`^ISNUMBER\\s*\\(\\s*(${ref})\\s*\\)$`,'i'));
  if(number){
   predicates.push(isNumber(number[1]));continue;
  }
  const equal=term.match(new RegExp(`^(${ref})\\s*=\\s*(${ref})$`,'i'));if(!equal)return false;
  const a=planned.get(address(equal[1])),b=planned.get(address(equal[2]));
  // Excel comparison coercions outside literal number/text pairs stay unknown.
  predicates.push(typeof a===typeof b&&['string','number'].includes(typeof a)?(typeof a==='string'?a.toUpperCase()===b.toUpperCase():a===b):undefined);
 }
 return predicates.every(v=>typeof v==='boolean')&&predicates.includes(false);
}
