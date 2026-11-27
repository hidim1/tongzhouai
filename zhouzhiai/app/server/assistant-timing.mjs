// Private diagnostics in the existing hidden checkpoint; never in public DTOs.
import {startActivity,finishActivity,stageActivityCode} from './assistant-activity.mjs';
import {beginProcessingStage,endProcessingStage,trimProcessingTimings} from './assistant-processing-time.mjs';
export async function measureStage(job,stage,work,save=()=>{}){
 const cp=job.checkpoint??={version:1,stage:'analysis'},timings=cp.timings??=[];
 const entry={stage,attempt:timings.filter(t=>t.stage===stage).length+1,startedAt:new Date().toISOString(),status:'running'},start=performance.now();
 const activity=startActivity(job,stage==='analysis'&&job.taskContract?.fileOperation?(job.taskContract.fileOperation.kind==='translate'?'translation':'revision'):stageActivityCode(stage));
 beginProcessingStage(job,entry,start);timings.push(entry);trimProcessingTimings(job);save();
 try{const value=await work();entry.status='completed';finishActivity(job,activity);return value;}
 catch(error){entry.status='failed';finishActivity(job,activity,'failed');entry.errorCode=/^[A-Z][A-Z0-9_]{1,63}$/.test(error.code||'')?error.code:'UNCLASSIFIED_ERROR';throw error;}
 finally{entry.durationMs=Math.round(performance.now()-start);entry.completedAt=new Date().toISOString();endProcessingStage(job,entry);save();}
}
