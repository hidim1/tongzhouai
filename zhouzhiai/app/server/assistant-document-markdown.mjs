import {parseMarkdown} from '../shared/markdown.mjs';
// Empty underscore fields separated only by punctuation are form placeholders,
// not emphasis around punctuation. Keep ordinary Markdown and shared chat intact.
export function parseDocumentMarkdown(value){
 const original=String(value||''),protectedRanges=[];
 const protect=node=>{if(['code','inlineCode','html','link','image','definition'].includes(node.type)){if(node.position)protectedRanges.push([node.position.start.offset,node.position.end.offset]);return;}for(const child of node.children||[])protect(child);};protect(parseMarkdown(original));
 // Long underscore fields following labels are literal even when another label
 // or parenthesized duration appears between them. Otherwise Markdown treats
 // the pair as emphasis and silently eats the writable fields.
 let prefix='\uE000ZHOUZHI_FIELD_';while(original.includes(prefix))prefix+='\uE000';const fields=[],standaloneLabelLines=new Set();let lineOffset=0,lastContent='';
 for(const line of original.split('\n')){if(/^\s*_{4,}\s*$/.test(line)&&/[:：](?:\*{1,2})?\s*$/.test(lastContent))standaloneLabelLines.add(lineOffset);else if(line.trim())lastContent=line;lineOffset+=line.length+1;}
 const source=original.replace(/_{4,}/g,(run,offset)=>{
  const before=original[offset-1]||'',after=original[offset+run.length]||'',lineStart=original.lastIndexOf('\n',offset-1)+1,line=original.slice(lineStart,offset),lineEnd=original.indexOf('\n',offset),tail=original.slice(offset+run.length,lineEnd<0?original.length:lineEnd);
  let labelContext=/[:：]/u.test(line);
  if(!labelContext&&!line.trim()&&!tail.trim())labelContext=standaloneLabelLines.has(lineStart);
  // Long, otherwise empty runs are writing space even on a continuation line.
  // Keep real emphasis beside letters and protected code/link content intact.
  if(!(labelContext||run.length>=8)||/[_\\\p{L}\p{N}]/u.test(before)||/[_\p{L}\p{N}]/u.test(after)||protectedRanges.some(([start,end])=>offset>=start&&offset<end))return run;
  const token=prefix+fields.length+'\uE001';fields.push({token,run});return token;
 }),tree=parseMarkdown(source);
 function walk(parent){
  if(['code','inlineCode','html','link','image','definition'].includes(parent.type)||!parent.children)return;
  parent.children=parent.children.map(node=>{
   if(['strong','emphasis'].includes(node.type)&&Number.isSafeInteger(node.position?.start?.offset)&&Number.isSafeInteger(node.position?.end?.offset)){
    const raw=source.slice(node.position.start.offset,node.position.end.offset);
    if(/^_{3,}(?:[、，,；;：:\/|\s]+_{3,})+$/u.test(raw))return {type:'text',value:raw,position:node.position};
   }
   walk(node);return node;
  });
 }
 walk(tree);
 const tokenPattern=new RegExp(prefix+'(\\d+)\uE001','g');
 const blankInventory=node=>{
  if(['html','definition'].includes(node.type))return [];
  const text=typeof node.value==='string'?node.value:node.type==='image'?node.alt||'':'';
  const own=[...(text.match(/_{4,}/g)||[]).map(run=>run.length),...Array.from(text.matchAll(tokenPattern),match=>fields[Number(match[1])].run.length)];
  return [...own,...(node.children||[]).flatMap(blankInventory)];
 };
 // Captured before restoration: a renderer/restorer losing a marker cannot
 // erase the independently expected field lengths from saved-package checks.
 for(const block of tree.children)block.data={...block.data,expectedBlankRuns:blankInventory(block)};
 const restore=node=>{if(typeof node.value==='string')node.value=node.value.replace(tokenPattern,(_token,index)=>fields[Number(index)].run);for(const child of node.children||[])restore(child);};restore(tree);return tree;
}
