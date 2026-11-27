import {readPart,tags} from './office-package.mjs';
import {replaceInRuns} from './office-edit.mjs';
const children=($,n,name)=>$(n).children().filter((_i,c)=>c.name?.split(':').at(-1)===name).toArray();
const text=($,n)=>tags($,'t',$(n)).toArray().map(t=>$(t).text()).join('');
function tableOf($,frame){
 const tables=tags($,'tbl',$(frame));if(tables.length!==1)return null;
 const rows=children($,tables[0],'tr'),cells=rows.map(r=>children($,r,'tc'));
 return {table:tables[0],rows,cells};
}
export function inspectSlideTable($,frame){
 const info=tableOf($,frame);if(!info)return {};
 const {cells}=info,columns=cells[0]?.length||0;
 const bounded=cells.length>0&&cells.length<=100&&columns>0&&columns<=20&&cells.every(r=>r.length===columns);
 const merged=cells.flat().some(c=>['gridSpan','rowSpan','hMerge','vMerge'].some(a=>$(c).attr(a)!==undefined));
 const grouped=$(frame).parents().toArray().some(n=>n.name?.split(':').at(-1)==='grpSp');
 const simple=bounded&&cells.flat().every(c=>tags($,'p',$(c)).length===1&&!['fld','br','tab','hlinkClick','hlinkMouseOver'].some(tag=>tags($,tag,$(c)).length));
 return {table:{rowCount:cells.length,columnCount:columns,editable:bounded&&!merged&&!grouped&&simple,...(bounded?{rows:cells.map(row=>row.map(c=>text($,c)))}:{}),note:'行列索引从0开始，包含表头。仅支持未合并、单段普通文字单元格；必须同时给出完整原文字，不按重复词猜位置。'}};
}
export async function setSlideTableCells(zip,part,op){
 const $=await readPart(zip,part),frames=tags($,'graphicFrame').filter((_i,n)=>tags($,'cNvPr',$(n)).first().attr('id')===op.elementId);
 if(frames.length!==1||!inspectSlideTable($,frames[0]).table?.editable)throw Error('表格元素无效或含合并、分组、字段或多段等不支持对象');
 if(!Array.isArray(op.cells)||op.cells.length<1||op.cells.length>100)throw Error('表格修改范围无效');
 const {cells}=tableOf($,frames[0]),seen=new Set(),prepared=[];
 for(const cell of op.cells){
  const key=cell.rowIndex+':'+cell.columnIndex;
  if(!Number.isSafeInteger(cell.rowIndex)||!Number.isSafeInteger(cell.columnIndex)||cell.rowIndex<0||cell.columnIndex<0||!cells[cell.rowIndex]?.[cell.columnIndex]||seen.has(key)||typeof cell.find!=='string'||!cell.find||typeof cell.text!=='string'||cell.text.length>4000||/[\r\n]/.test(cell.text))throw Error('表格行列、原文字或替换文字无效');
  seen.add(key);const node=cells[cell.rowIndex][cell.columnIndex],before=text($,node);if(before!==cell.find)throw Error('指定单元格原文字不一致，请重新核对原件');
  prepared.push({cell,node,before});
 }
 for(const {cell,node} of prepared){const runs=tags($,'t',$(node)).toArray();if(!runs.length||!replaceInRuns($,runs,cell.find,cell.text)||text($,node)!==cell.text)throw Error('表格文字未能完整替换，未发布成果');}
 zip.file(part,$.xml());return {changedCells:prepared.map(({cell,before})=>({rowIndex:cell.rowIndex,columnIndex:cell.columnIndex,before,after:cell.text}))};
}
