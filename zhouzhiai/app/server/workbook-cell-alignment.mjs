import {readPart,tags,tagPrefix} from './office-package.mjs';
import {instructionText} from './assistant-task-contract.mjs';
import {imperativeBie} from './assistant-language.mjs';
const column=s=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
const location=s=>{const m=String(s).match(/^([A-Z]{1,3})([1-9]\d{0,6})$/);if(!m||column(m[1])>16384||Number(m[2])>1048576)throw Error('对齐单元格地址无效');return {col:column(m[1]),row:Number(m[2])};};
export function alignmentAuthorized(job,op,files=[]){
 const direction={left:'左对齐',right:'右对齐',center:'居中'}[op.horizontal];if(!direction||!Array.isArray(op.addresses)||!op.addresses.length||op.addresses.length>100||!op.addresses.every(a=>typeof a==='string'&&/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(a)))return false;
 let request=[job.message,...(job.guidance||[]).map(g=>g.message)].join('\n');
 for(const name of [...new Set(files.map(f=>f.name).filter(n=>typeof n==='string'&&n))].sort((a,b)=>b.length-a.length))request=request.replaceAll(name,'[FILE]');
 const text=instructionText(request);
 return text.split(/[，,。；;！!？?\n]/).some(c=>c.includes(direction)&&/(?:允许|同意|请|把|将|设为|设置|改为|改成|调整)/.test(c)&&!new RegExp('(?:不要|不用|无需|禁止|不得|不必|不需要|先不|暂不|不能|不允许|'+imperativeBie+')').test(c)&&!/(?:附件|原文|文件)(?:里|中|内)?(?:写着|要求|说)/.test(c)&&op.addresses.every(a=>new RegExp('(?:^|[^A-Za-z0-9])'+a+'(?![A-Za-z0-9])','i').test(c)));
}
export async function setWorkbookAlignment(zip,$,op){
 if(!['left','center','right'].includes(op.horizontal)||!Array.isArray(op.addresses)||!op.addresses.length||op.addresses.length>100||new Set(op.addresses).size!==op.addresses.length)throw Error('对齐修改范围无效');
 const styles=await readPart(zip,'xl/styles.xml'),xfs=tags(styles,'cellXfs');if(xfs.length!==1)throw Error('工作簿样式无法唯一核对');
 const originals=xfs.children().filter((_i,n)=>n.name?.split(':').at(-1)==='xf').toArray(),prepared=[];
 for(const address of op.addresses){
  const pos=location(address),c=tags($,'c').filter((_i,n)=>$(n).attr('r')===address);if(c.length!==1||!/^\d+$/.test(c.attr('s')||''))throw Error('所选单元格缺少可独立核对的原生样式');
  for(const n of tags($,'mergeCell').toArray()){const ends=String($(n).attr('ref')).replace(/\$/g,'').split(':');if(ends.length!==2)throw Error('合并范围无法核对');const [a,b]=ends.map(location);if(pos.col>=a.col&&pos.col<=b.col&&pos.row>=a.row&&pos.row<=b.row)throw Error('暂不调整合并单元格对齐');}
  const xf=originals[Number(c.attr('s'))];if(!xf)throw Error('原生样式引用无效');prepared.push({address,c,xf});
 }
 for(const {address,c,xf} of prepared){
  const clone=styles(xf).clone(),prefix=tagPrefix(xf);let align=clone.children().filter((_i,n)=>n.name?.split(':').at(-1)==='alignment');if(align.length>1)throw Error('原单元格对齐样式不唯一');if(!align.length){clone.append('<'+prefix+'alignment/>');align=clone.children().last();}
  align.attr('horizontal',op.horizontal);clone.attr('applyAlignment','1');const index=xfs.children().length;xfs.append(clone);c.attr('s',String(index));
 }
 xfs.attr('count',String(xfs.children().length));zip.file('xl/styles.xml',styles.xml());return prepared.map(({address})=>({sheet:op.sheet,address,alignment:op.horizontal}));
}
