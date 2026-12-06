import {countFormula} from './membrane-quantity-cache.mjs';
import {costListIncludes,projectCostSpec} from './membrane-selected-cost-spec.mjs';
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
// Reuse the source sheet's six columns and styles; its material rows are examples.
// One actual component row appears once, within its process module. Prices remain
// in the project ledger, not in a duplicate, appended cost table.
export async function costWrapStyles(zip){
 let xml=await zip.file('xl/styles.xml').async('string');const xfs=xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/),items=[...xfs[1].matchAll(/<xf\b[^>]*(?:\/>|>[\s\S]*?<\/xf>)/g)].map(m=>m[0]),styles={};
 const extra=[105,106,446].map(id=>{styles[id]=items.length+Object.keys(styles).length;const source=items[id];if(!source)throw Error('成本模板文字样式缺失');return source.replace(/<alignment\b([^>]*)(?:\/>|><\/alignment>)/,(_,attrs)=>'<alignment'+attrs.replace(/\s+wrapText="[^"]*"/g,'')+' wrapText="1"/>');});
 xml=xml.replace(/<cellXfs\b[^>]*>[\s\S]*?<\/cellXfs>/,'<cellXfs count="'+(items.length+extra.length)+'">'+items.join('')+extra.join('')+'</cellXfs>');zip.file('xl/styles.xml',xml);return styles;
}
export function actualCostSheet(xml,ledger,wrapStyles={}){
 const source=n=>xml.match(new RegExp('<row\\b[^>]*\\br="'+n+'"[^>]*>[\\s\\S]*?<\\/row>'))?.[0];
 const header=source(1),group=source(2),data=source(3);if(!header||!group||!data)throw Error('成本核算模板缺少表头或样式行');
 const clone=(original,row,values,formulas={})=>{
  let attrs=original.match(/^<row([^>]*)>/)[1].replace(/\br="\d+"/,'r="'+row+'"').replace(/\s+(?:hidden|ht|customHeight)="[^"]*"/g,'');
  if(original===data){const width=s=>[...String(s||'')].reduce((n,c)=>n+(/[^\x00-\x7f]/.test(c)?2:1),0),lines=Math.max(1,Math.ceil(width(values.A)/27),Math.ceil(width(values.B)/25),Math.ceil(width(values.F)/17));attrs+=' ht="'+Math.max(14,lines*14)+'" customHeight="1"';}
  const cells=['A','B','C','D','E','F'].map(col=>{const old=original.match(new RegExp('<c\\b([^>]*\\br="'+col+'\\d+"[^>]*?)(?:\\s*/>|>[\\s\\S]*?<\\/c>)'))?.[1]||' r="'+col+row+'"';const a=old.replace(/\br="[A-Z]+\d+"/,'r="'+col+row+'"').replace(/\s+t="[^"]*"/g,'').replace(/\bs="(\d+)"/,(_,id)=>'s="'+(wrapStyles[id]??id)+'"'),v=values[col],f=formulas[col];return '<c'+a+(!f&&typeof v==='string'&&v?' t="inlineStr"':'')+'>'+(f?'<f>'+esc(f)+'</f>':v===null||v===undefined||v===''?'':typeof v==='number'?'<v>'+v+'</v>':'<is><t xml:space="preserve">'+esc(v)+'</t></is>')+'</c>';}).join('');
  return '<row'+attrs+'>'+cells+'</row>';
 };
 let row=1,section=null;const rows=[header],merges=[];
 for(const entry of ledger.entries){
  if(entry.configuration==='excluded'||!costListIncludes(entry))continue;
  if(entry.section!==section){section=entry.section;row++;rows.push(clone(group,row,{A:section}));merges.push('A'+row+':F'+row);}
  row++;entry.row=row;entry.exportRow=row;
  const formula=entry.quantityMode==='module-device-count'&&entry.configuration==='design'?countFormula:entry.key==='cost-29'&&entry.quantityMode!=='confirmed-list'&&entry.configuration==='design'?"'规模计算表'!J39":entry.key==='cost-30'&&entry.quantityMode!=='confirmed-list'&&entry.configuration==='design'?"'规模计算表'!J38":null;
  rows.push(clone(data,row,{A:entry.name,B:projectCostSpec(entry),C:entry.material||'',D:entry.quantity,E:entry.unit,F:entry.brand||''},formula?{D:formula}:{}));
 }
 xml=xml.replace(/<sheetData\b[^>]*>[\s\S]*?<\/sheetData>/,'<sheetData>'+rows.join('')+'</sheetData>').replace(/<dimension\b[^>]*\/>/,'<dimension ref="A1:F'+row+'"/>').replace(/<mergeCells\b[^>]*>[\s\S]*?<\/mergeCells>/,'');
 const merge=merges.length?'<mergeCells count="'+merges.length+'">'+merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join('')+'</mergeCells>':'';
 xml=xml.replace('</sheetData>','</sheetData>'+merge).replace(/<autoFilter\b[^>]*\/>/,'').replace(/<dataValidations\b[^>]*>[\s\S]*?<\/dataValidations>/,'');
 return xml;
}
