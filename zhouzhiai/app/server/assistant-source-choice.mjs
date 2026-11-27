import {instructionText} from './assistant-task-contract.mjs';

export const sameNameImageQuestion='有多张同名图片。请选择其中一份，回复序号即可。确认前会停在文件名核对这一步。';

// Some edit requests explicitly require a metadata-only choice before use.
// Keep the displayed upload order fixed until the user answers.
export function imageChoicesBeforeRead(message,contract,files){
 if(contract.mode!=='edit'||!contract.formats?.includes('pptx'))return null;
 const text=instructionText(message);
 if(!text.split(/[。；;！!\n]/).some(clause=>
  /(?:如果|若|发现|遇到)[^。；;\n]{0,28}(?:同名|文件名(?:完全)?相同)[^。；;\n]{0,32}(?:先|首先)(?:请)?\s*(?:问我|询问我|让我选|向我确认)/.test(clause)
  &&!/(?:附件|文件|网页|文档|材料)(?:中|里|内)?(?:写着|说|提到|要求)/.test(clause)))return null;
 const groups=new Map(),references=new Set(contract.referenceFileIds||[]);
 for(const file of files){
  if(!references.has(file.id)||!/\.(?:png|jpe?g)$/i.test(file.name))continue;
  if(!groups.has(file.name))groups.set(file.name,[]);
  groups.get(file.name).push({id:file.id,name:file.name,size:file.size});
 }
 const ambiguous=[...groups.values()].filter(group=>group.length>1);
 if(!ambiguous.length)return null;
 const [group]=ambiguous;
 return {choices:ambiguous.length===1&&group.length<=4?group:[]};
}

export function clarifiedImageReference(reply,choices,candidates){
 const ordinal=String(reply).normalize('NFKC').trim().match(/^(?:(?:请)?\s*(?:选|选择|用|使用)\s*)?第?([1-4一二三四两])\s*(?:份|项|张|号)?[。！!]?$/);
 return ordinal?clarifiedSource(ordinal[1],choices,candidates):null;
}

export function imageReferenceChoiceEvidence(job){
 const {imageReferenceChoice:choice,clarificationHistory:history}=job.checkpoint||{};
 if(!choice?.selectedId||!job.fileIds?.includes(choice.selectedId))return undefined;
 const ordinal=choice.choices.findIndex(f=>f.id===choice.selectedId);
 if(ordinal<0||choice.choices.some(f=>f.id!==choice.selectedId&&!job.readExcludedFileIds?.includes(f.id)))return undefined;
 const resolved=history?.find(item=>item.id&&item.question?.startsWith(sameNameImageQuestion+'\n')&&clarifiedImageReference(item.answer,choice.choices,choice.choices)?.id===choice.selectedId);
 const answered=Date.parse(resolved?.answeredAt),asked=Date.parse(resolved?.createdAt);
 if(!(asked<=answered)||job.files?.some(f=>!(Date.parse(f.createdAt)>=answered)))return undefined;
 return {kind:'server_metadata_clarification',question:resolved.question,askedAt:resolved.createdAt,answer:resolved.answer,answeredAt:resolved.answeredAt,selectedOrdinal:ordinal+1,selectedId:choice.selectedId,note:'程序先用文件名元数据提出同名选择问题，收到有效序号后才开放所选图片。该记录仅证明澄清和选择过程，成果仍需独立核对。'};
}

// Resolve only an explicit answer to the current, server-stored source question.
// Filenames and displayed ordinals are metadata; attachment contents never choose.
export function clarifiedSource(reply,choices,candidates){
 const text=String(reply||'').trim(),lead=/^(?:(?:请|我|那|就|还是|这次|确认)\s*)?(?:(?:先|只)\s*)?(?:用|选|选择|处理|翻译|导出|要)?\s*$/,tail=/^(?:(?:吧|就好|即可|就行|好了|请继续|继续|继续处理)\s*)?$/;
 if(/[?？]/.test(text))return null;
 const named=part=>candidates.filter(f=>{
  if(typeof f.name!=='string'||!f.name)return false;
  const at=part.indexOf(f.name);if(at<0)return false;
  const before=part.slice(0,at).trim().replace(/[“"「『]$/u,'').trim(),after=part.slice(at+f.name.length).trim().replace(/^[”"」』]/u,'').trim();
  return lead.test(before)&&tail.test(after);
 });
 const exact=named(text);if(exact.length===1)return exact[0];if(exact.length>1)return null;
 const selected=new Set(),denied=new Set();
 for(const raw of text.split(/[，,。；;！!？?\n]/).filter(Boolean)){
  if(/^\s*(?:不要|不用|不选|不是|先不|暂不|别)/.test(raw)){
   const excluded=clarifiedSource(raw.replace(/^\s*(?:不要|不用|不选|不是|先不|暂不|别)\s*/,''),choices,candidates);if(excluded)denied.add(excluded.id);continue;
  }
  if(/不要|不用|不选|不是|先不|暂不|别|什么|怎么|为何|为什么|区别|意思|是否|哪一|哪个/.test(raw))continue;
  const names=named(raw.trim());if(names.length===1){selected.add(names[0].id);continue;}if(names.length>1)continue;
  const part=raw.normalize('NFKC').trim(),ordinal=part.match(/^(?:(?:请|我|那|就|还是|这次|确认)\s*)?(?:(?:先|只)\s*)?(?:用|选|选择|处理|翻译|导出|要)?\s*第?([1-4一二三四两])\s*(?:份|个|项|号)?\s*(?:文件|文档|附件|说明书|手册|Word|PDF)?\s*(?:吧|就好|即可|就行|好了|请继续|继续|继续处理)?$/i),english=part.match(/^(?:please\s+)?(?:(?:use|choose|select)\s+)?(?:the\s+)?(first|second|third|fourth|1st|2nd|3rd|4th)(?:\s+(?:file|one|document))?$/i);
  const token=ordinal?.[1]||english?.[1]?.toLowerCase(),index=token?({'一':1,'二':2,'两':2,'三':3,'四':4,first:1,second:2,third:3,fourth:4}[token]||Number(token[0])):0;
  const choice=choices.slice(0,4)[index-1];if(choice&&candidates.some(f=>f.id===choice.id))selected.add(choice.id);
 }
 return selected.size===1&&!denied.has([...selected][0])?candidates.find(f=>f.id===[...selected][0])||null:null;
}
