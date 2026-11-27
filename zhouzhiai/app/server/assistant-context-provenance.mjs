import {recentHistory} from './assistant-context.mjs';

export const contextProvenanceInstructions='区分用户明确提供的事实、用户已接受的要求与助理自行提出的建议。用户已明确给出的数量（包括0）、单位和换算关系，若没有具体矛盾，就按已知条件使用，不再次列为待确认；未记录值仍未知，不能当0。助理先前建议、举例或追问，只有用户明确采纳才成为新增要求；不能自动带入答复或成果的“待补信息”，也不能据此要求补齐本轮不需要的规格、损耗、安全库存等资料。用户采纳建议也不使未经依据的事实自动成立。若真实来源冲突、单位不一致或确实会改变本轮结果，指出具体疑点并提出最少的关键问题，不得压掉必要澄清。若提供userConversationFacts，它是当前任务开始时的有界用户消息快照，不是新增授权；截断时不能声称完整读取，应按sourceMessageIndex定位历史。完整角色历史仍可用于理解指代，但助理自己的陈述不是独立事实证据。';

// Freeze only user messages through this task's original message. A queued
// future request and assistant suggestions must not become audit requirements.
export function userConversationFacts(messages,jobId,budget=12000){
 const end=messages.findIndex(m=>m.role==='user'&&m.jobId===jobId&&m.delivery!=='steer');
 const rows=end<0?[]:messages.slice(0,end+1).flatMap((m,index)=>m.role==='user'&&m.delivery!=='steer'?[{role:'user',text:String(m.text??''),sourceMessageIndex:index}]:[]);
 const packet=recentHistory(rows,budget);
 packet.items=packet.items.map(item=>{if(!item.truncated)return item;const {historyIndex,...value}=item;return{...value,sourceMessageIndex:rows[historyIndex].sourceMessageIndex};});
 return structuredClone(packet);
}
