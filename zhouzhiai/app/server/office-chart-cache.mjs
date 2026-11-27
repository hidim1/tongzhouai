import {readPart,tags,tagPrefix} from './office-package.mjs';
const chartNamespace='http://schemas.openxmlformats.org/drawingml/2006/chart';
const local=n=>n.name?.split(':').at(-1);
const children=($,node,name)=>$(node).children().filter((_i,n)=>local(n)===name);
function namespace(node){const prefix=tagPrefix(node).slice(0,-1),attribute=prefix?'xmlns:'+prefix:'xmlns';for(let n=node;n;n=n.parent)if(n.attribs?.[attribute])return n.attribs[attribute];return '';}
const refs=$=>$('*').filter((_i,n)=>['numRef','strRef'].includes(local(n))&&namespace(n)===chartNamespace).toArray();
// Quotes and $ may differ after recalculation; spaces inside sheet names must
// remain significant ("A B" and "AB" are different worksheets).
function referenceKey(value){
 const text=String(value||'').trim().replace(/^=/,''),match=/^(?:'((?:[^']|'')+)'|([^!']+))!(.+)$/.exec(text);
 if(!match)return JSON.stringify(['exact',text]);
 const sheet=(match[1]?.replace(/''/g,"'")??match[2]).toLowerCase(),range=match[3];
 return JSON.stringify([sheet,/^\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?$/i.test(range)?range.replace(/\$/g,'').toUpperCase():range]);
}
const failed=()=>Error('图表计算结果无法核对，暂未交付');
function cacheSignature($,cache){return JSON.stringify({count:children($,cache,'ptCount').attr('val'),points:tags($,'pt',$(cache)).toArray().map(n=>[$(n).attr('idx'),children($,n,'v').text()])});}

export async function refreshWorkbookChartCaches(zip,recalculated){
 const caches=new Map();
 for(const name of Object.keys(recalculated.files).filter(p=>/^xl\/charts\/chart\d+\.xml$/.test(p))){
  const $=await readPart(recalculated,name);
  for(const ref of refs($)){
   const kind=local(ref),cache=children($,ref,kind==='numRef'?'numCache':'strCache').first(),formula=children($,ref,'f').text();if(!formula||!cache.length)continue;
   const nodes=[cache[0],...cache.find('*').toArray()];if(nodes.some(n=>namespace(n)!==chartNamespace))throw failed();
   const key=kind+'\0'+referenceKey(formula),signature=cacheSignature($,cache[0]),prior=caches.get(key);if(prior&&prior.signature!==signature)throw failed();
   caches.set(key,{$,cache,signature});
  }
 }
 let refreshed=0;
 for(const name of Object.keys(zip.files).filter(p=>/^xl\/charts\/chart\d+\.xml$/.test(p))){
  const $=await readPart(zip,name);
  for(const ref of refs($)){
   const kind=local(ref),formula=children($,ref,'f').text(),record=caches.get(kind+'\0'+referenceKey(formula));if(!formula||!record)throw failed();
   const clone=record.cache.clone(),prefix=tagPrefix(ref);
   for(const node of [clone[0],...clone.find('*').toArray()]){
    node.name=prefix+local(node);for(const key of Object.keys(node.attribs||{}))if(key==='xmlns'||key.startsWith('xmlns:'))delete node.attribs[key];
   }
   children($,ref,'numCache').remove();children($,ref,'strCache').remove();$(ref).append(record.$.xml(clone));refreshed++;
  }
  zip.file(name,$.xml(),{createFolders:false});
 }
 return {refreshedChartReferences:refreshed};
}
