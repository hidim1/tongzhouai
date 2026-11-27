import {readPart,tags} from './office-package.mjs';

// Some ExcelJS versions collapse cached zero and empty string to undefined.
// Preserve only explicit, typed package caches. No <v> means unknown.
export async function readFormulaCaches(zip){
 const wb=await readPart(zip,'xl/workbook.xml'),rels=await readPart(zip,'xl/_rels/workbook.xml.rels'),targets=new Map(),out=new Map();
 rels('Relationship').each((_i,n)=>{const e=rels(n);if(e.attr('TargetMode')!=='External')targets.set(e.attr('Id'),e.attr('Target'));});
 for(const n of tags(wb,'sheet').toArray()){
  const s=wb(n),target=targets.get(s.attr('r:id'));if(!target||target.includes('..')||target.startsWith('/')&&!target.startsWith('/xl/'))throw Error('工作表引用无效');
  const $=await readPart(zip,target.startsWith('/xl/')?target.slice(1):'xl/'+target),cells=new Map();
  for(const c of tags($,'c').toArray()){
   const e=$(c),f=tags($,'f',e),v=tags($,'v',e);if(f.length!==1||v.length!==1)continue;
   const type=e.attr('t')||'n',raw=v.text(),emptyString=type==='str'&&raw==='',numeric=type==='n'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(raw)&&Number.isFinite(Number(raw));
   cells.set(e.attr('r'),{formula:f.text(),emptyString,numeric,text:type==='str',value:numeric?Number(raw):type==='str'?raw:null});
  }
  out.set(s.attr('name'),cells);
 }
 return out;
}
