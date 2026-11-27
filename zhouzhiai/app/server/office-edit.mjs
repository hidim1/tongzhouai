// Focused OOXML edits keep unrelated media, themes, comments and native objects.
import fs from 'node:fs';import path from 'node:path';
import {officePackage,readPart,presentationParts,tags,tagPrefix} from './office-package.mjs';
import {wordInlineStyle,changedWordText} from './office-inline-format.mjs';
function wordTextRanges($,base){
 const nodes=$(base).find('*').toArray();let fieldDepth=0,offset=0;const textRanges=[];
 for(const n of nodes){const kind=n.name?.split(':').at(-1);
  if(kind==='fldSimple'||kind==='oMath'||kind==='oMathPara')textRanges.push({start:offset,end:offset,blocked:true});
  if(kind==='fldChar'){const type=$(n).attr(tagPrefix(n)+'fldCharType');if(type==='begin'){textRanges.push({start:offset,end:offset,blocked:true});fieldDepth++;}else if(type==='end')fieldDepth=Math.max(0,fieldDepth-1);}
  if(kind!=='t')continue;const text=$(n).text(),blocked=fieldDepth>0||$(n).parents().toArray().some(p=>['fldSimple','oMath','oMathPara'].includes(p.name?.split(':').at(-1)));textRanges.push({start:offset,end:offset+text.length,blocked,...wordInlineStyle($,n)});offset+=text.length;
 }
 return{text:tags($,'t',$(base)).toArray().map(n=>$(n).text()).join(''),textRanges};
}
export function editableWordStyledSegments($,base){
 const {text,textRanges}=wordTextRanges($,base),segments=[];let start=null,end=null,key=null,style=null;
 const flush=()=>{if(start!==null&&end>start)segments.push({text:text.slice(start,end),...style});start=end=key=style=null;};
 for(const range of textRanges){if(range.blocked){flush();continue;}if(range.end===range.start)continue;if(start!==null&&key!==range.key)flush();if(start===null){start=range.start;key=range.key;style=range.style;}end=range.end;}flush();return segments;
}
export const editableWordTextSegments=($,base)=>editableWordStyledSegments($,base).map(s=>s.text);
export function hasMixedWordTextFormatting($,base){return new Set(wordTextRanges($,base).textRanges.filter(r=>!r.blocked&&r.end>r.start).map(r=>r.key)).size>1;}
export function assertWordTextFormatting($,base,find,replacement){
 if(find===replacement)return;
 const {text,textRanges}=wordTextRanges($,base),at=text.indexOf(find),change=changedWordText(find,replacement),start=at+change.offset,end=start+change.find.length;
 if(start>=0&&new Set(textRanges.filter(r=>!r.blocked&&r.start<end&&r.end>start).map(r=>r.key)).size>1)throw Error('替换范围包含不同文字格式，不能把局部格式扩展或抹掉。请读取结构中的styledTextSegments，按同一格式的唯一片段分别修改；原件保持不变');
}
export function assertEditableTextRange($,base,find){
 const {text,textRanges}=wordTextRanges($,base),start=text.indexOf(find),end=start+find.length;
 if(start>=0&&textRanges.some(r=>r.blocked&&(r.start===r.end?start<r.start&&end>r.start:r.start<end&&r.end>start)))throw Error('替换片段包含自动字段结果或公式；请分别翻译其前后的普通文字，不把页码等字段缓存写成固定文字');
}
export function replaceInRuns($,nodes,find,replacement,{preserveUnchanged=false}={}){
 const values=nodes.map(n=>$(n).text()),whole=values.join('');let at=whole.indexOf(find);if(at<0)return false;
 if(find===replacement)return true;
 if(preserveUnchanged){const change=changedWordText(find,replacement);at+=change.offset;find=change.find;replacement=change.replacement;}
 let offset=0,inserted=false;for(let i=0;i<nodes.length;i++){const value=values[i],start=offset,end=offset+value.length;offset=end;
  if(end<=at||start>=at+find.length)continue;
  const prefix=start<at?value.slice(0,at-start):'',suffix=end>at+find.length?value.slice(at+find.length-start):'';
  $(nodes[i]).text(prefix+(inserted?'':replacement)+suffix).attr('xml:space','preserve');inserted=true;
 }return true;
}
export async function editOffice(source,target,{replacements=[],cells=[]}={}){
 const ext=path.extname(source).toLowerCase();if(!['.docx','.pptx','.xlsx','.md','.txt'].includes(ext))throw Error('该格式暂不支持保留原版式的局部修改');
 if(!Array.isArray(replacements)||!Array.isArray(cells)||replacements.length+cells.length<1||replacements.length+cells.length>200)throw Error('修改条目无效或过多');
 const changed=[];
 if(['.md','.txt'].includes(ext)){
  if(cells.length)throw Error('文字文件不能修改单元格');let body=fs.readFileSync(source,'utf8');
  for(const r of replacements){if(typeof r.find!=='string'||!r.find||typeof r.replace!=='string')throw Error('替换内容无效');const count=body.split(r.find).length-1;if(count!==1)throw Error('替换原文不存在或不唯一，请明确修改范围');body=body.replace(r.find,r.replace);changed.push(r.find);}
  fs.writeFileSync(target,body);return {changed,recalculationNeeded:false};
 }
 const zip=await officePackage(source);
 if(ext==='.xlsx'){
  if(replacements.length)throw Error('Excel请明确指定工作表和单元格');
  if(Object.keys(zip.files).some(p=>p.startsWith('xl/externalLinks/')))throw Error('含外部工作簿链接的文件不能自动修改，请先提供独立副本');
  const wb=await readPart(zip,'xl/workbook.xml'),rels=await readPart(zip,'xl/_rels/workbook.xml.rels'),targets=new Map();rels('Relationship').each((_i,n)=>{const e=rels(n);targets.set(e.attr('Id'),e.attr('Target'));});
  const parts=new Map();tags(wb,'sheet').each((_i,n)=>{const e=wb(n),t=targets.get(e.attr('r:id'));if(t&&!t.includes('..'))parts.set(e.attr('name'),t.startsWith('/xl/')?t.slice(1):'xl/'+t);});
  const loaded=new Map();for(const c of cells){const part=parts.get(c.sheet);if(!part||!/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(c.address)||c.value!==null&&!['string','number','boolean'].includes(typeof c.value)||typeof c.value==='number'&&!Number.isFinite(c.value))throw Error('工作表、单元格或值无效');
   if(!loaded.has(part))loaded.set(part,await readPart(zip,part));const $=loaded.get(part),cell=tags($,'c').filter((_i,n)=>$(n).attr('r')===c.address);if(cell.length!==1)throw Error('仅支持修改已有单元格，不能擅自插入结构');const prefix=tagPrefix(cell.get(0));
   for(const name of ['f','v','is'])tags($,name,cell).remove();cell.removeAttr('t');if(typeof c.value==='string'){cell.attr('t','inlineStr');cell.append('<'+prefix+'is><'+prefix+'t xml:space="preserve"/></'+prefix+'is>');tags($,'t',cell).text(c.value);}else if(c.value!==null){if(typeof c.value==='boolean')cell.attr('t','b');cell.append('<'+prefix+'v/>');tags($,'v',cell).text(String(typeof c.value==='boolean'?Number(c.value):c.value));}changed.push(c.sheet+'!'+c.address);
  }
  for(const [part,$] of loaded)zip.file(part,$.xml(),{createFolders:false});let calc=tags(wb,'calcPr');if(!calc.length){const root=tags(wb,'workbook');root.append('<'+tagPrefix(root.get(0))+'calcPr/>');calc=tags(wb,'calcPr');}calc.attr('fullCalcOnLoad','1').attr('forceFullCalc','1');zip.file('xl/workbook.xml',wb.xml(),{createFolders:false});
  const buffer=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});fs.writeFileSync(target,buffer);return {changed,recalculationNeeded:true};
 }
 if(cells.length)throw Error('此文件请用原文定位修改');
 const names=ext==='.docx'?Object.keys(zip.files).filter(p=>/^word\/(?:document|header\d+|footer\d+)\.xml$/.test(p)):await presentationParts(zip);
 const docs=new Map(),touched=new Set();for(const name of names)docs.set(name,await readPart(zip,name));const paragraph=ext==='.docx'?'w\\:p':'a\\:p',run=ext==='.docx'?'w\\:t':'a\\:t';
 for(const r of replacements){if(typeof r.find!=='string'||!r.find||typeof r.replace!=='string'||/[\r\n]/.test(r.replace))throw Error('局部替换须为同一段文字，不自动改变段落结构');let matches=[];
  for(const [index,name] of names.entries()){if(r.part&&(ext==='.pptx'?r.part!=='slide:'+index:r.part!==(name==='word/document.xml'?'document':name)&&r.part!==name))continue;const $=docs.get(name);$(paragraph).each((_i,node)=>{const nodes=$(node).find(run).toArray(),text=nodes.map(n=>$(n).text()).join('');if(text.includes(r.find))matches.push({$,nodes,name,node,count:text.split(r.find).length-1});});}
  if(matches.reduce((sum,m)=>sum+m.count,0)!==1)throw Error('替换原文不存在或不唯一，请指定页面及唯一原文');if(ext==='.docx'){assertEditableTextRange(matches[0].$,matches[0].node,r.find);assertWordTextFormatting(matches[0].$,matches[0].node,r.find,r.replace);}replaceInRuns(matches[0].$,matches[0].nodes,r.find,r.replace,{preserveUnchanged:ext==='.docx'});touched.add(matches[0].name);changed.push(r.find);
 }
 for(const [name,$] of docs)if(touched.has(name))zip.file(name,$.xml(),{createFolders:false});fs.writeFileSync(target,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));return {changed,recalculationNeeded:false};
}
