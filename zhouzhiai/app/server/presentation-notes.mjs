import path from 'node:path';
import {readPart,tags} from './office-package.mjs';
import {replaceInRuns} from './office-edit.mjs';

async function notesBody(zip,slidePart){
 const rel=path.posix.dirname(slidePart)+'/_rels/'+path.posix.basename(slidePart)+'.rels';
 if(!zip.file(rel))return null;
 const r=await readPart(zip,rel),links=tags(r,'Relationship').toArray().filter(n=>/\/notesSlide$/.test(r(n).attr('Type')||''));
 if(!links.length)return null;if(links.length!==1)throw Error('演讲者备注关系不唯一，无法安全处理');
 const link=r(links[0]),mode=link.attr('TargetMode'),target=link.attr('Target');
 if(mode&&mode!=='Internal'||typeof target!=='string'||!target)throw Error('不能读取外部或无效的演讲者备注');
 const part=target.startsWith('/')?target.slice(1):path.posix.normalize(path.posix.join(path.posix.dirname(slidePart),target));
 if(!/^ppt\/notesSlides\/[a-zA-Z0-9_-]+\.xml$/.test(part)||!zip.file(part))throw Error('演讲者备注不属于当前原件的备注范围');
 const $=await readPart(zip,part),bodies=tags($,'sp').toArray().filter(n=>tags($,'ph',$(n)).toArray().some(ph=>$(ph).attr('type')==='body'));
 if(bodies.length!==1)return{part,$,blocks:[]};
 return{part,$,blocks:tags($,'p',$(bodies[0])).toArray()};
}
export async function inspectSlideNotes(zip,slidePart){
 const value=await notesBody(zip,slidePart);if(!value)return{available:false,editable:false,blocks:[]};
 return{available:true,editable:value.blocks.length>0,blocks:value.blocks.map((p,i)=>({id:'note:'+i,text:tags(value.$,'t',value.$(p)).toArray().map(t=>value.$(t).text()).join('')}))};
}
export async function replaceSlideNotesText(zip,slidePart,op){
 const value=await notesBody(zip,slidePart);
 if(!value||!/^note:\d+$/.test(op.blockId||''))throw Error('没有可安全编辑的原演讲者备注正文，请先读取该页备注结构');
 const paragraph=value.blocks[Number(op.blockId.slice(5))],{$}=value;
 if(!paragraph)throw Error('演讲者备注段落不存在');
 if(typeof op.find!=='string'||!op.find||op.find.length>12000||typeof op.text!=='string'||op.text.length>12000||/[\r\n]/.test(op.text))throw Error('备注替换须提供实际唯一原文和单段替换文字，不超过12000字');
 if(tags($,'fld',$(paragraph)).length)throw Error('此备注段落含动态字段，不能自动替换');
 const runs=tags($,'t',$(paragraph)).toArray(),text=runs.map(n=>$(n).text()).join('');
 if(text.split(op.find).length-1!==1)throw Error('所选备注段落中的替换原文不存在或不唯一');
 replaceInRuns($,runs,op.find,op.text);zip.file(value.part,$.xml());
 return{part:value.part,blockId:op.blockId};
}
