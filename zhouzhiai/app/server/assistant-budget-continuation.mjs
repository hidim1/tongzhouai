// A current request to continue doing the budget may refer to the actual
// workbook just delivered. Prose claiming a file exists is never a source.
export function budgetContinuationContract(text,history){
 if(!/(?:继续|接着)\s*(?:帮我)?\s*做\s*(?:采购|会务|活动)?预算\s*(?:吧|一下)?\s*(?=$|[，,。；;！!\n])/.test(text))return null;
 if(/(?:不要|不用|不必|无需|不需要|别|不|取消|停止)\s*(?:再)?\s*(?:继续|接着)/.test(text)||/建议|方法|教程|思路|解释|讨论|评估|怎么|如何|为什么|是否|能否|能不能|可以吗|聊|说说/.test(text))return null;
 const latest=[...history].reverse().slice(0,8).find(m=>m.role==='assistant'&&Array.isArray(m.files)&&m.files.length);
 const candidates=[...new Map((latest?.files||[]).filter(f=>typeof f.id==='string'&&f.id&&typeof f.name==='string'&&/预算.*\.xlsx$/i.test(f.name)).map(f=>[f.id,{id:f.id,name:f.name}])).values()];
 if(!candidates.length)return null;
 return{version:1,mode:'edit',formats:['xlsx'],deliveryAuthorized:true,editOnly:true,sourceFileIds:candidates.length===1?[candidates[0].id]:[],sourceCandidateIds:candidates.map(f=>f.id),sourceSelectionRequired:candidates.length!==1,authorizationSource:'current_message',reason:'explicit_budget_continuation'};
}
