import {parseMarkdown} from '../shared/markdown.mjs';
import {instructionText} from './assistant-task-contract.mjs';

// Only a direct, short shared annotation clause creates this requirement.
// Each generated file must actually display it; names and PPT notes do not.
export function sharedAnnotationIssues(draft,job){
 if(job.editOnly)return[];
 const direct=instructionText([job.message,...(job.guidance||[]).map(g=>g.message)].join('\n'));
 const normalize=s=>String(s??'').normalize('NFKC').replace(/[\s，、。；：,;:（）()“”‘’"']/gu,'');
 const annotations=[...direct.matchAll(/(?:^|[。；，,\n])\s*(?:这)?(?:两份(?:文件)?|每份(?:文件)?|所有(?:文件|成果)|各(?:文件|成果))(?:都|均)?\s*(?:注明|标明|标注|写明)\s*[：:]?([^。；;！？!?\n]{1,40})(?=[。；;！？!?\n]|$)/gu)].map(m=>m[1].trim()).filter(v=>v&&normalize(v)&&!/(?:请|必须|不要|并(?:且|在|把)|放在|另加|另写|同时)/.test(v));
 if(!annotations.length)return[];
 return (draft.files||[]).filter(f=>['docx','xlsx','pptx','pdf','md'].includes(f.format)&&(!job.deliveryFormats||job.deliveryFormats.includes(f.format))).flatMap(f=>{
  const visible=f.format==='pptx'?(f.presentation?.slides||[]).flatMap(s=>s.layout==='canvas'?(s.elements||[]).flatMap(e=>e.kind==='text'?[e.text]:e.kind==='table'?[...(e.headers||[]),...(e.rows||[]).flat()]:[]):[s.title,s.subtitle,...(s.paragraphs||[]),...(s.tableHeaders||[]),...(s.tableRows||[]).flat(),...(s.columns||[]).flatMap(c=>[c.heading,c.body])]):[...(['docx','xlsx','pdf'].includes(f.format)?[f.title]:[]),f.body,...(f.format==='xlsx'?(f.workbook?.sheets||[]).flatMap(s=>[s.name,...(Array.isArray(s.rows)?s.rows.flat().filter(v=>typeof v==='string'):[])]):[])];
  const content=normalize(visible.join(' '));return annotations.filter(v=>!content.includes(normalize(v))).map(v=>`${f.format}成果的可见内容缺少“${v}”标注`);
 });
}

// Authoring correction, before task audit; never used by source conversion or
// native edits. CommonMark itself, explicit escapes, examples and links stay as-is.
export function normalizeDocumentDraft(result){
 const repairs=[];
 const files=(result.files||[]).map((file,index)=>{
  if(!['docx','pdf'].includes(file.format)||typeof file.body!=='string')return file;
  const edits=[];
  function walk(node){
   if(['code','inlineCode','html','link','image','definition','blockquote'].includes(node.type))return;
   if(node.type==='paragraph'){
    const first=node.children?.[0],start=first?.position?.start?.offset,end=first?.position?.end?.offset;
    if(first?.type==='text'&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)){
     const raw=file.body.slice(start,end),match=raw.match(/^\*\*([0-9]{1,20})([：:])\*\*(?=[\u3400-\u9fff])/u);
     if(match)edits.push({start,end:start+match[0].length,text:'**'+match[1]+'**'+match[2]});
    }
   }
   for(const child of node.children||[])walk(child);
  }
  walk(parseMarkdown(file.body));if(!edits.length)return file;
  let body=file.body;for(const edit of edits.sort((a,b)=>b.start-a.start))body=body.slice(0,edit.start)+edit.text+body.slice(edit.end);
  repairs.push({fileIndex:index,numericLabelEmphasis:edits.length});return {...file,body};
 });
 return{draft:repairs.length?{...result,files}:result,repairs};
}
