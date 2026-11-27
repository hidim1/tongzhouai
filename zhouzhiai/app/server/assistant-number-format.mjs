import {instructionText} from './assistant-task-contract.mjs';
// Formatting for new assistant workbooks only. It never rounds stored values,
// changes source files, or treats an attachment name/quoted text as authority.
export function twoDecimalNumbers(job,files=[]){
 let text=[job.message,...(job.guidance||[]).map(g=>g.message)].join('\n');
 for(const f of [...files].filter(f=>f.name).sort((a,b)=>b.name.length-a.name.length))text=text.replaceAll(f.name,'[FILE]');
 text=instructionText(text);
 return text.split(/[，,。；;\n]/).some(clause=>{
  if(/(?:不要|不用|无需|不必|禁止|不需要|不想|别).{0,10}(?:显示|保留|统一|格式)/.test(clause))return false;
  // An explicitly money-only request keeps ordinary quantity formatting.
  if(/(?:金额|单价|价格|费用|成本)/.test(clause)&&!/(?:全部|所有|数量|数值|数字)/.test(clause))return false;
  return /(?:显示|展示|保留)(?:为)?\s*(?:两|2)\s*位小数/.test(clause);
 });
}
