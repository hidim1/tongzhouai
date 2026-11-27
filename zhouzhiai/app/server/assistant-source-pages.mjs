// Only actual page-view coverage supplies pagination. Attachment prose may
// quote an older document's page, but cannot create pages in the current file.
export const sourcePageCitationVersion=1;
export const sourcePageCitationInstructions='核对来源标注也要覆盖PPT的notes。当前附件的实际页数来自真实页面覆盖记录；资料转述的原始文件第8页，不等于当前附件存在第8页。引用当前文件时用实际存在的页码；引用转述时明确“当前文件第1页转述的原始说明第8页”，不能把历史来源页码挂到当前文件名下。没有核实的定位不要编造，也不能删除有效来源来掩盖错误。';

function sourcePages(snapshot,coverage){
 const rows=(snapshot?.files||[]).flatMap(f=>{const total=coverage?.[f.id]?.total;return typeof f.name==='string'&&/\.(pdf|docx|pptx)$/i.test(f.name)&&Number.isSafeInteger(total)&&total>0&&total<=5000?[{id:f.id,name:f.name,total}]:[];});
 // A duplicated filename with different verified lengths is ambiguous.
 return rows.filter(f=>!rows.some(g=>g.name===f.name&&g.total!==f.total)).filter((f,i,a)=>a.findIndex(g=>g.name===f.name)===i);
}
function presentationStrings(draft){
 const strings=[];
 for(const [fileIndex,file] of (draft?.files||[]).entries()){
  if(file.format!=='pptx'||!file.presentation)continue;
  for(const [slideIndex,slide] of (file.presentation.slides||[]).entries()){
   const add=(field,text)=>{if(typeof text==='string')strings.push({fileIndex,slide:slideIndex+1,field,text});};
   add('notes',slide.notes);add('title',slide.title);
   for(const e of slide.elements||[]){add('element:'+e.id,e.text);for(const value of [...(e.headers||[]),...(e.rows||[]).flat()])add('table:'+e.id,value);}
  }
 }
 return strings;
}
export function sourcePageCitationCheck(draft,snapshot,coverage){
 const sources=sourcePages(snapshot,coverage),problems=[];
 // Deliberately scoped to direct Chinese page locators after a known filename.
 // Do not attach arbitrary later numbers or a different historical title.
 const direct=/^[\s"'“”「」『』《》（(:：]*((?:第\s*)?\d{1,5}(?:\s*[-–—~～至到]\s*(?:第\s*)?\d{1,5})?\s*页(?:\s*(?:和|及|、|,|，)\s*(?:第\s*)?\d{1,5}(?:\s*[-–—~～至到]\s*(?:第\s*)?\d{1,5})?\s*页)*)/u;
 for(const item of presentationStrings(draft))for(const source of sources){
  let from=0,at;
  while((at=item.text.indexOf(source.name,from))!==-1){
   from=at+source.name.length;const locator=item.text.slice(from).match(direct)?.[1];if(!locator)continue;
   const pages=[...locator.matchAll(/\d{1,5}/g)].map(m=>Number(m[0]));
   for(const page of new Set(pages.filter(n=>n<1||n>source.total)))problems.push({fileIndex:item.fileIndex,slide:item.slide,field:item.field,sourceId:source.id,sourceName:source.name,actualPageCount:source.total,citedPage:page});
  }
 }
 return {version:sourcePageCitationVersion,verifiedSourcePageCounts:sources,problems};
}
