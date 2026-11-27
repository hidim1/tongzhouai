import path from 'node:path';
import {instructionText} from './assistant-task-contract.mjs';

// A small full-clause grammar, not a general interpretation of conversion.
// Unknown wording keeps the normal workflow; it never loses extra requirements.
const action=/^(?:(?:请|帮我|麻烦|直接|再|也)\s*)*(?:(?:把|将)\s*)?(?:(?:这份|这个|该|当前|刚才(?:生成的|翻译的|的)?|上面(?:生成的|的)?|上一轮的|原件|原文件|文档|文件|附件|英文版|Word|DOCX|\[SOURCE\])\s*)*(?:转成|转换为|转换成|导出(?:为|成)?|另存为|保存为|(?:再|也)?(?:给我|提供|发我))\s*(?:一份|一版|一个)?\s*PDF(?:文件|版本|版)?\s*(?:即可|就好|吧|就行)?$/i;
const item='(?:内容|正文|文字|版式|样式|格式|图片|表格|公式|页眉|页脚|页码)';
const preserve=new RegExp('^(?:并|同时|且)?(?:请)?(?:保留|保持|确保)(?:相同|原有|原来的|原)?'+item+'(?:(?:和|及|与|、)'+item+')*(?:保持)?(?:不变)?$');
const unchanged=/^(?:(?:不要|不用|无需|不必|不)(?:再|重新)?(?:翻译|改写|修改|重排|重做|重建)(?:正文|原文|内容|原件|格式)?|原(?:件|文件)(?:保留|保持不变|不修改)|不联网|不要联网|不用联网|谢谢)$/;
export function pureNativePdfSource(job,files){
 const c=job.taskContract;
 if(job.interactionMode==='chat'||job.editOnly||job.analysisMode==='audit'||job.guidance?.length||!c?.pdfConversion||c.sourceSelectionRequired||c.sourceFileIds?.length!==1||job.deliveryFormats?.length!==1||job.deliveryFormats[0]!=='pdf')return null;
 const permitted=new Set([...(job.fileIds||[]),...(job.priorOutputIds||[])]),id=c.sourceFileIds[0];if(!permitted.has(id))return null;
 const candidates=files.filter(f=>f.id===id);if(candidates.length!==1)return null;const source=candidates[0];
 if(!/\.docx$/i.test(source.name)||path.extname(source.path||'').toLowerCase()!=='.docx')return null;
 const clauses=instructionText(job.message).replaceAll(source.name,'[SOURCE]').split(/[，,。；;！!？?\n]/).map(c=>c.trim()).filter(Boolean);
 if(!clauses.length||clauses.filter(c=>action.test(c)).length!==1||clauses.some(c=>!action.test(c)&&!preserve.test(c)&&!unchanged.test(c)))return null;
 return source;
}
