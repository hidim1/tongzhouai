type Message={role?:string;jobId?:string};
type Job={id:string;status:string};
export type SendNotice={sessionId:string;text:string;jobId?:string};
// The HTTP task route flattens the public job; engine-level callers wrap it.
export function receiptNotice(sessionId:string,result:{id?:string;job?:{id?:string};notice?:string}):SendNotice{
 return{sessionId,text:result.notice||'已发送',jobId:result.id||result.job?.id};
}

// A resumed task can have several clarification replies. Its final process
// history belongs to the last assistant reply, without hiding earlier text.
export function completedProgressIndexes(messages:Message[],jobs:Job[]):Set<number>{
 const completed=new Set(jobs.filter(job=>job.status==='completed').map(job=>job.id)),last=new Map<string,number>();
 messages.forEach((message,index)=>{if(message.role==='assistant'&&message.jobId&&completed.has(message.jobId))last.set(message.jobId,index);});
 return new Set(last.values());
}

// A receipt acknowledges acceptance, not a continuing queue state. Keep it
// until the accepted job is observed; never infer success from its absence.
export function visibleSendNotice(notice:SendNotice,sessionId:string,jobs:Job[]):string{
 if(notice.sessionId!==sessionId||!notice.text)return '';
 const job=notice.jobId?jobs.find(job=>job.id===notice.jobId):undefined;
 return job&&['running','waiting_user','completed','failed','cancelled'].includes(job.status)?'':notice.text;
}
