import path from 'node:path';
import {officePackageBytes,readPart,tags} from './office-package.mjs';

const relPart=part=>path.posix.dirname(part)+'/_rels/'+path.posix.basename(part)+'.rels';
const validNumber=n=>typeof n==='number'&&Number.isFinite(n)&&(!Number.isInteger(n)||Number.isSafeInteger(n));
function targetOf(from,link,allowed){
 const target=link.attr('Target'),mode=link.attr('TargetMode');
 if(mode&&mode!=='Internal'||!target||/[\\:#?%]/.test(target))throw Error('不处理外部或无效的图表数据关系');
 const part=target.startsWith('/')?target.slice(1):path.posix.normalize(path.posix.join(path.posix.dirname(from),target));
 if(!allowed.test(part))throw Error('图表数据关系超出原件允许范围');return part;
}
async function relationship(zip,from,id,type,allowed){
 const $=await readPart(zip,relPart(from)),nodes=tags($,'Relationship').filter((_i,n)=>$(n).attr('Id')===id&&($(n).attr('Type')||'').endsWith('/'+type));
 if(nodes.length!==1)throw Error('图表数据关系缺失或不唯一');const part=targetOf(from,$(nodes[0]),allowed);if(!zip.file(part))throw Error('图表数据部件不存在');return part;
}
async function exclusive(zip,target,type){
 let count=0;
 for(const name of Object.keys(zip.files).filter(n=>n.endsWith('.rels')&&n.includes('/_rels/'))){
  const from=name.replace('/_rels/','/').slice(0,-5),$=await readPart(zip,name);
  for(const n of tags($,'Relationship').toArray()){const link=$(n);if(!(link.attr('Type')||'').endsWith('/'+type)||link.attr('TargetMode')==='External')continue;
   const t=link.attr('Target')||'',resolved=t.startsWith('/')?t.slice(1):path.posix.normalize(path.posix.join(path.posix.dirname(from),t));if(resolved===target)count++;
  }
 }
 if(count!==1)throw Error('图表或内嵌数据被多处共享，不能保证局部修改范围');
}
const column=s=>[...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
function letter(n){let s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;}
function range(formula){
 const m=String(formula).match(/^(?:'((?:[^']|'')+)'|([^'!\[\]]+))!\$?([A-Z]{1,3})\$?([1-9]\d{0,6})(?::\$?([A-Z]{1,3})\$?([1-9]\d{0,6}))?$/);
 if(!m)throw Error('只支持明确工作表内的连续行或列数据，不支持外链、名称或复杂公式');
 const sheet=(m[1]?.replace(/''/g,"'")||m[2]),c1=column(m[3]),r1=Number(m[4]),c2=m[5]?column(m[5]):c1,r2=m[6]?Number(m[6]):r1;
 if(c2<c1||r2<r1||c2>16384||r2>1048576||c1!==c2&&r1!==r2||(c2-c1+1)*(r2-r1+1)>200)throw Error('图表数据范围无效或超过200个点');
 const addresses=[];for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++)addresses.push(letter(c)+r);return{sheet,addresses};
}
function points($,container,numeric){
 if(container.length!==1)throw Error('图表缓存结构不唯一');const nodes=container.children().filter((_i,n)=>n.name?.split(':').at(-1)==='pt').toArray(),count=Number(tags($,'ptCount',container).first().attr('val'));
 if(!Number.isSafeInteger(count)||count<1||count>200||nodes.length!==count)throw Error('图表缓存为空、缺点或超过200个点');
 const values=[],elements=[];
 for(const [i,n] of nodes.entries()){
  const v=tags($,'v',$(n));if(Number($(n).attr('idx'))!==i||v.length!==1)throw Error('图表缓存索引不连续或数据缺失');const raw=v.text(),value=numeric?Number(raw):raw;
  if(numeric&&(!raw.trim()||!validNumber(value)))throw Error('图表数值无效或超出可靠精度');values.push(value);elements.push(v);
 }return{values,elements};
}
function dataRange($,owner,kind,numeric){
 const wrapper=owner.children().filter((_i,n)=>n.name?.split(':').at(-1)===kind),ref=wrapper.children().filter((_i,n)=>['numRef','strRef'].includes(n.name?.split(':').at(-1))),literal=wrapper.children().filter((_i,n)=>['numLit','strLit'].includes(n.name?.split(':').at(-1)));
 if(ref.length){if(ref.length!==1||literal.length)throw Error('图表数据引用不唯一');const cache=ref.children().filter((_i,n)=>['numCache','strCache'].includes(n.name?.split(':').at(-1))),formula=tags($,'f',ref);if(formula.length!==1)throw Error('图表数据范围缺失');return{...points($,cache,numeric),reference:range(formula.text()),formulaNode:formula[0]};}
 return{...points($,literal,numeric),reference:null};
}
async function workbook(zip,part){
 const bytes=await zip.file(part).async('nodebuffer');if(bytes.length>10*1024*1024)throw Error('图表内嵌数据过大');const book=await officePackageBytes(bytes);
 if(Object.keys(book.files).some(n=>/^xl\/(?:externalLinks|pivot|connections|queryTables|embeddings)/i.test(n)))throw Error('图表内嵌数据含外链、透视或其他不支持结构');
 const wb=await readPart(book,'xl/workbook.xml');if(tags(wb,'definedName').length||tags(wb,'workbookProtection').length)throw Error('图表内嵌数据含名称或保护结构，暂不修改');
 const sheets=new Map(),sheetParts=new Set(),strings=[];
 if(book.file('xl/sharedStrings.xml')){const s=await readPart(book,'xl/sharedStrings.xml');for(const n of tags(s,'si').toArray())strings.push(tags(s,'t',s(n)).toArray().map(t=>s(t).text()).join(''));}
 for(const n of tags(wb,'sheet').toArray()){
  const e=wb(n),name=e.attr('name');if(sheets.has(name))throw Error('图表内嵌工作表名称重复');const sheetPart=await relationship(book,'xl/workbook.xml',e.attr('r:id'),'worksheet',/^xl\/worksheets\/[a-zA-Z0-9_-]+\.xml$/);if(sheetParts.has(sheetPart))throw Error('图表内嵌工作表部件被重复引用');sheetParts.add(sheetPart);const $=await readPart(book,sheetPart);
  if(tags($,'f').length||tags($,'sheetProtection').length||tags($,'mergeCell').length)throw Error('图表内嵌数据含公式、合并或保护，不能安全修改数值');
  const cells=new Map();for(const node of tags($,'c').toArray()){
   const c=$(node),address=c.attr('r');if(cells.has(address))throw Error('图表内嵌单元格地址重复');const type=c.attr('t'),v=tags($,'v',c),raw=v.text();let value;
   if(type==='inlineStr')value=tags($,'t',c).toArray().map(t=>$(t).text()).join('');else if(type==='s')value=strings[Number(raw)];else if(!type||type==='n')value=raw.trim()&&v.length===1?Number(raw):null;else value=undefined;
   cells.set(address,{node:c,value,type});
  }sheets.set(name,{part:sheetPart,$,cells});
 }return{zip:book,sheets};
}
function verifyRange(book,ref,expected,numeric){
 if(!ref||ref.addresses.length!==expected.length)throw Error('图表引用与缓存点数不一致');const sheet=book.sheets.get(ref.sheet);if(!sheet)throw Error('图表引用工作表不存在');
 const cells=ref.addresses.map((address,i)=>{const c=sheet.cells.get(address);if(!c||numeric&&(!validNumber(c.value)||c.type&&c.type!=='n')||!numeric&&typeof c.value!=='string'&&!validNumber(c.value)||(numeric?c.value!==expected[i]:String(c.value)!==String(expected[i])))throw Error('图表显示缓存与内嵌原始数据不一致，不能直接覆盖');return c;});return{sheet,cells};
}
async function context(zip,slidePart,elementId){
 const s=await readPart(zip,slidePart),shapes=tags(s,'graphicFrame').filter((_i,n)=>tags(s,'cNvPr',s(n)).first().attr('id')===elementId);if(shapes.length!==1||s(shapes[0]).parents().toArray().some(n=>n.name?.split(':').at(-1)==='grpSp'))throw Error('指定图表框不存在、不唯一或属于分组');
 const refs=tags(s,'chart',shapes);if(refs.length!==1)throw Error('指定元素不含唯一原生图表');
 const part=await relationship(zip,slidePart,s(refs[0]).attr('r:id'),'chart',/^ppt\/(?:slides\/)?charts\/[a-zA-Z0-9_-]+\.xml$/);await exclusive(zip,part,'chart');const $=await readPart(zip,part),plots=tags($,'plotArea').first().children().filter((_i,n)=>n.name?.split(':').at(-1)?.endsWith('Chart'));
 if(plots.length!==1||!['barChart','lineChart'].includes(plots[0].name.split(':').at(-1))||['extLst','trendline','errBars'].some(t=>tags($,t).length)||tags($,'dLbl').toArray().some(n=>tags($,'tx',$(n)).length))throw Error('目前仅支持无自定义标签的普通二维柱形图与折线图，不支持组合、三维或扩展图表');
 const seriesNodes=tags($,'ser',plots).toArray();if(!seriesNodes.length||seriesNodes.length>10)throw Error('图表系列数须为1至10');const series=seriesNodes.map((node,index)=>{const n=$(node),cat=dataRange($,n,'cat',false),values=dataRange($,n,'val',true),tx=n.children().filter((_i,e)=>e.name?.split(':').at(-1)==='tx'),txFormula=tags($,'f',tx);if(cat.values.length!==values.values.length||txFormula.length>1)throw Error('图表分类、系列名与数值结构不一致');return{index,name:tags($,'v',tx).first().text(),nameReference:txFormula.length?range(txFormula.text()):null,categories:cat.values,values:values.values,cat,source:values};});
 const external=tags($,'externalData');let book=null,embeddedPart=null;
 if(external.length){if(external.length!==1)throw Error('图表内嵌数据关系不唯一');embeddedPart=await relationship(zip,part,external.attr('r:id'),'package',/^ppt\/embeddings\/[a-zA-Z0-9_.-]+\.xlsx$/);await exclusive(zip,embeddedPart,'package');book=await workbook(zip,embeddedPart);}
 const referenced=series.some(s=>s.source.reference||s.cat.reference);
 if(referenced&&!book||book&&series.some(s=>!s.source.reference||!s.cat.reference))throw Error('图表数据引用与内嵌数据结构不一致，暂不修改');
 if(book)for(const item of series){item.writable=verifyRange(book,item.source.reference,item.values,true);verifyRange(book,item.cat.reference,item.categories,false);if(item.nameReference)verifyRange(book,item.nameReference,[item.name],false);}
 else if(series.some(s=>s.nameReference))throw Error('图表系列名引用没有可核对的内嵌数据');
 const references=tags($,'f').toArray().map(node=>({node,range:range($(node).text())}));
 if(!book&&references.length)throw Error('图表含未关联可核对内嵌表的数据引用，暂不修改');
 if(book)for(const item of series){const ref=item.source.reference,keys=new Set(ref.addresses.map(a=>ref.sheet+'!'+a));if(references.some(({node,range})=>node!==item.source.formulaNode&&range.addresses.some(a=>keys.has(range.sheet+'!'+a))))throw Error('图表数值与分类、标题或其他系列共用单元格，不能局部修改');}
 return{part,$,series,book,embeddedPart,references,type:plots[0].name.split(':').at(-1).replace('Chart','')};
}
const summary=c=>({hasChart:true,chartDataEditable:true,chartType:c.type,dataSource:c.book?'verified_embedded_workbook':'literal',series:c.series.map(s=>({index:s.index,name:s.name,points:s.values.length})),chartDataNote:'可按seriesIndex修改现有系列的全部数值，分类、点数及样式保持不变；有内嵌表时与显示缓存同时更新。请先分页读取并核对原始值。不支持新增分类、系列、组合图或公式数据。'});
export async function inspectSlideChart(zip,slidePart,elementId){try{return summary(await context(zip,slidePart,elementId));}catch(e){return{hasChart:true,chartDataEditable:false,chartDataNote:e.message};}}
export async function readSlideChart(zip,slidePart,elementId,{offset=0,limit=100}={}){
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('图表读取范围无效');const c=await context(zip,slidePart,elementId),total=Math.max(...c.series.map(s=>s.values.length));if(offset>total)throw Error('图表读取位置越界');return{...summary(c),total,offset,series:c.series.map(s=>({index:s.index,name:s.name,categories:s.categories.slice(offset,offset+limit),values:s.values.slice(offset,offset+limit)})),nextOffset:offset+limit<total?offset+limit:null};
}
export async function setSlideChartValues(zip,slidePart,{elementId,seriesIndex,values}){
 const c=await context(zip,slidePart,elementId),item=c.series[seriesIndex];if(!Number.isSafeInteger(seriesIndex)||!item||!Array.isArray(values)||values.length!==item.values.length||values.some(v=>!validNumber(v)))throw Error('图表系列或数值无效；必须提供原点数对应的全部可靠数值');
 for(const n of tags(c.$,'scaling').toArray()){const bounds=c.$(n),min=tags(c.$,'min',bounds).first().attr('val'),max=tags(c.$,'max',bounds).first().attr('val');if(min!==undefined&&values.some(v=>v<Number(min))||max!==undefined&&values.some(v=>v>Number(max)))throw Error('新数值超出原图固定坐标轴，请明确调整坐标轴后再处理，不能交付被裁切的图形');}
 if(c.book){
  for(const [i,cell] of item.writable.cells.entries())tags(item.writable.sheet.$,'v',cell.node).text(String(values[i]));c.book.zip.file(item.writable.sheet.part,item.writable.sheet.$.xml());zip.file(c.embeddedPart,await c.book.zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
 }
 for(const [i,v] of item.source.elements.entries())v.text(String(values[i]));zip.file(c.part,c.$.xml());return{seriesIndex,before:item.values,after:values,embeddedDataUpdated:!!c.book};
}
