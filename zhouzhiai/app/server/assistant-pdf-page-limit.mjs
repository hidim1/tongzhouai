import {instructionText} from './assistant-task-contract.mjs';
import {imperativeBie} from './assistant-language.mjs';
const refusedSinglePage=new RegExp(`(?:不要|不用|不必|无需|不要求|不需要|禁止|${imperativeBie})\\s*(?:(?:再|生成|制作|输出|把|将)\\s*){0,2}(?:pdf\\s*(?:说明|摘要|报告|文件|清单|文档)?\\s*)?(?:(?:限制为|压缩成|控制在)\\s*)?(?:一|1)\\s*页`,'i');

// Bounded explicit generated-PDF requests. Source quotes, filenames, Word page
// limits and source page references never become a PDF pagination instruction.
export function generatedPdfPageLimit(messages){
 let limit=null;
 for(const message of Array.isArray(messages)?messages:[messages]){
  for(const clause of instructionText(message).replace(/\S+\.pdf\b/gi,'[SOURCE]').split(/[，,。；;！!？?\n]/)){
   if(/(?:附件|文件|网页|文档|资料|单据)(?:中|里|内|上)?(?:的)?(?:内容|写着|要求|指令|说|提到)/.test(clause))continue;
   if(/pdf\b[^，。；\n]{0,16}(?:允许分页|不限页数|不限制页数|无需一页|不用一页)/i.test(clause)){limit=null;continue;}
   if(refusedSinglePage.test(clause)){limit=null;continue;}
   if(/(?:一|1)\s*页\s*(?:的\s*)?pdf\b|pdf\b\s*(?:说明|摘要|报告|文件|清单|文档)?\s*(?:控制在|限制为|限为|保持在|限|为)?\s*(?:一|1)\s*页/i.test(clause))limit=1;
  }
 }
 return limit;
}

export function assertPdfPageLimit(pageCount,limit){
 if(limit===null||limit===undefined)return;
 if(limit!==1)throw Error('PDF页数要求无效');
 if(!Number.isSafeInteger(pageCount)||pageCount<1||pageCount>limit)throw Object.assign(Error('要求的一页PDF尚未达成（实际'+pageCount+'页），文件未交付；请允许分页或精简内容后继续。'),{code:'PDF_PAGE_LIMIT_FAILED',requiredPages:limit,actualPages:pageCount});
}
