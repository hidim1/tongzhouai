import {instructionText} from './assistant-task-contract.mjs';
import {imperativeBie} from './assistant-language.mjs';

const counts={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
const denied=new RegExp(String.raw`(?:不要|不用|不必|无需|不需要|禁止|先不|暂不|不是(?:让|要|要求)你(?:去)?|${imperativeBie})\s*(?:再|先|实际|完整|全部)?\s*(?:读取|读完|阅读|审阅|核对|检查|逐份|读|看)`);
const reported=/(?:附件|文件|网页|文档|材料)(?:中|里|内|上)?(?:的)?(?:内容|写着|要求|指令|说|提到)/;
const partial=/(?:附件|资料|文件|文档)(?:中|里|内)(?:的)?(?:一份|一个|第|其中|任意)|(?:附件|资料|文件|文档)(?:之一|的(?:摘要|目录|预览|第.{0,8}[页章节段]|一部分|部分))|(?:只|仅)(?:完整)?(?:读取|阅读|读|审阅|核对|看).{0,35}(?:第.{0,8}[页章节段]|一页|一段|片段|摘要|目录)/;
const quantified=/([1-9]\d?|[一二两三四五六七八九十])(?:份|个)[^，,。；;！!？?\n]{0,8}?(?:附件|文件|文档|资料|说明书|手册|工作簿|表格)/g;

// This only strengthens completion evidence; it grants no file access/edit
// authority. Ambiguous named subsets/count mismatches stay with scoped plans.
export function completeReadIds(job){
 if(job.taskContract?.fileOperation?.completeSource)return [...new Set(job.taskContract.sourceFileIds||[])];
 const ids=[...new Set(job.fileIds||[])];if(!ids.length)return [];
 // Unlike edit-source resolution this check never needs a quoted filename.
 // Even a filename containing imperative words remains data, not a read order.
 const text=instructionText(String(job.message??'').replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"|`[^`\n]*`/g,' '));
 // A conflicting refusal can refer to a named subset that this ID-only rule
 // cannot safely resolve. Leave it to an explicit scoped plan/clarification.
 if(denied.test(text))return [];
 for(const clause of text.split(/[，,。；;！!？?\n]/).filter(Boolean)){
  if(denied.test(clause)||partial.test(clause))continue;
  if(reported.test(clause)&&!/^\s*(?:请|帮我|麻烦)?\s*(?:按|根据)/.test(clause))continue;
  if(/(?:是否需要|需不需要|要不要|怎么|如何).{0,12}(?:完整|逐份|从头到尾)|需要.{0,20}(?:完整|全部).{0,12}(?:读取|读完|核对|审阅).{0,30}吗/.test(clause))continue;
  const requested=[...clause.matchAll(quantified)].map(m=>counts[m[1]]||Number(m[1]));
  if(requested.length&&(!requested.every(n=>n===ids.length)||requested.length!==1))continue;
  const universal=/(?:所有|全部)(?:附件|资料)|附件所有正文|逐份/.test(clause);
  const complete=/完整(?:读取|阅读|读完|审阅|核对)|从头到尾(?:读|看)|都(?:要|需|须|需要)?读完|全部读完/.test(clause);
  if(universal||complete&&(ids.length===1||requested.length===1))return ids;
 }
 return [];
}
