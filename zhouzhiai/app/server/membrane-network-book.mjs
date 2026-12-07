import fs from 'node:fs';
import JSZip from 'jszip';
import {fillStepOneTemplate} from './membrane-step-one-template.mjs';
import {actualCostSheet,costWrapStyles} from './membrane-actual-cost-sheet.mjs';
import {moduleLabel,linkLabel,unitInput,fail} from './membrane-network-plan.mjs';

const file=i=>'xl/worksheets/sheet'+i+'.xml',read=(z,i)=>z.file(file(i)).async('string');
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const cell=(ref,v,s=105)=>typeof v==='number'?'<c r="'+ref+'" s="'+s+'"><v>'+v+'</v></c>':'<c r="'+ref+'" s="'+s+'" t="inlineStr"><is><t>'+esc(v??'')+'</t></is></c>';
const row=(n,values,style=105)=>'<row r="'+n+'" ht="26" customHeight="1">'+values.map((v,i)=>cell(String.fromCharCode(65+i)+n,v,style)).join('')+'</row>';
const addr=(s,offset)=>s.replace(/(\$?[A-Z]{1,3}\$?)(\d+)/g,(_,col,n)=>col+(+n+offset));
// Relocate absolute as well as relative cell references when moving the entire
// module. The wall thickness lookup remains in its original, shared sheet.
export function moveFormula(s,offsets,own){
 const text=s.replaceAll('&apos;',"'").replaceAll('&quot;','"');
 return text.replace(/"(?:[^"]|"")*"|(?<![\w.])((?:'[^']+'|[\u3400-\u9fff\w]+)!)?(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)(?![\w(])/g,(all,prefix,range)=>{
  if(!range)return all;
  const sheet=prefix?prefix.slice(0,-1).replaceAll("'",""):own;
  return (prefix||'')+addr(range,offsets[sheet]||0);
 });
}
const titles={1:'规模计算表',3:'电气功率表',4:'运行成本分析'};
function block(){return {rows:[],merges:[],valid:[],end:0}}
function banner(b,s,last='G'){
 const n=++b.end;b.rows.push(row(n,[s],104));b.merges.push('A'+n+':'+last+n);
}
function append(b,xml,offsets,own){
 const off=offsets[own],shift=x=>addr(x,off);
 const body=xml.match(/<sheetData[^>]*>([\s\S]*?)<\/sheetData>/)[1];
 if(/<f\b[^>]*t="shared"/.test(body))fail('模板含尚未展开的共享公式');
 b.rows.push(body.replace(/(<row\b[^>]*?\br=")(\d+)"/g,(_,p,n)=>{b.end=Math.max(b.end,+n+off);return p+(+n+off)+'"'}).replace(/(<c\b[^>]*?\br=")([A-Z]+\d+)"/g,(_,p,r)=>p+shift(r)+'"').replace(/(<f\b[^>]*>)([^<]*)(<\/f>)/g,(_,a,f,z)=>a+moveFormula(f,offsets,own)+z));
 for(const m of xml.matchAll(/<mergeCell ref="([^"]+)"/g))b.merges.push(shift(m[1]));
 for(const m of xml.matchAll(/<dataValidation\b[^>]*>[\s\S]*?<\/dataValidation>/g))b.valid.push(m[0].replace(/sqref="([^"]+)"/,(_,s)=>'sqref="'+shift(s)+'"').replace(/(<formula[12]>)([^<]+)/g,(_,p,f)=>p+moveFormula(f,offsets,own)));
}
function replaceBody(xml,b,last){
 const merges=b.merges.length?'<mergeCells count="'+b.merges.length+'">'+b.merges.map(r=>'<mergeCell ref="'+r+'"/>').join('')+'</mergeCells>':'';
 const valid=b.valid.length?'<dataValidations count="'+b.valid.length+'">'+b.valid.join('')+'</dataValidations>':'';
 return xml.replace(/<dimension\b[^>]*\/>/,'<dimension ref="A1:'+last+b.end+'"/>')
  .replace(/<(mergeCells|dataValidations|conditionalFormatting|hyperlinks|extLst|rowBreaks)\b[^>]*>[\s\S]*?<\/\1>/g,'')
  .replace(/<sheetData[^>]*>[\s\S]*?<\/sheetData>/,()=>'<sheetData>'+b.rows.join('')+'</sheetData>'+merges+valid);
}
export async function networkBook(d,plan,sources=new Map()){
 const template=fs.readFileSync(new URL('./templates/membrane-step-one/scale.xlsx',import.meta.url));
 const blocks={1:block(),3:block(),4:block()},scale=blocks[1],locations=new Map(),counts=new Map();
 let base,strings,styles;
 banner(scale,(d.values.B4||'项目')+'　规模计算　'+plan.version.slice(0,10));
 scale.rows.push(row(++scale.end,['模块','路线','工艺或设备','安装台数','运行台数','备用台数','整机型号'],102));
 for(const m of plan.modules){
  const n=++scale.end;counts.set(m.id,n);
  scale.rows.push(row(n,[m.ref,m.route,m.type,m.count,m.running??'待确认',m.running===null?'待确认':m.count-m.running,m.model]));
 }
 for(const m of plan.modules)if(m.pressure){
  for(const line of [m.pressure.title,...m.pressure.notes,...m.pressure.warnings])banner(scale,m.ref+'　'+line,'N');
 }
 for(const m of plan.modules)if(m.routeDesign){
  for(const line of [...m.routeDesign.notes,...m.routeDesign.warnings])banner(scale,m.ref+'　'+line,'N');
 }
 for(const e of plan.links)banner(scale,linkLabel(plan,e));
 for(const a of plan.assets){const r=plan.rows.find(x=>x.id===a.ref);banner(scale,a.ref+' '+a.scope+' '+a.name+' '+(r.qty??'待确认')+a.unit+' '+r.spec+' '+r.material)}
 banner(blocks[3],'以下按单台工况分列。共用设备及运行台数须按项目清单核实，单台小计不可直接相加。','N');
 banner(blocks[4],'按单台工况分列，未核实共用负荷时不计算项目运行成本。','F');
 for(const m of plan.modules){
  for(const i of [1,3,4])banner(blocks[i],moduleLabel(m)+'　单台工况',i===3?'N':i===4?'F':'G');
  if(!m.coil){

   for(const values of m.params)scale.rows.push(row(++scale.end,values));
   banner(scale,'本模块按已填参数列示，内部选型按本工艺资料核对。');
   for(const i of [3,4])banner(blocks[i],'待确认','F');
   continue;
  }
  const {draft,node}=unitInput(d,m);
  const rendered=await fillStepOneTemplate(template,draft,'scale',{nodeId:node.id,originalSheetsOnly:true,sourceBackfill:sources.get(m.id)});
  const z=await JSZip.loadAsync(rendered.bytes),ss=await z.file('xl/sharedStrings.xml').async('string'),st=await z.file('xl/styles.xml').async('string');
  if(!base){base=z;strings=ss;styles=st}
  if(ss!==strings||st!==styles)fail('模块模板样式或文字索引不一致，停止合并');
  const offsets=Object.fromEntries([1,3,4].map(i=>[titles[i],blocks[i].end]));
  locations.set(m.id,scale.end);
  for(const i of [1,3,4]){
   let xml=await read(z,i);
   append(blocks[i],xml,offsets,titles[i]);
   // The project count is outside the copied block. Link it after shifting local references.
   if(i===1){
    const addr='F'+(offsets[titles[i]]+34),rows=blocks[i].rows;
    const cell=new RegExp('<c r="'+addr+'"[^>]*?(?:/>|>[\\s\\S]*?</c>)');
    if(!cell.test(rows.at(-1)))fail('缺少模块台数单元格');
    rows[rows.length-1]=rows.at(-1).replace(cell,'<c r="'+addr+'" s="178"><f>D'+counts.get(m.id)+'</f><v>'+m.count+'</v></c>');
   }
  }
 }
 base??=await JSZip.loadAsync(template);
 for(const [i,last] of [[1,'AA'],[3,'N'],[4,'F']])base.file(file(i),replaceBody(await read(base,i),blocks[i],last));
 const entries=plan.rows.filter(r=>r.qty!==0).map(r=>({...r,confirmedRowId:r.id,costSpec:r.spec||'按设计',quantity:r.qty,configuration:'design'}));
 let cost=actualCostSheet(await read(base,2),{entries},await costWrapStyles(base));
 const formulas=new Map();
 for(const r of entries){
  if(r.manualQty||r.qty==null)continue;
  if(!locations.has(r.module)){
   if(counts.has(r.module)){
    const cell="'规模计算表'!D"+counts.get(r.module);
    formulas.set(r.row,r.sourceKey?.startsWith('dtro-')?r.per+'*'+cell:cell);
   }
   continue;
  }
  const off=locations.get(r.module),q="'规模计算表'!F"+(off+34);
  const single=['cost-29','cost-30'].includes(r.sourceKey)?"'规模计算表'!J"+(off+(r.sourceKey==='cost-29'?39:38)):String(r.per);
  formulas.set(r.row,'IF(COUNT('+single+','+q+')=2,'+single+'*'+q+',"")');
 }
 cost=cost.replace(/(<c r="D(\d+)"[^>]*>)(<v>)/g,(_,p,n,v)=>p+(formulas.has(+n)?'<f>'+esc(formulas.get(+n))+'</f>':'')+v);
 base.file(file(2),cost.replace(/<conditionalFormatting\b[^>]*>[\s\S]*?<\/conditionalFormatting>/g,''));
 // Template comments and VML anchors describe the old fixed cell positions.
 // Do not leave them attached to unrelated projects or other module blocks.
 base.file(file(1),(await read(base,1)).replace(/<legacyDrawing\b[^>]*\/>/g,'').replace(/<protectedRanges>[\s\S]*?<\/protectedRanges>/g,''));
 for(const path of ['xl/comments1.xml','xl/drawings/vmlDrawing1.vml','xl/worksheets/_rels/sheet1.xml.rels'])base.remove(path);
 base.file('[Content_Types].xml',(await base.file('[Content_Types].xml').async('string')).replace(/<Override[^>]*comments1.xml[^>]*\/>/g,''));
 base.remove('xl/calcChain.xml');
 for(const path of ['xl/_rels/workbook.xml.rels','[Content_Types].xml']){
  base.file(path,(await base.file(path).async('string')).replace(/<[^<>]*calcChain[^<>]*\/>/g,''));
 }
 base.file('xl/workbook.xml',(await base.file('xl/workbook.xml').async('string')).replace(/<definedNames\b[^>]*>[\s\S]*?<\/definedNames>/,'').replace(/<calcPr\b[^>]*\/>/,'<calcPr fullCalcOnLoad="1" forceFullCalc="1"/>'));
 return base.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}

// Compare the saved cost cells, including the numeric formula caches, to the
// approved project quantities. A missing quantity must survive as an empty cell.
export async function verifyNetworkBook(bytes,plan){
 const z=await JSZip.loadAsync(bytes),xml=await read(z,2);
 if(Object.keys(z.files).filter(x=>/^xl\/worksheets\/sheet\d+\.xml$/.test(x)).length!==5)fail('规模计算书页数不一致');
 const decode=s=>s.replaceAll('&quot;','"').replaceAll('&apos;',"'").replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
 const actual=[];let section='';
 for(const row of xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)){
  if(+row[1]===1)continue;
  const cells={};
  for(const c of row[2].matchAll(/<c\b[^>]*\br="([A-F])\d+"[^>]*>([\s\S]*?)<\/c>/g)){
   cells[c[1]]=decode(c[2].match(/<(?:v|t\b[^>]*)>([^<]*)<\//)?.[1]||'');
  }
  if(xml.includes('ref="A'+row[1]+':F'+row[1]+'"'))section=cells.A;
  else actual.push([section,...'ABCDEF'.split('').map(k=>cells[k]||'')]);
 }
 const expected=plan.rows.filter(r=>r.qty!==0).map(r=>[r.section,r.name,r.spec||'按设计',r.material,String(r.qty??''),r.unit,r.brand]);
 if(JSON.stringify(actual)!==JSON.stringify(expected))fail('成本核算表回读与当前项目清单不一致，已停止采用');
 return actual.length;
}
