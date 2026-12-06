// Deterministic saved-package checks, separate from AI factual/visual review.
import ExcelJS from 'exceljs';
import {officePackage,readPart,tags,presentationParts} from './office-package.mjs';
import path from 'node:path';
import {Decimal} from './assistant-decimal.mjs';
import {parseMarkdown,nodeText} from '../shared/markdown.mjs';
import {documentTitle,wordTableRows} from './preview-document.mjs';
import {parseDocumentMarkdown} from './assistant-document-markdown.mjs';
import {readFormulaCaches} from './office-formula-cache.mjs';
import {workbookSheets} from './preview-workbook.mjs';
import {formulaProvesBlank} from './office-formula-blank.mjs';
import {formulaProvesText} from './office-formula-text.mjs';
const normalized=s=>String(s??'').replace(/\s+/gu,'');
const fail=()=>{throw Object.assign(Error('文件内容核对未通过，暂未交付；正文或表格与已验收草稿不一致'),{code:'OFFICE_CONTENT_FAILED'});};
function visible(n,title){
 if(n.type==='heading'&&n.depth===1&&nodeText(n).trim()===title)return '';
 if(n.type==='html'||n.type==='definition')return '';
 if(n.type==='image')return n.alt||'';
 if(n.type==='footnoteReference')return '['+(n.label||n.identifier)+']';
 if(n.type==='footnoteDefinition')return '['+(n.label||n.identifier)+'] '+nodeText(n);
 return typeof n.value==='string'?n.value:(n.children||[]).map(c=>visible(c,title)).join('');
}
export async function verifyOfficeContent(file,{format,title,body='',columns=[],rows=[],extraSheets=[],workbook=null,omitTitle=false,preserveFillBlanks=false}={}){
 if(format==='docx'){
  const zip=await officePackage(file),$=await readPart(zip,'word/document.xml'),cleanTitle=documentTitle(title);
  const actual=tags($,'t').toArray().map(n=>$(n).text()).join('');
  const blocks=(preserveFillBlanks?parseDocumentMarkdown(body):parseMarkdown(body)).children.filter(n=>!(!omitTitle&&n.type==='heading'&&n.depth===1&&nodeText(n).trim()===cleanTitle.trim()));
  if(normalized(actual)!==normalized((omitTitle?'':cleanTitle)+blocks.map(n=>visible(n,omitTitle?null:cleanTitle)).join('')))fail();
  // Text equality alone misses a flattened table or merged cells. New assistant
  // documents must retain every planned row and cell boundary as real tables.
  let checkedTables=0,checkedTableCells=0,checkedBlankRuns=0;
  if(preserveFillBlanks){
   const expected=[];const collect=nodes=>{for(const n of nodes){if(n.type==='table')expected.push(wordTableRows(n).map(row=>row.children.map(cell=>normalized(visible(cell,null)))));else if(['blockquote','list','listItem'].includes(n.type))collect(n.children||[]);}};collect(blocks);
   const actualTables=tags($,'tbl').toArray().map(table=>$(table).children().filter((_i,n)=>n.name?.split(':').at(-1)==='tr').toArray().map(row=>$(row).children().filter((_i,n)=>n.name?.split(':').at(-1)==='tc').toArray().map(cell=>normalized(tags($,'t',$(cell)).toArray().map(n=>$(n).text()).join('')))));
   if(JSON.stringify(expected)!==JSON.stringify(actualTables))fail();
   checkedTables=expected.length;checkedTableCells=expected.reduce((sum,table)=>sum+table.reduce((n,row)=>n+row.length,0),0);
   const expectedBlanks=[...(!omitTitle?(cleanTitle.match(/_{4,}/g)||[]).map(run=>run.length):[]),...blocks.flatMap(n=>n.data?.expectedBlankRuns||[])].sort((a,b)=>a-b);
   const actualBlanks=tags($,'p').toArray().flatMap(p=>(tags($,'t',$(p)).toArray().map(n=>$(n).text()).join('').match(/_{4,}/g)||[]).map(run=>run.length)).sort((a,b)=>a-b);
   if(JSON.stringify(expectedBlanks)!==JSON.stringify(actualBlanks))fail();checkedBlankRuns=expectedBlanks.length;
  }
  return {format,contentVerified:true,textCharacters:normalized(actual).length,...(preserveFillBlanks?{checkedTables,checkedTableCells,checkedBlankRuns}:{})};
 }
 if(format==='xlsx'){
  const expected=workbookSheets(columns,rows,extraSheets,workbook),wb=new ExcelJS.Workbook();await wb.xlsx.readFile(file);
  if(wb.worksheets.length!==expected.length)fail();let checkedCells=0,dataRows=0,guardedBlankFormulaCells=0;
  const hasFormulas=expected.some(s=>s.rows.some(r=>r.some(v=>v?.formula))),caches=hasFormulas?await readFormulaCaches(await officePackage(file)):new Map();
  for(const [i,s] of expected.entries()){
   const sheet=wb.worksheets[i];if(sheet.name!==s.name)fail();const cells=new Map(),noteCells=new Set(),planned=new Map(),put=(r,c,v)=>{planned.set(sheet.getCell(r,c).address,v);if(v!==null&&v!==undefined&&v!=='')cells.set(sheet.getCell(r,c).address,v);};
   const plain=v=>nodeText(parseMarkdown(String(v??''))).trim();
   put(2,1,i===0?documentTitle(title):s.name);s.columns.forEach((c,j)=>put(4,j+1,plain(c.label)));s.rows.forEach((r,k)=>r.forEach((v,j)=>put(5+k,j+1,v)));dataRows+=s.rows.length;
   if(i===0&&body.trim()){
    // Wide assistant sheets reserve A:B for repeated identifiers. Their notes
    // occupy C onward; still require exact addresses and every original character.
    const noteColumn=s.columns.length>2&&sheet.pageSetup.printTitlesColumn==='A:B'&&sheet.pageSetup.fitToPage===false&&sheet.pageSetup.scale===100?3:1;
    const r=4+s.rows.length+3;put(r,noteColumn,'说明');parseMarkdown(body).children.map(nodeText).filter(Boolean).forEach((line,k)=>{put(r+k+1,noteColumn,line);noteCells.add(sheet.getCell(r+k+1,noteColumn).address);});
   }
   sheet.eachRow(row=>row.eachCell(cell=>{
    if(cell.isMerged&&cell.master.address!==cell.address)return;
    if(cell.value===null||cell.value==='')return;
    const value=cells.get(cell.address),actual=cell.value;
    if(value===undefined)fail();
    if(value&&typeof value==='object'&&typeof value.formula==='string'){
     const cache=caches.get(sheet.name)?.get(cell.address);if(!actual||actual.formula!==value.formula||cache?.formula!==value.formula)fail();
     const expectedBlank=formulaProvesBlank(value.formula,planned),blank=expectedBlank&&(actual.result===undefined||actual.result==='')&&cache.emptyString;
     const expectedText=formulaProvesText(value.formula,planned);
     if(expectedText!==undefined){if(!cache.text||cache.value!==expectedText||actual.result!==expectedText)fail();}
     else if(expectedBlank){if(!blank)fail();guardedBlankFormulaCells++;}
     else if(!cache.numeric||!(typeof actual.result==='number'&&actual.result===cache.value||actual.result===undefined&&cache.value===0))fail();
    }else if(noteCells.has(cell.address)&&typeof value==='string'){
     // Notes may receive line breaks for layout; every other character is exact.
     if(typeof actual!=='string'||actual.replace(/\n/g,'')!==value.replace(/\n/g,''))fail();
    }else if(value instanceof Date?!(actual instanceof Date&&+actual===+value):typeof actual!==typeof value||actual!==value)fail();
    cells.delete(cell.address);checkedCells++;
   }));if(cells.size)fail();
  }
  return {format,contentVerified:true,sheets:expected.length,dataRows,checkedCells,guardedBlankFormulaCells};
 }
 throw Error('该格式暂不支持此内容核对');
}
export async function verifyPresentationContent(file,plan){
 const zip=await officePackage(file),parts=await presentationParts(zip);if(parts.length!==plan.slides.length)fail();let checkedCharts=0;
 for(const [i,part] of parts.entries()){
  const slide=plan.slides[i],$=await readPart(zip,part),actual=tags($,'t').toArray().map(n=>$(n).text()).join('');
  if(slide.layout==='canvas'){
   const expected=slide.elements.map(e=>e.kind==='text'?e.text:e.kind==='table'?[e.headers,...e.rows].flat().join(''):e.kind==='chart'?e.unit:'').join('');if(normalized(actual)!==normalized(expected))fail();
   const nativeTables=tags($,'tbl').toArray(),tables=slide.elements.filter(e=>e.kind==='table');if(nativeTables.length!==tables.length)fail();
   nativeTables.forEach((n,j)=>{const rows=tags($,'tr',$(n)).toArray().map(r=>$(r).children().filter((_i,c)=>c.name?.split(':').at(-1)==='tc').toArray().map(c=>tags($,'t',$(c)).text()));if(JSON.stringify(rows.map(r=>r.map(normalized)))!==JSON.stringify([tables[j].headers,...tables[j].rows].map(r=>r.map(normalized))))fail();});
  }else{
   const expected=[slide.title,slide.subtitle,...(slide.paragraphs||[]).map(p=>slide.layout==='text'?p.replace(/^\s*\d+\s*[.、|｜]\s*/,''):p),...(slide.columns||[]).flatMap(c=>[c.heading,c.body]),...(slide.tableHeaders||[]),...(slide.tableRows||[]).flat(),slide.chart?.unit].filter(Boolean);if(expected.some(text=>!normalized(actual).includes(normalized(text))))fail();
  }
  const charts=slide.layout==='canvas'?slide.elements.filter(e=>e.kind==='chart').map(e=>({categories:e.categories,series:e.series})):slide.layout==='chart'?[slide.chart]:[];
  const refs=tags($,'chart').toArray();if(refs.length!==charts.length)fail();if(!refs.length)continue;
  const rels=await readPart(zip,path.posix.dirname(part)+'/_rels/'+path.posix.basename(part)+'.rels');
  for(const [j,n] of refs.entries()){
   const r=rels('Relationship').toArray().find(r=>rels(r).attr('Id')===$(n).attr('r:id'));if(!r||rels(r).attr('TargetMode')==='External')fail();const target=rels(r).attr('Target'),name=target.startsWith('/')?target.slice(1):path.posix.normalize(path.posix.join(path.posix.dirname(part),target));if(!/^ppt\/(?:slides\/)?charts\/[^/]+\.xml$/.test(name))fail();
   const chart=await readPart(zip,name),series=tags(chart,'ser').toArray();if(series.length!==charts[j].series.length)fail();
   const points=(root)=>tags(chart,'pt',root).toArray().sort((a,b)=>Number(chart(a).attr('idx'))-Number(chart(b).attr('idx'))).map(p=>tags(chart,'v',chart(p)).text());
   series.forEach((s,k)=>{const cat=tags(chart,'cat',chart(s)).first(),val=tags(chart,'val',chart(s)).first(),categories=points(cat),values=points(val);if(JSON.stringify(categories)!==JSON.stringify(charts[j].categories.map(String))||values.length!==charts[j].series[k].values.length||values.some((v,index)=>Decimal.from(v).compare(charts[j].series[k].values[index])!==0))fail();});checkedCharts++;
  }
 }
 return{format:'pptx',contentVerified:true,slides:parts.length,checkedCharts};
}
