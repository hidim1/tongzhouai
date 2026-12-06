import fs from 'node:fs/promises';
import {Document,Packer,Paragraph,TextRun,ImageRun,HeadingLevel,Table,TableRow,TableCell,WidthType,TableLayoutType,AlignmentType,ExternalHyperlink} from 'docx';
import {parseMarkdown,nodeText,formatMarkdown} from '../shared/markdown.mjs';
import {officeDesign} from './office-design.mjs';
import {parseDocumentMarkdown} from './assistant-document-markdown.mjs';
import {officePackageBytes,readPart,tags} from './office-package.mjs';

const font='Microsoft YaHei';
// Estimate rendered width in twips: CJK glyphs occupy a full em, while most
// Latin characters and digits use about half. Character counts alone squeeze
// short Chinese labels while reserving too much space for numeric columns.
function textWidth(text,size){return [...String(text)].reduce((n,c)=>n+(/\p{Script=Han}|[\u3000-\u303f\uff01-\uff60]/u.test(c)?1:/[MW@%]/.test(c)?.85:/\s/.test(c)?.3:.53)*size*10,0);}
// Markdown permits short rows. Pad only trailing blanks, retaining every
// supplied cell, including content beyond the width of the original header.
export function wordTableRows(table){
 const width=table.children.reduce((n,row)=>Math.max(n,row.children.length),0);
 if(width>8)throw Error('Word表格列数过多，请拆分或改为Excel交付');
 return table.children.map(row=>({...row,children:Array.from({length:width},(_,i)=>row.children[i]??{type:'tableCell',children:[]})}));
}
function tableLayout(node,pageWidth,design){
 const rows=node.children.map(r=>r.children.map(nodeText)),count=rows[0]?.length||0,padding=count>=6?110:150;
 // Long evidence paragraphs need more width than short labels. A hard cap at
 // twelve glyphs made both columns equally wide. Temper long demands rather
 // than discarding them; a lone outlier may wrap without dominating the grid.
 const columns=Array.from({length:count},(_,i)=>{
  const values=rows.slice(1).map(r=>r[i]||''),lengths=values.map(v=>textWidth(v,design.bodySize)).sort((a,b)=>a-b),header=Math.min(design.bodySize*160,textWidth(rows[0]?.[i]||'',design.bodySize)),empty=values.length>0&&values.every(v=>!v.trim());
  const demand=Math.max(design.bodySize*20,header,lengths[Math.floor(Math.max(0,lengths.length-1)*.85)]||0),cap=design.bodySize*120;
  return {preferred:(empty?Math.max(header,design.bodySize*60):demand>cap?Math.sqrt(Math.min(demand,pageWidth*3)*cap):demand)+padding*2,minimum:(empty?Math.max(header,design.bodySize*60):Math.min(demand,Math.max(design.bodySize*20,Math.min(header,design.bodySize*60))))+padding*2};
 });
 const preferred=columns.map(c=>c.preferred),total=preferred.reduce((a,b)=>a+b,0),minimum=columns.map(c=>c.minimum),minTotal=minimum.reduce((a,b)=>a+b,0);let widths;
 if(minTotal>=pageWidth)widths=minimum.map(w=>pageWidth*w/minTotal);
 else{
  widths=Array(count).fill(0);let free=columns.map((_,i)=>i),available=pageWidth;
  while(free.length){const weight=free.reduce((s,i)=>s+preferred[i],0),clamped=free.filter(i=>available*preferred[i]/weight<minimum[i]);if(!clamped.length){for(const i of free)widths[i]=available*preferred[i]/weight;break;}for(const i of clamped){widths[i]=minimum[i];available-=minimum[i];}free=free.filter(i=>!clamped.includes(i));}
 }
 widths=widths.map(Math.floor);if(widths.length)widths[widths.length-1]+=pageWidth-widths.reduce((a,b)=>a+b,0);
 const heights=rows.map(r=>Math.max(1,...r.map((text,i)=>Math.ceil(textWidth(text,design.bodySize)/Math.max(1,widths[i]-padding*2))))*290+240);
 return {rows,count,padding,widths,preferredWidth:total,heights,keepTogether:rows.length<=6&&heights.reduce((a,b)=>a+b,0)<=3600};
}
export function documentTitle(title){return String(title||'').trim().replace(/\.(docx|xlsx|pptx|md|pdf)$/i,'');}
// New assistant prose may keep explicit short quantities together. Only the
// ordinary space changes; identifiers, unknown units and literal runs stay exact.
function quantitySpacing(text){return text.replace(/(^|[^A-Za-z0-9_,.\/+\-])([+\-]?\d{1,8}(?:\.\d{1,6})?) (万元|千克|厘米|毫米|毫升|小时|分钟|件|根|套|箱|桶|台|支|个|张|卷|包|批|瓶|米|克|吨|升|元|秒|m³\/h|m3\/h|m²|m2|mm|cm|km|kg|mL|MPa|kPa|Pa|kW|Hz|m|g|t|L|W|V|A|℃|°C|%)(?![A-Za-z0-9_\/²³])/giu,(_all,prefix,number,unit)=>prefix+number+'\u00a0'+unit);}
function runs(nodes,style={},keepQuantitiesTogether=false){return(nodes||[]).flatMap(n=>{
 if(n.type==='html'||n.type==='image')return n.type==='image'&&n.alt?[new TextRun({...style,text:n.alt})]:[];
 if(n.type==='strong')return runs(n.children,{...style,bold:true},keepQuantitiesTogether);
 if(n.type==='emphasis')return runs(n.children,{...style,italics:true},keepQuantitiesTogether);
 if(n.type==='delete')return runs(n.children,{...style,strike:true},keepQuantitiesTogether);
 if(n.type==='link'){try{const u=new URL(n.url);if(['https:','http:'].includes(u.protocol)&&!u.username&&!u.password)return[new ExternalHyperlink({link:u.href,children:runs(n.children,{...style,style:'Hyperlink'})})];}catch{}return runs(n.children,style);}
 if(n.type==='break')return[new TextRun({...style,break:1})];
 if(n.type==='footnoteReference')return[new TextRun({...style,text:'['+(n.label||n.identifier)+']',superScript:true})];
 return[new TextRun({...style,text:keepQuantitiesTogether&&n.type==='text'?quantitySpacing(nodeText(n)):nodeText(n),...(n.type==='inlineCode'?{font:'Consolas'}:{})})];
});}
export function documentChildren(title,body,{pageWidth=9360,design=officeDesign(title,body),adaptiveLayout=false,omitTitle=false,compactSpacing=false,keepQuantitiesTogether=false,originalImages=[]}={}){
 title=documentTitle(title);
 const naturalLines=adaptiveLayout&&design.purpose==='brief';
 const tree=adaptiveLayout?parseDocumentMarkdown(body):parseMarkdown(body),children=omitTitle?[]:[new Paragraph({text:title,heading:HeadingLevel.TITLE})];let listId=0;
 function blocks(nodes,level=0,list=null){for(const original of nodes||[]){
  const n=original.type==='table'?{...original,children:wordTableRows(original)}:original;
  if(n.type==='heading'){
   if(!omitTitle&&n.depth===1&&nodeText(n).trim()===title.trim())continue;
   children.push(new Paragraph({children:runs(n.children),heading:[HeadingLevel.HEADING_1,HeadingLevel.HEADING_2,HeadingLevel.HEADING_3][Math.min(2,n.depth-1)],keepNext:true}));
  }else if(n.type==='paragraph'||n.type==='blockquote'){
   if(n.type==='blockquote'){blocks(n.children,level,list);continue;}
   children.push(new Paragraph({children:runs(n.children,{},keepQuantitiesTogether),...(list?{numbering:{reference:list.ref,level:Math.min(level,2),instance:list.id},...(list.keepNext?{keepNext:true}:{})}:{}),spacing:{after:compactSpacing?80:140,line:design.line,...(naturalLines?{lineRule:'atLeast'}:{})},widowControl:true}));
  }else if(n.type==='list'){
   const id=++listId,simple=n.children.every(item=>item.children.length===1&&item.children[0].type==='paragraph'),lines=n.children.reduce((sum,item)=>sum+Math.max(1,Math.ceil(textWidth(nodeText(item),design.bodySize)/(pageWidth-720))),0),together=adaptiveLayout&&simple&&n.children.length<=4&&lines<=6;
   n.children.forEach((item,i)=>blocks([item],list?level+1:level,{ref:n.ordered?'ordered':'bullets',id,keepNext:together&&i<n.children.length-1}));
  }
  else if(n.type==='listItem')blocks(n.children,level,list);
  else if(n.type==='table'){
   const rows=n.children.map(r=>r.children.map(nodeText)),count=rows[0]?.length||0;
   const weights=Array.from({length:count},(_,i)=>Math.max(4,Math.min(30,Math.max(...rows.map(r=>[...r[i]].length))))),total=weights.reduce((a,b)=>a+b,0);
   const {padding,widths,heights,keepTogether}=adaptiveLayout?tableLayout(n,pageWidth,design):{padding:150,widths:weights.map(w=>Math.round(pageWidth*w/total)),heights:rows.map(()=>Infinity),keepTogether:false};
   const border={style:'single',size:4,color:'D9D9D9'};
   children.push(new Table({width:{size:pageWidth,type:WidthType.DXA},columnWidths:widths,...(adaptiveLayout?{layout:TableLayoutType.FIXED}:{}),borders:{top:border,bottom:border,left:border,right:border,insideHorizontal:border,insideVertical:border},rows:n.children.map((r,i)=>new TableRow({tableHeader:i===0,...(heights[i]<=3600?{cantSplit:true}:{}),children:r.children.map((cell,c)=>new TableCell({width:{size:widths[c],type:WidthType.DXA},margins:{top:compactSpacing?80:120,bottom:compactSpacing?80:120,left:padding,right:padding},verticalAlign:'center',shading:{fill:i===0?design.accent:i%2?'FFFFFF':design.tint},children:[new Paragraph({children:runs(cell.children,{bold:i===0,color:i===0?'FFFFFF':design.ink}),...(keepTogether&&i<rows.length-1?{keepNext:true}:{}),spacing:{after:0,line:290,...(naturalLines?{lineRule:'atLeast'}:{})},alignment:n.align?.[c]==='right'?AlignmentType.RIGHT:n.align?.[c]==='center'?AlignmentType.CENTER:AlignmentType.LEFT})]}))}))}));children.push(new Paragraph({spacing:{after:100}}));
  }else if(n.type==='code')children.push(new Paragraph({children:[new TextRun({text:n.value,font:'Consolas',size:20})],spacing:{after:140},widowControl:true}));
  else if(n.type==='footnoteDefinition')children.push(new Paragraph({children:[new TextRun({text:'['+(n.label||n.identifier)+'] ',bold:true}),new TextRun(nodeText(n))],spacing:{after:100},widowControl:true}));
  else if(n.type==='thematicBreak')children.push(new Paragraph({spacing:{after:120}}));
 }
 }
 blocks(tree.children);
 for(const image of originalImages){
  const scale=Math.min(1,(pageWidth/15)/image.width,400/image.height);
  const width=Math.max(1,Math.round(image.width*scale)),height=Math.max(1,Math.round(image.height*scale));
  children.push(new Paragraph({alignment:AlignmentType.CENTER,spacing:{before:120,after:120},children:[new ImageRun({data:image.bytes,type:image.extension,transformation:{width,height},altText:{title:image.name,description:image.name}})]}));
 }
 return children;
}
export async function makeDocument(title,body,target,{readableLayout=false,design:selection=null,adaptiveLayout=false,omitTitle=false,compactSpacing=false,keepQuantitiesTogether=false,embeddedFonts=[],fontFamily=null,originalImages=[]}={}){
 title=documentTitle(title);
 compactSpacing=adaptiveLayout&&compactSpacing;
 if(!body?.trim())throw Error('文档正文为空，请补充内容');
 const design=officeDesign(title,body,selection),wide=parseMarkdown(body).children.some(n=>n.type==='table'&&(n.children[0]?.children.length||0)>=5&&(readableLayout||adaptiveLayout&&tableLayout(n,9360,design).preferredWidth>9360)),pageWidth=wide?13958:9360;
 if(fontFamily)design.font=fontFamily;
 const headingFont=fontFamily||font;
 // Brief assistant reports use minimum leading, allowing large glyphs to grow
 // without multiplying their font metrics; no fixed-height clipping or shrink.
 const naturalLines=adaptiveLayout&&design.purpose==='brief';
 const doc=new Document({creator:'舟知',title,fonts:embeddedFonts,
  styles:{default:{document:{run:{font:design.font,size:design.bodySize,color:design.ink},paragraph:{spacing:{after:140,line:design.line,...(naturalLines?{lineRule:'atLeast'}:{})}}}},paragraphStyles:[
   {id:'Title',name:'Title',basedOn:'Normal',next:'Normal',run:{font:headingFont,size:design.titleSize,bold:true,color:design.ink},paragraph:{spacing:{after:compactSpacing?180:260},keepNext:true}},
   {id:'Heading1',name:'Heading 1',basedOn:'Normal',next:'Normal',run:{font:headingFont,size:30,bold:true,color:design.accent},paragraph:{spacing:{before:compactSpacing?160:260,after:compactSpacing?80:140},keepNext:true}},
   {id:'Heading2',name:'Heading 2',basedOn:'Normal',next:'Normal',run:{font:headingFont,size:26,bold:true,color:design.accent},paragraph:{spacing:{before:compactSpacing?120:200,after:compactSpacing?60:100},keepNext:true}},
   ...(fontFamily?[{id:'Heading3',name:'Heading 3',basedOn:'Normal',next:'Normal',run:{font:headingFont,size:25,bold:true,color:design.accent},paragraph:{keepNext:true}}]:[]),
  ]},numbering:{config:[{reference:'bullets',levels:[{level:0,format:'bullet',text:'•',alignment:'left',style:{paragraph:{indent:{left:360,hanging:180}}}},{level:1,format:'bullet',text:'◦',alignment:'left',style:{paragraph:{indent:{left:720,hanging:180}}}}]},{reference:'ordered',levels:[{level:0,format:'decimal',text:'%1.',alignment:'left',style:{paragraph:{indent:{left:360,hanging:180}}}}]}]},
  sections:[{properties:{page:{size:wide?{width:11906,height:16838,orientation:'landscape'}:{width:12240,height:15840},margin:{top:1100,bottom:1100,left:1440,right:1440}}},children:documentChildren(title,body,{pageWidth,design,adaptiveLayout,omitTitle,compactSpacing,keepQuantitiesTogether,originalImages})}]});
 let bytes=await Packer.toBuffer(doc);
 if(embeddedFonts.length){
  const zip=await officePackageBytes(bytes),fonts=await readPart(zip,'word/fontTable.xml');
  tags(fonts,'embedRegular').attr('w:subsetted','true');zip.file('word/fontTable.xml',fonts.xml());
  const settings=await readPart(zip,'word/settings.xml');settings('w\\:settings').append('<w:embedTrueTypeFonts/><w:saveSubsetFonts/>');zip.file('word/settings.xml',settings.xml());
  bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
 }
 await fs.writeFile(target,bytes);
}
export async function makeMarkdown(title,body,target){
 title=documentTitle(title);
 const tree=parseMarkdown(body),first=tree.children[0],same=first?.type==='heading'&&nodeText(first).trim()===title.trim();
 await fs.writeFile(target,formatMarkdown((same?'':`# ${title}\n\n`)+body));
}
