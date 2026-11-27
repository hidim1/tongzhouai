// Authorize only an exact nonempty literal selected by a known planned text
// comparison. Saved caches never establish the condition or expected result.
function parts(text){
 const out=[];let depth=0,quoted=false,start=0;
 for(let i=0;i<text.length;i++){
  if(text[i]==='"'){if(quoted&&text[i+1]==='"'){i++;continue;}quoted=!quoted;}
  if(quoted)continue;
  if(text[i]==='(')depth++;else if(text[i]===')'){if(--depth<0)return null;}
  else if(text[i]===','&&depth===0){out.push(text.slice(start,i).trim());start=i+1;}
 }
 if(depth||quoted)return null;out.push(text.slice(start).trim());return out;
}
export function formulaProvesText(formula,planned,seen=new Set()){
 if(typeof formula!=='string'||formula.length>8192||seen.size>=32||seen.has(formula))return undefined;seen=new Set(seen).add(formula);
 const literal='"(?:[^"]|"")*"';
 const decode=s=>s.slice(1,-1).replace(/""/g,'"');
 const direct=formula.match(/^\$?[A-Z]{1,3}\$?[1-9]\d*$/i);
 if(direct){
  const key=formula.replace(/\$/g,'').toUpperCase();if(!planned.has(key))return undefined;
  const value=planned.get(key);
  if(typeof value==='string')return value===''?undefined:value;
  if(value&&typeof value==='object'&&typeof value.formula==='string')return formulaProvesText(value.formula,planned,seen);
  return undefined;
 }
 const match=formula.match(/^IF\s*\(([\s\S]*)\)$/i),args=match&&parts(match[1]);if(args?.length!==3)return undefined;
 const [condition,yes,no]=args,ref='\\$?[A-Z]{1,3}\\$?[1-9]\\d*';let known;
 const number=condition.match(new RegExp('^ISNUMBER\\s*\\(\\s*('+ref+')\\s*\\)$','i'));
 if(number){
  const key=number[1].replace(/\$/g,'').toUpperCase();if(!planned.has(key))return undefined;const value=planned.get(key);
  if(value&&typeof value==='object'&&typeof value.formula==='string'){
   // A proven nonempty text dependency is not a number. Unknown arithmetic,
   // cycles, absent cells and stored caches never establish this condition.
   if(formulaProvesText(value.formula,planned,seen)===undefined)return undefined;known=false;
  }else if(value===null||value===undefined||['string','boolean'].includes(typeof value))known=false;
  else if(typeof value==='number'&&Number.isFinite(value)||value instanceof Date&&Number.isFinite(+value))known=true;
  else return undefined;
 }else{
  const equal=condition.match(new RegExp('^('+ref+')\\s*=\\s*('+literal+')$','i'));if(!equal)return undefined;
  const key=equal[1].replace(/\$/g,'').toUpperCase();if(!planned.has(key)||typeof planned.get(key)!=='string')return undefined;
  known=planned.get(key).toUpperCase()===decode(equal[2]).toUpperCase();
 }
 const selected=(known?yes:no).trim();
 if(!/^"(?:[^"]|"")*"$/.test(selected))return undefined;
 const value=decode(selected);return value===''?undefined:value;
}
