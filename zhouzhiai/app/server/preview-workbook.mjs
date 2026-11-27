import ExcelJS from 'exceljs';
import {nodeText,parseMarkdown} from '../shared/markdown.mjs';
import {Decimal} from './assistant-decimal.mjs';
import {officeDesign} from './office-design.mjs';
import path from 'node:path';
import {safeOfficeFormula} from './office-formula.mjs';
import {recalculateOffice} from './office-render.mjs';
import {wrapOfficeText} from './office-text-wrap.mjs';
import {officeTextMeasurer} from './office-text-metrics.mjs';
import {officeBoldTypeface,officeWorkbookFont} from './office-bold-typeface.mjs';
const kinds=['text','number','currency','percentage','date'];
const plain=value=>nodeText(parseMarkdown(String(value??''))).trim();
const length=s=>[...String(s)].reduce((n,c)=>n+(/[\u3400-\u9fff]/.test(c)?2:1),0);
function noteLines(text,width){
 return text.split('\n').flatMap(line=>{
  const rows=[];let current='';
  for(const token of line.match(/[A-Za-z0-9_.,%+-]+|./gu)||[]){
   if(current&&length(current+token)>width&&!/^[，。；：！？、）】》…,.!?;:)%]$/u.test(token)){rows.push(current);current='';}
   current+=token;
  }
  rows.push(current);return rows;
 });
}
function valueFor(value,kind){
 if(value===null||value===undefined||value==='')return null;
 if(typeof value==='object'){
  if(!['number','currency','percentage'].includes(kind)||Object.keys(value).length!==1||typeof value.formula!=='string')throw Error('公式须使用明确的数值列与formula对象');
  return {formula:safeOfficeFormula(value.formula)};
 }
 if(kind==='text')return String(value);
 if(kind==='date'){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('日期须为完整年月日，不得猜测年份');
  const date=new Date(value+'T00:00:00Z');if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==value)throw Error('Excel日期无效');return date;
 }
 if(typeof value==='number'){if(!Number.isFinite(value))throw Error('Excel含无效数字');if(Number.isInteger(value)&&!Number.isSafeInteger(value))throw Error('Excel数字超出可靠精度，长编号请使用文本列');return value;}
 if(['number','currency','percentage'].includes(kind)&&typeof value==='string'){
  const s=value.trim();if(/^(?:待确认|待核对|未记录|未提供|不适用|—)$/.test(s))return s;
  if(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)||kind==='percentage'&&/^-?\d+(?:\.\d+)?%$/.test(s)){
   const exact=s.endsWith('%')?Decimal.from(s.slice(0,-1)).div(100):Decimal.from(s),number=exact.result().value;
   if(Decimal.from(number).compare(exact)!==0||Number.isInteger(number)&&!Number.isSafeInteger(number))throw Error('Excel数值超出可靠精度，请按用途明确舍入或使用文本列');return number;
  }
  throw Error('数值列含无法核对的文本，请保留未知值为空或明确待确认');
 }
 if(typeof value==='boolean')return value;
 return plain(value);
}
export function workbookSheets(columns,rows,extraSheets=[],plan=null){
 const sheets=plan?.sheets||[{name:'工作清单',columns:columns.length?columns.map(label=>({label,kind:'auto'})):[{label:'内容',kind:'auto'}],rows},...extraSheets.map(s=>({...s,columns:s.columns.map(label=>({label,kind:'auto'}))}))];
 if(!sheets.length||sheets.length>8)throw Error('Excel需要1至8张有效工作表');const names=new Set();
 return sheets.map(s=>{
  if(typeof s.name!=='string'||!s.name.trim()||s.name.length>31||/[\\/:?*\[\]]/.test(s.name)||names.has(s.name.toLowerCase()))throw Error('Excel工作表名称无效或重复');names.add(s.name.toLowerCase());
  if(!Array.isArray(s.columns)||!s.columns.length||s.columns.length>20||!Array.isArray(s.rows)||s.rows.length>5000)throw Error('Excel表格范围过大或缺少表头');
  const labels=new Set();for(const c of s.columns){if(typeof c.label!=='string'||!c.label.trim()||labels.has(c.label)||!['auto',...kinds].includes(c.kind))throw Error('Excel表头重复或数据类型无效');labels.add(c.label);}
  return{...s,rows:s.rows.map(r=>{if(!Array.isArray(r)||r.length!==s.columns.length)throw Error('Excel数据与表头列数不一致，不能省略字段');return r.map((v,i)=>valueFor(v,s.columns[i].kind));})};
 });
}
export async function makeWorkbook(title,body,columns,rows,target,{extraSheets=[],plan=null,engineering=false,readableLayout=false,adaptiveLayout=false,twoDecimalNumbers=false,design:selection=null,cancelled=()=>false}={}){
 title=String(title||'').trim().replace(/\.(docx|xlsx|pptx|md)$/i,'');
 // CJK punctuation occupies a full glyph too. Opt in only for assistant-created
 // sheets; keep legacy/engineering output and native workbook edits unchanged.
 const cellLength=adaptiveLayout?s=>[...String(s)].reduce((n,c)=>n+(/\p{Script=Han}|[\u3000-\u303f\uff01-\uff60]/u.test(c)?2:1),0):length;
 const design=officeDesign(title,body,selection),sheets=workbookSheets(columns,rows,extraSheets,plan),wb=new ExcelJS.Workbook(),printBands=[];wb.creator='舟知';wb.title=title;
 for(const [si,s] of sheets.entries()){
  const sheet=wb.addWorksheet(s.name),header=engineering?1:4;sheet.properties.defaultRowHeight=24;
  if(!engineering){
   if(s.columns.length>1)sheet.mergeCells(2,1,2,s.columns.length);
   const heading=si===0?title:s.name;sheet.getCell('A2').value=heading;sheet.getCell('A2').font=officeWorkbookFont({name:design.font,size:16,bold:true,color:{argb:'FF'+design.ink}},heading,adaptiveLayout&&!engineering);
   sheet.getCell('A2').alignment={vertical:'middle',wrapText:true};sheet.getRow(2).height=32;
  }
  sheet.getRow(header).values=s.columns.map(c=>plain(c.label));sheet.getRow(header).height=30;
  for(const r of s.rows)sheet.addRow(r);
  sheet.views=[{state:'frozen',ySplit:header,xSplit:s.columns.length>6?1:0,showGridLines:false}];sheet.autoFilter={from:{row:header,column:1},to:{row:header+s.rows.length,column:s.columns.length}};
  const formats={number:'#,##0.00',currency:'"¥"#,##0.00',percentage:'0.0%',date:'yyyy-mm-dd',text:'@'};
  for(const [i,c] of s.columns.entries()){
   const width=Math.min(readableLayout?18:54,Math.max(12,cellLength(c.label)+4,...s.rows.map(r=>Math.min(adaptiveLayout&&!engineering?54:50,cellLength(r[i] instanceof Date?'2026-10-12':r[i])+2))));sheet.getColumn(i+1).width=width;
   // A fixed two-decimal format can display an explicit small quantity as zero.
   // Only new assistant number columns opt into General for decimals/formulas;
   // money, percentages, dates, native templates and legacy output keep theirs.
   if(formats[c.kind])sheet.getColumn(i+1).numFmt=c.kind==='number'?(twoDecimalNumbers&&!engineering?'#,##0.00':s.rows.every(r=>r[i]===null||typeof r[i]==='string'||Number.isInteger(r[i]))?'#,##0':adaptiveLayout&&!engineering?'General':formats.number):formats[c.kind];
  }
  if(!engineering){const width=s.columns.reduce((n,_,i)=>n+sheet.getColumn(i+1).width,0);sheet.getRow(2).height=Math.max(32,Math.ceil(length(si===0?title:s.name)/Math.max(1,width*.6))*25+10);}
  // Column count alone misses wide 6–11 column budgets. Give medium widths
  // landscape A3 before scaling; beyond its conservative range use the existing
  // full-size print bands. Legacy/engineering and existing >=12-column bands
  // retain their previous thresholds and source cell fonts are never reduced.
  const totalWidth=s.columns.reduce((n,_,i)=>n+sheet.getColumn(i+1).width,0),expandedPaper=adaptiveLayout&&!engineering&&totalWidth>140,widePrint=adaptiveLayout&&!engineering&&totalWidth>(s.columns.length>=12?190:210);
  if(widePrint){
   // Keep native cell fonts/widths and print at 100%, rather than crushing all
   // columns onto one page. Bound merged headings/notes to the first page band.
   let columns=0,width=0;for(let col=1;col<=s.columns.length;col++){const next=sheet.getColumn(col).width;if(columns>=2&&width+next>190)break;columns++;width+=next;}
   printBands[si]={columns,width};sheet.unMergeCells(2,1,2,s.columns.length);sheet.mergeCells(2,1,2,columns);sheet.getRow(2).height=Math.max(32,Math.ceil(length(si===0?title:s.name)/Math.max(1,width*.6))*25+10);
  }
  for(let row=header;row<=header+s.rows.length;row++){
   let lines=1;sheet.getRow(row).eachCell({includeEmpty:true},(cell,col)=>{
    cell.font=officeWorkbookFont({name:design.font,size:readableLayout?12:11,color:{argb:row===header?'FFFFFFFF':'FF'+design.ink},bold:row===header},cell.value,adaptiveLayout&&!engineering);
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:row===header?'FF'+design.accent:row%2?'FFFFFFFF':'FF'+design.tint}};
    // Generated input cells can start unknown and be filled by a later native
    // edit, which correctly preserves their style. Use the declared column type
    // for empty inputs only; literal markers and user-template edits stay intact.
    const emptyKind=adaptiveLayout&&!engineering&&row!==header&&cell.value===null?s.columns[col-1]?.kind:null;
    cell.alignment={vertical:'middle',horizontal:row===header||cell.value instanceof Date||emptyKind==='date'?'center':typeof cell.value==='number'||cell.value?.formula||['number','currency','percentage'].includes(emptyKind)?'right':'left',wrapText:true};
    if(adaptiveLayout&&!engineering&&row!==header&&typeof cell.value==='string'&&cell.value){
     const column=s.columns[col-1],unitColumn=column?.kind==='text'&&/^(?:原始|计量|数量|单价)?单位(?:[（(][^）)]*[）)])?$/.test(column.label.trim());
     if(unitColumn)cell.alignment.horizontal='center';
     else if(col>1&&['number','currency','percentage'].includes(s.columns[col-2]?.kind))cell.alignment.indent=1;
    }
    cell.border=row===header?{bottom:{style:'thin',color:{argb:'FFDCE5EB'}}}:{};
    const wrappedLines=String(cell.value instanceof Date?'2026-10-12':cell.value??'').split('\n').map(t=>Math.max(1,Math.ceil(cellLength(t)/(sheet.getColumn(col).width-2))));
    lines=Math.max(lines,adaptiveLayout?wrappedLines.reduce((a,b)=>a+b,0):Math.max(...wrappedLines));
    if(adaptiveLayout&&!engineering){
     // Width uses Normal-font digit units, not the cell font. WPS's substituted
     // Normal font made the real 54-unit test column narrower than 54*7px.
     // Reserve that observed variance as well as measuring wide glyphs/words.
     const text=cell.value instanceof Date?'2026-10-12':cell.value&&typeof cell.value==='object'?'':String(cell.value??'');
     const pixels=Math.max(8,sheet.getColumn(col).width*6-7-(cell.alignment.indent?18:0));
     lines=Math.max(lines,wrapOfficeText(text,pixels,officeTextMeasurer(cell.font.name,readableLayout?12:11,row===header)).length);
    }
   });const height=Math.max(row===header?30:24,lines*(readableLayout?21:17)+(readableLayout?12:8));if((readableLayout||adaptiveLayout&&!engineering)&&height>409)throw Error('单元格长文超过可读行高，请拆分内容或使用Word交付');sheet.getRow(row).height=height;
  }
  sheet.pageSetup={orientation:expandedPaper||s.columns.length>5?'landscape':'portrait',paperSize:expandedPaper?8:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:`${header}:${header}`,printArea:`A${engineering?1:2}:${sheet.getColumn(s.columns.length).letter}${header+s.rows.length}`};
  if(readableLayout){const totalWidth=s.columns.reduce((n,_,i)=>n+sheet.getColumn(i+1).width,0);sheet.pageSetup={...sheet.pageSetup,orientation:totalWidth>80?'landscape':'portrait',paperSize:totalWidth>140?8:9,fitToPage:true,fitToWidth:1,fitToHeight:0};}
  if(widePrint){
   sheet.pageSetup={...sheet.pageSetup,orientation:'landscape',paperSize:8,fitToPage:false,scale:100,printTitlesColumn:'A:B',pageOrder:'overThenDown',printArea:`A$${header}:${sheet.getColumn(s.columns.length).letter}$${header+s.rows.length}`};
   // Repeating columns must contain table rows only; a merged title/notes
   // starting in A would otherwise repeat as a clipped fragment on each band.
   const heading=(si===0?title:s.name).replace(/&/g,'&&'),headerFont=officeBoldTypeface('Microsoft YaHei',heading,true,adaptiveLayout&&!engineering);sheet.headerFooter.oddHeader='&L&"'+headerFont+',Bold"&12'+heading;
  }
 }
 // Only substantive notes, not an automatic extra "编制说明" worksheet.
 if(body?.trim()){
  const sheet=wb.worksheets[0],r=sheet.rowCount+3,cols=sheets[0].columns.length,total=sheets[0].columns.reduce((n,_,i)=>n+sheet.getColumn(i+1).width,0),noteColumn=printBands[0]?3:1;sheet.getCell(r,noteColumn).value='说明';sheet.getCell(r,noteColumn).font=officeWorkbookFont({name:'Microsoft YaHei',size:11,bold:true},'说明',adaptiveLayout&&!engineering);
  for(const [i,line] of parseMarkdown(body).children.map(nodeText).filter(Boolean).entries()){
   if(engineering){
    sheet.mergeCells(r+i+1,1,r+i+1,cols);sheet.getCell(r+i+1,1).value=line;sheet.getCell(r+i+1,1).font={name:'Microsoft YaHei',size:11};sheet.getCell(r+i+1,1).alignment={wrapText:true};sheet.getRow(r+i+1).height=Math.max(24,Math.ceil(length(line)/(total-2))*17+8);continue;
   }
   const band=printBands[0],noteWidth=band?band.width-sheet.getColumn(1).width-sheet.getColumn(2).width:total,noteColumns=band?.columns??cols,wrapped=noteLines(line,Math.max(8,(noteWidth-2)*.75));
   sheet.mergeCells(r+i+1,noteColumn,r+i+1,noteColumns);sheet.getCell(r+i+1,noteColumn).value=wrapped.join('\n');sheet.getCell(r+i+1,noteColumn).font={name:design.font,size:11};sheet.getCell(r+i+1,noteColumn).alignment={wrapText:true,vertical:'top'};
   // Font substitution and CJK punctuation can wrap earlier in the PDF renderer.
   // Keep all original text; allow conservative line height rather than clipping.
   const lines=wrapped.reduce((n,t)=>n+Math.max(1,Math.ceil(length(t)/Math.max(1,(noteWidth-2)*.75))),0);
   const height=Math.max(30,lines*21+12);if(height>409)throw Error('说明文字超过可读行高，请拆分段落后重试');sheet.getRow(r+i+1).height=height;
  }
  // Keep a single valid print area: some Office engines ignore duplicate
  // Print_Area names emitted for disjoint areas. Notes start after repeat columns.
  sheet.pageSetup.printArea=printBands[0]?`A$4:${sheet.getColumn(cols).letter}$${sheet.rowCount}`:`A${engineering?1:2}:${sheet.getColumn(cols).letter}${sheet.rowCount}`;
 }
 await wb.xlsx.writeFile(target);
 if(sheets.some(s=>s.rows.some(r=>r.some(v=>v&&typeof v==='object'&&typeof v.formula==='string'))))await recalculateOffice(target,path.join(path.dirname(target),'.formula-calculation',path.basename(target,'.xlsx'),readableLayout?'readable':'normal'),{cancelled});
}
