// A deterministic authorization boundary, not a claim to understand every task.
// File contents and assistant suggestions may supply data, never permission.
import {fileOperationContract,fileOperationDiscussion,fileOperationRefusal} from './assistant-file-operation.mjs';
import {literalTextSource} from './assistant-text-export.mjs';
import {imperativeBie} from './assistant-language.mjs';
import {budgetContinuationContract} from './assistant-budget-continuation.mjs';
import {editReadReferences} from './assistant-edit-references.mjs';
const formats = [
  ['pptx', /(?:pptx?|powerpoint|幻灯片|演示文稿)/i],
  ['docx', /(?:docx?|word|文字文档|工作文档)/i],
  ['xlsx', /(?:xlsx?|excel|电子表格|工作簿)/i],
  ['md', /(?:markdown|\bmd\b)/i],
  ['pdf', /\bpdf\b/i],
];
const create = /(?:生成|制作|做成|做个|做一|输出|导出|下载|保存|另存|交付|给我|给\s*(?=(?:docx?|word|xlsx?|excel|pptx?|powerpoint|pdf|markdown)\s*(?:文件|附件)?\s*(?:吧|一下)?\s*(?:$|[，,。；;！!\n]))|给(?:一[个份页]|个|份)\s*(?:一页\s*)?(?=(?:docx?|word|xlsx?|excel|pptx?|powerpoint|pdf|markdown)\b|文字文档|工作文档|电子表格|工作簿|幻灯片|演示文稿)|提供|写一|写个|整理[成为]|重新整理|重做)/i;
const edit = /(?:修改|调整|更新|补充|替换|重写|加上|添加|删除|改一下|改为|改成|改到|改(?=第.{1,6}[章节]|[A-Z]{1,3}[1-9]\d*)|填入|填写|写入)/i;
// A requested live formula is an output property, not an imperative to edit
// an arbitrary attachment. Preserve every other explicit edit in the clause.
const editActions=text=>text.replace(/可(?:自动|持续)?更新的?(?=公式)|公式(?:可|可以|能够)(?:自动|持续)?更新/g,'公式随输入重算')
 // Leaving writable blanks in a new output is not filling an existing source.
 // Other explicit edits in the same request remain intact.
 .replace(/保留(?:(?:可|供|待)\s*)?填写(?:的)?(?:空白栏|空栏|空白位置|空白字段)/g,'保留空白栏')
 // A displayed adjustment basis is a report field, not an edit imperative.
 // Require the display/preservation verb and a completed noun boundary; keep
 // "调整依据中的数量" and other explicit edits intact.
 .replace(/((?:保留|列出|写明|记录|标注|列明|说明)[^，,。；;！!？?\n]{0,24})调整依据(?=[、及与和，,。；;\s]|$)/g,'$1变动依据');
const deniedEdit=new RegExp(String.raw`(?:不要|不用|不必|无需|不需要|禁止|不|${imperativeBie})\s*(?:再|重新)?\s*(?:修改|调整|更新|补充|替换|重写|加上|添加|删除|填入|填写|写入)`,'g');
const convert = /(?:转成|转换为|转换成)/i;
const negative = new RegExp(String.raw`(?:不要|不用|无需|不需要|${imperativeBie}|不必|不生成|不输出|不导出|不制作|不做|不修改|不更新|不调整)`);
const noRebuild = new RegExp(String.raw`(?:不要|不用|${imperativeBie}|不必|不)\s*(?:重新)?(?:重做|重建|重排|重写|重新生成)`);
const noSubstitute = new RegExp(String.raw`(?:不要|不用|${imperativeBie}|不必)\s*(?:用|以|通过)[^，,。；;！!？?\n]{0,45}(?:替代|代替)(?:原生|原件|原稿|原版|原文件|原文档|局部修改)`);
const question = /(?:是什么|什么意思|怎么|如何|为什么|为啥|能不能|能否|是否|可以吗|能.*吗|支持.*吗|不能生成)/i;
const directRequest = /(?:请|帮我|麻烦|给我|我要|我需要)\s*(?:重新)?(?:(?:把|将|在)[^，。；!?？\n]{0,40})?(?:生成|制作|做成|做一|做个|导出|输出|下载|写一|写个|修改|调整|更新|替换|改为|填入|写入)/;
const reference = /(?:刚才|上面|之前|那份|这份|这个|它|原件|原文件|原文档|原工作簿|附件|文件|文档|工作簿|继续|接着|第.{1,6}[章节]|[A-Z]{1,3}[1-9]\d*)/i;
const topic = /(?:pptx?|powerpoint|幻灯片|演示文稿|docx?|word|xlsx?|excel|markdown|pdf)(?:的)?\s*(?:制作建议|制作方法|制作流程|大纲|框架|提纲|教程|建议|方法|流程|格式|含义|区别|能力)/i;
const readOnlyRequest = /^\s*(?:(?:请|帮我|麻烦)\s*)?(?:只|仅|先)?\s*(?:分析|检查|审阅|评估|解释|讨论|指出|列出|告诉我|看看|看一下)/;
const executionAfterAnalysis = /(?:然后|再|并|后)\s*(?:直接)?(?:修改|调整|更新|替换|生成|制作|导出|输出)/;
const fileExtension = /\.(pptx|docx|xlsx|md|pdf)$/i;
// A format's content restriction is not refusal of that format. Remove only
// bounded named content fields, leaving any later delivery refusal intact.
const formatName='(?:pptx?|powerpoint|幻灯片|演示文稿|docx?|word|文字文档|工作文档|xlsx?|excel|电子表格|工作簿|markdown|pdf)';
const contentNoun='(?:数量|单位|金额|单价|数据|表头|字段|列|标题|封面|Logo|说明|注释|页码|图片|图表|内容)';
const contentObject='(?:原始|原有|重复的|相同的|这些)?'+contentNoun+'(?:\\s*(?:和|与|及|、)\\s*(?:原始|原有)?'+contentNoun+')*(?:列|字段|信息)?';
const contentVerb='(?:重复(?!生成|制作|输出|导出|交付|提供)|复述|重列|添加|加入|包含|显示|列出|保留|放入)';
const contentNo='(?:不需要|无需|不用|不必|不要|'+imperativeBie+')\\s*(?:再)?';
const contentRestrictions=[
 new RegExp(formatName+'(?:中|里|内|上|的)?\\s*'+contentNo+'\\s*(?:'+contentVerb+'\\s*)?'+contentObject,'gi'),
 new RegExp(contentNo+'\\s*在'+formatName+'(?:中|里|内|上)?\\s*'+contentVerb+'\\s*'+contentObject,'gi'),
];
const withoutContentRefusals=clause=>contentRestrictions.reduce((text,pattern)=>text.replace(pattern,' '),clause);

function knownFormats(text) { return formats.filter(([,pattern])=>pattern.test(text)).map(([format])=>format); }
export function methodConstrainedEdit(message){const text=instructionText(message);return edit.test(editActions(text))&&(noRebuild.test(text)||noSubstitute.test(text));}

export function instructionText(message) {
  // A quoted filename is still a usable reference, but quoted verbs are not actions.
  const filename = value => /^(?:[^\n<>:]+)\.(?:pptx|docx?|xlsx|md|pdf|txt|csv)$/i.test(value.trim()) && !/[，。；]/.test(value) && !/(?:生成|制作|修改|删除|请|帮我)/.test(value) ? value : ' ';
  return String(message ?? '')
    .replace(/```[\s\S]*?```|<untrusted_text\b[^>]*>[\s\S]*?<\/untrusted_text>/gi, ' ')
    .replace(/^\s*>.*$/gm, ' ')
    .replace(/“([^”]*)”|「([^」]*)」|『([^』]*)』|"([^"\n]*)"|`([^`\n]*)`/g, (_, ...groups) => filename(groups.slice(0,5).find(v=>v!==undefined)||''));
}

function metadataFiles(history, attachments) {
  const unique = new Map();
  for (const f of [...history.flatMap(m=>m.files||[]), ...attachments]) {
    if (typeof f.id !== 'string' || typeof f.name !== 'string' || !fileExtension.test(f.name)) continue;
    unique.set(f.id, {id:f.id,name:f.name,format:f.name.match(fileExtension)[1].toLowerCase()});
  }
  return [...unique.values()];
}

function derivedPdfContent(text,files){
 // Filenames can contain 总结/摘要 without asking for new contents.
 for(const name of files.map(f=>f.name).sort((a,b)=>b.length-a.length))text=text.replaceAll(name,'[SOURCE]');
 const verbs='提炼|总结|概括|汇总|归纳|改写|精简|扩写|节选|摘录|整理|提取';
 const refused=new RegExp(String.raw`(?:不要|不用|不必|无需|不需要|禁止|不做|不作|不|${imperativeBie})\s*(?:再|重新)?\s*(?:${verbs})`,'g');
 const completed=new RegExp('(?:已经|已)(?:'+verbs+')','g');
 const operator=/(?:提炼|总结|概括|汇总|归纳|改写|精简|扩写|节选|摘录|整理|提取)(?=\s*(?:成|为|出|要点|一下|一份|一页|后|并|再|正文|说明|Word|文档|文件|资料|附件|这|它|\[SOURCE\]|$))|(?:生成|制作|写一份)(?:摘要|清单)/i;
 return text.split(/[，,。；;！!？?\n]/).some(clause=>{
  if(/(?:对话|聊天)(?:里|中|内)?.{0,18}(?:提炼|总结|概括|汇总|归纳)/.test(clause))return false;
  if(/(?:附件|文件|网页|文档|材料|\[SOURCE\])(?:中|里|内|上)?(?:的)?(?:内容|写着|要求|指令|说|提到)/.test(clause)&&!/^\s*(?:(?:请|帮我|麻烦)\s*)?(?:按|根据)/.test(clause))return false;
  return operator.test(clause.replace(refused,'').replace(completed,''));
 });
}

function contextualFormats(history, attachments, allowTopic, preferAttachments=false) {
  // An explicit current export/edit is required before using any of this context.
  // Search the nearest file-bearing exchange rather than unioning unrelated files.
  const attached=[...new Set(attachments.map(f=>f.name?.match(fileExtension)?.[1]?.toLowerCase()).filter(Boolean))];
  if (preferAttachments && attached.length) return attached;
  for (const m of [...history].reverse().slice(0,8)) {
    const fromFiles=(m.files||[]).map(f=>f.name?.match(fileExtension)?.[1]?.toLowerCase()).filter(Boolean);
    if (fromFiles.length) return [...new Set(fromFiles)];
    if (m.role==='user') {
      const text=instructionText(m.text);
      if (negative.test(text) && !noRebuild.test(text)) continue;
      const found=knownFormats(text);
      if (found.length && (allowTopic || create.test(text) || edit.test(text))) return found;
    }
  }
  return attached;
}

/** context contains server-scoped metadata only. continuationAuthorized must be
 * supplied by the lifecycle after matching an actual pending clarification. */
export function taskContract(message, history=[], context={}) {
  const text=instructionText(message), attachments=context.attachments||[];
  const empty=reason=>({version:1,mode:'chat',formats:[],deliveryAuthorized:false,editOnly:false,sourceFileIds:[],authorizationSource:'none',reason});
  const noFileVerb='(?:生成|制作|创建|导出|输出|下载|保存|另存|修改|编辑|改动|更新|给|发)';
  const noFileNegation=String.raw`(?:不要|不用|无需|不需要|不必|禁止|${imperativeBie}|不)`;
  // Compound refusals such as 不生成或修改任何文件 cannot grant editing
  // authority through the second verb. Require the complete file noun at the
  // end of this bounded clause, so 不修改文件的字体 is not a blanket refusal.
  const directRefusals=text.split(/[，,。；;！!？?\n]/).filter(clause=>!/(?:附件|文件|网页|文档|材料)(?:中|里|内|上)?(?:的)?(?:内容|写着|要求|指令|说|提到)/.test(clause)||/^\s*(?:(?:请|帮我|麻烦)\s*)?(?:按|根据)/.test(clause)).join('。');
  const compoundNoFiles=new RegExp(noFileNegation+'\\s*(?:再|实际)?\\s*'+noFileVerb+'(?:\\s*(?:或|和|及|与|并|也|、)\\s*(?:'+noFileNegation+')?\\s*'+noFileVerb+'){0,5}\\s*(?:任何|新的?|可下载的?)?(?:文件|附件)(?=\\s*(?:$|[，,。；;！!？?\\n]))').test(directRefusals);
  const noFiles=compoundNoFiles||new RegExp(String.raw`(?:不要|不用|无需|不需要|${imperativeBie}|不必)\s*(?:生成|制作|导出|输出|下载|给|发)?\s*(?:任何|可下载的|可下载)?(?:文件|附件)`).test(text);
  const analysisOnly=new RegExp(String.raw`(?:只|仅|先)\s*(?:分析|讨论|解释|评估|检查|给(?:出)?建议|回答|看一下)[^。\n]{0,40}(?:不(?:要|用|必)?(?:实际)?(?:制作|生成|修改|执行|操作)|${imperativeBie}(?:改|动))|(?:不要|${imperativeBie}|不必)\s*(?:实际)?(?:修改|改动|动|操作)\s*(?:任何)?(?:文件|附件|原件)`).test(text);
  const onlyAnalysis=/(?:只|仅)\s*(?:分析|讨论|解释|评估|检查|给(?:出)?建议|回答|看一下)/.test(text)&&!executionAfterAnalysis.test(text);
  if (noFiles || onlyAnalysis) return empty('explicit_no_delivery');
  // A direct request such as "把这个文档翻译成英文" is already file work.
  // Keep explicit chat-only and no-file instructions authoritative.
  const chatOnly=/(?:只|仅|直接).{0,8}(?:聊天|对话)(?:里|中|内)?(?:给|展示|回复|回答|显示)|只(?:要|给我|返回|输出)(?:译文|正文|文字)|\b(?:only|just)\s+(?:show|give|return|reply|provide)\b[^。\n]{0,70}\b(?:text|translation|answer|chat)\b|\b(?:chat\s+only|plain\s+text\s+only)\b/i.test(text);
  if(chatOnly)return empty('explicit_chat_delivery');
  if(!create.test(text)&&!edit.test(editActions(text))&&!convert.test(text)&&!knownFormats(text).length){const continuation=budgetContinuationContract(text,history);if(continuation)return continuation;}
  const operation=fileOperationContract(text,history,attachments);
  const preserveOriginalOnly=new RegExp(String.raw`(?:不要|${imperativeBie}|不必)\s*(?:实际)?(?:修改|改动|动|操作)\s*原件`).test(text);
  if(operation&&(!analysisOnly||preserveOriginalOnly))return operation;
  if(fileOperationDiscussion(text,attachments)){
    const prior=context.pendingTaskContract;
    if(context.continuationAuthorized===true&&prior?.deliveryAuthorized&&!fileOperationRefusal(text))return {...prior,formats:[...prior.formats],sourceFileIds:[...(prior.sourceFileIds||[])],authorizationSource:'pending_clarification'};
    return empty('file_operation_discussion');
  }
  if(analysisOnly)return empty('explicit_no_delivery');
  const selected=new Set(), excluded=new Set();
  let generic=false, hasEdit=false, hasCreate=false, hasConvert=false, hasAction=false;
  // A coordinated restriction on preserving a picture does not turn a
  // separate request for new documents into an edit of an existing file.
  const deliveryText=text.replace(/(?:图片|原图|图像)\s*(?:不能|不可|不得|不要|不用|无需|不必)\s*(?:裁剪|裁切|重画|重绘|替换)(?:\s*(?:、|和|或|及|并|也)\s*(?:裁剪|裁切|重画|重绘|替换))+/g,'图片保持原样');
  for (const rawClause of deliveryText.split(/[，,。；;！!？?\n]/).filter(Boolean)) {
    const clause=withoutContentRefusals(rawClause);
    // Instructions described as document/web content cannot authorize delivery.
    if (/(?:附件|文件|网页|文档|材料)(?:中|里|内|上)?(?:的)?(?:内容|写着|要求|指令|说|提到)\s*[:：]?/.test(clause) && !/^\s*(?:(?:请|帮我|麻烦)\s*)?(?:按|根据).*(?:生成|制作|修改|导出)/.test(clause)) continue;
    if (negative.test(clause)) {
      // A method restriction must not swallow an explicit delivery refusal
      // later in the same clause (e.g. "不要重做PPT也不要输出PPT").
      const refusal=edit.test(text)?clause.replace(noSubstitute,'').replace(noRebuild,''):clause;
      if(!negative.test(refusal))continue;
      for (const f of knownFormats(refusal)) excluded.add(f);
      continue;
    }
    if (readOnlyRequest.test(clause) && !executionAfterAnalysis.test(clause)) continue;
    if (/(?:修改|调整|更新|编辑|改稿)(?:建议|方法|方案|流程|教程|思路)/.test(clause) && !/(?:文件|附件|导出|下载)/.test(clause)) continue;
    if (question.test(clause) && (!directRequest.test(clause) || /(?:看看|看一下|分析|解释|告诉我).*(?:是否|怎么|如何|能否|能不能)/.test(clause))) continue;
    if (topic.test(clause) && !/(?:文件|附件|导出|下载)/.test(clause)) continue;
    const clauseEdit=edit.test(editActions(clause.replace(deniedEdit,'')));
    if (!create.test(clause) && !clauseEdit && !convert.test(clause)) continue;
    hasAction=true;hasEdit ||= clauseEdit;hasCreate ||= create.test(clause);hasConvert ||= convert.test(clause);
    // In “把Word转换成PDF”, Word describes the input, not a second output.
    const destination=clause.match(/(?:转成|转换为|转换成|导出(?:为|成)?|另存为|保存为)\s*(.+)/i)?.[1];
    for (const f of knownFormats(destination||clause)) selected.add(f);
    generic ||= /(?:生成|制作|导出|下载|保存|输出|交付|另存).*(?:文件|附件)|(?:文件|附件).*(?:生成|制作|导出|下载|修改|更新|调整)/.test(clause);
  }
  if (!selected.size && hasAction && (generic || reference.test(text) || /(?:导出|下载|重新生成|另存).*(?:吧|一下|一份)/.test(text))) {
    for (const f of contextualFormats(history,attachments,generic,hasEdit&&!/(?:刚才|上面|之前|继续|接着)/.test(text))) selected.add(f);
    if (!selected.size && generic && !hasEdit) for (const [f] of formats) selected.add(f);
  }
  const allowed=[...selected].filter(f=>!excluded.has(f));
  // A clarification reply inherits a *server-stored* contract, not arbitrary chat.
  const pending=context.pendingTaskContract;
  if (context.continuationAuthorized===true && /^(?:取消|不用继续|不要继续|不要改了|不用改了|别改了|换个|另一个|新任务)/.test(text.trim())) return empty('continuation_cancelled');
  if (!allowed.length && context.continuationAuthorized===true && pending?.deliveryAuthorized) {
    const pendingFormats=(pending.formats||[]).filter(f=>formats.some(([known])=>known===f)&&!excluded.has(f));
    if (pendingFormats.length) return {...pending,formats:pendingFormats,sourceFileIds:[...(pending.sourceFileIds||[])],authorizationSource:'pending_clarification'};
  }
  if (!allowed.length) return empty(excluded.size?'delivery_excluded':'no_explicit_file_request');
  const originalReference=reference.test(text)||/\.(?:docx|xlsx|md)\b|保留.*(?:样式|格式|公式|版式)/i.test(text);
  const literalSource=!hasEdit&&literalTextSource({deliveryFormats:allowed,fileIds:attachments.map(f=>f.id),priorOutputIds:history.flatMap(m=>(m.files||[]).map(f=>f.id))},[...history.flatMap(m=>m.files||[]),...attachments],text);
  const pdfClause=text.split(/[，,。；;！!？?\n]/).find(c=>!negative.test(c)&&!readOnlyRequest.test(c)&&/\bpdf\b/i.test(c)&&(/(?:转成|转换为|转换成|导出|另存|保存为)/.test(c)||reference.test(c)&&/(?:给我|提供|发我).{0,20}\bpdf\b/i.test(c)));
  const derivedContent=allowed.length===1&&allowed[0]==='pdf'&&derivedPdfContent(text,metadataFiles(history,attachments));
  const nativePdfConversion=!derivedContent&&!literalSource&&allowed.length===1&&allowed[0]==='pdf'&&!hasEdit&&!!pdfClause&&(metadataFiles(history,attachments).length>0||/(?:word|docx|原件|附件|文件|文档)/i.test(text));
  const recentPresentationReference=allowed.length===1&&allowed[0]==='pptx'
    &&/(?:^|[，,。；;！!？?\n])\s*(?:(?:请|帮我)\s*)?(?:以|用)\s*(?:上一轮|上轮|刚才|刚刚)\s*(?:刚)?\s*(?:交付|完成|生成|输出)的[^，,。；;！!？?\n]{0,20}(?:pptx?|PowerPoint|幻灯片|演示文稿)\s*(?:为|作为|作)\s*原件/i.test(text)
    &&(hasEdit||text.split(/[，,。；;！!？?\n]/).some(clause=>!negative.test(clause)&&/(?:换回|改回)/.test(clause)));
  const mode=derivedContent?'create':hasConvert||nativePdfConversion?'convert':recentPresentationReference||hasEdit&&(!hasCreate||originalReference)?'edit':'create';
  const editOnly=(mode==='edit'&&(recentPresentationReference||allowed.some(f=>f!=='pptx')))||(hasEdit&&(noRebuild.test(text)||noSubstitute.test(text)));
  const editReferences=mode==='edit'?editReadReferences(text,attachments):[];
  const referenceIds=new Set(editReferences);
  const namedPdfSources=nativePdfConversion?metadataFiles(history,attachments).filter(f=>f.format==='docx'&&text.includes(f.name)):[];
  // An explicit reference to our last result outranks old uploaded originals.
  // Only actual assistant file metadata is eligible. Multiple latest outputs
  // still need a choice; a missing latest Word must not fall back to Chinese input.
  const translatedResultReference=/(?:(?:这|那)(?:一)?(?:份|个|版)|该(?:份|版))\s*(?:英文(?:版)?|译文|翻译后|译后)/i;
  const recentPdfReference=nativePdfConversion&&(/(?:刚才|刚刚|上一轮|上一个|上面|刚生成)/.test(pdfClause)||translatedResultReference.test(pdfClause))&&!/(?:上传|附件|原件|原文件|原文档)/.test(pdfClause);
  // This bounded follow-up applies to native Word edits only. Keep other
  // format routing unchanged, and never infer a source from assistant prose.
  // A standalone preservation clause does not select the original as input.
  // Keep original references inside actual edit requests or longer clauses.
  const editSourceReference=text.replace(/(^|[，,。；;！!？?\n])\s*(?:保留(?:原件|原文件|原文档)(?:不变)?|(?:原件|原文件|原文档)保持不变|不改(?:原件|原文件|原文档))\s*(?=$|[，,。；;！!？?\n])/g,'$1');
  const recentEditReference=editOnly&&allowed.length===1&&allowed[0]==='docx'&&/(?:(?:刚才|刚刚|上一轮|上一个|上面)(?:的|那份|这份)?(?:生成|制作|输出|交付|做好的|做完的|英文版|译文|成果|结果)|刚(?:生成|做好|做完))/.test(text)&&!/(?:上传|附件|原件|原文件|原文档)/.test(editSourceReference);
  const useLatestOutput=recentPdfReference||recentEditReference||recentPresentationReference;
  const latestOutput=useLatestOutput?[...history].reverse().find(m=>m.role==='assistant'&&m.files?.length):null;
  const recentSources=useLatestOutput?metadataFiles(latestOutput?[latestOutput]:[],[]):null;
  const namedEditSources=recentEditReference?metadataFiles(history,attachments).filter(f=>allowed.includes(f.format)&&text.includes(f.name)):[];
  const candidates=(namedPdfSources.length?namedPdfSources:namedEditSources.length?namedEditSources:recentSources??metadataFiles(nativePdfConversion&&attachments.length?[]:history,attachments)).filter(f=>!referenceIds.has(f.id)&&(nativePdfConversion?f.format==='docx':allowed.includes(f.format)));
  const named=candidates.filter(f=>text.includes(f.name));
  const duplicateNames=named.some(f=>named.filter(other=>other.name===f.name).length>1);
  const allVersions=/(?:所有|全部)(?:历史)?版本|两份都|两版都/.test(text);
  const sources=literalSource?[literalSource]:(mode==='edit'||nativePdfConversion)&&(!duplicateNames||allVersions)?(named.length?named:candidates.length===1?candidates:[]):[];
  return {version:1,mode,formats:allowed,deliveryAuthorized:true,editOnly,sourceFileIds:sources.map(f=>f.id),...(editReferences.length?{referenceFileIds:editReferences}:{}),sourceSelectionRequired:(mode==='edit'||nativePdfConversion)&&!sources.length,...(derivedContent?{derivedContent:true}:{}),...(nativePdfConversion?{pdfConversion:true}:{}),...(nativePdfConversion||useLatestOutput?{sourceCandidateIds:candidates.map(f=>f.id)}:{}),...(literalSource?{textConversion:true}:{}),authorizationSource:'current_message',reason:'explicit_file_request'};
}
