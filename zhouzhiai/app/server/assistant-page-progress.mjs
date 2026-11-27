// Images returned in this tool execution context, never inherited audit proof.
import {taskFailure} from './assistant-recovery.mjs';
export function recordPageImage(reads,{id,sha256,page,totalPages}){
 if(!id||!/^[a-f0-9]{64}$/.test(sha256)||!Number.isSafeInteger(totalPages)||totalPages<1||!Number.isSafeInteger(page)||page<1||page>totalPages)throw Error('页面记录无效');
 const prior=reads.get(id);
 if(prior&&(prior.sha256!==sha256||prior.totalPages!==totalPages))throw taskFailure('TASK_SOURCE_CHANGED','文件在页面读取期间发生变化，请重新确认版本');
 const record=prior||{sha256,totalPages,pages:new Set()};record.pages.add(page);reads.set(id,record);
 let nextPage=1;while(record.pages.has(nextPage))nextPage++;
 return{pagesReturned:[...record.pages].sort((a,b)=>a-b),remainingPageCount:totalPages-record.pages.size,nextPage:nextPage<=totalPages?nextPage:null,allPageImagesReturned:record.pages.size===totalPages,note:'仅记录本次执行已返回的真实页面图像，不代表内容或版式核验通过。请检查图像；已看清且无疑点的同版本页面无需为登记页数重复调用，有疑点仍可重新查看。'};
}
