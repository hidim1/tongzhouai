import test from 'node:test';
import assert from 'node:assert/strict';
import {beginProcessingStage,endProcessingStage,processingSummary,trimProcessingTimings} from '../server/assistant-processing-time.mjs';
import {measureStage} from '../server/assistant-timing.mjs';
import {publicAssistantJob} from '../server/preview-search.mjs';
const epoch=Date.parse('2026-11-06T12:00:00Z');
const entry=(offset,duration,status='completed')=>({startedAt:new Date(epoch+offset).toISOString(),durationMs:duration,status});
test('resume excludes hour-long inactive gap and unions nested audit/repair; elapsed is independent of client clock',()=>{
 const job={status:'running',startedAt:new Date(epoch).toISOString(),checkpoint:{timings:[entry(0,10000),entry(1000,3000),entry(3600000,20000),entry(3605000,5000)]}};
 assert.deepEqual(processingSummary(job),{processingTimeMs:30000,processingTimePartial:false});
 assert.deepEqual(processingSummary(job,1e15),processingSummary(job,0));
 const active=entry(7200000,undefined,'running');job.checkpoint.timings.push(active);beginProcessingStage(job,active,200);
 assert.equal(processingSummary(job,5200).processingTimeMs,35000);
 // A serialized running stage is never revived after a process restart.
 assert.deepEqual(processingSummary(structuredClone(job),999999999),{processingTimeMs:30000,processingTimePartial:true});
 active.status='failed';active.durationMs=7000;endProcessingStage(job,active);
 assert.deepEqual(processingSummary(job,1e15),{processingTimeMs:37000,processingTimePartial:false});
});
test('trimming completed records retains real processing time even while an enclosing stage is active',()=>{
 const outer=entry(0,undefined,'running'),job={status:'running',checkpoint:{timings:[outer]}};beginProcessingStage(job,outer,0);
 for(let i=0;i<210;i++)job.checkpoint.timings.push(entry(i*1000,500));
 trimProcessingTimings(job);assert.equal(job.checkpoint.timings.length,200);assert.ok(job.checkpoint.timings.includes(outer));
 const before=JSON.stringify(job.checkpoint);
 assert.equal(processingSummary(job,220000).processingTimeMs,220000);assert.equal(JSON.stringify(job.checkpoint),before,'DTO inspection must not mutate archived intervals');
 outer.status='completed';outer.durationMs=220000;endProcessingStage(job,outer);trimProcessingTimings(job,1);
 assert.deepEqual(processingSummary(job),{processingTimeMs:220000,processingTimePartial:false});
});
test('unknown, malformed and paused legacy entries never accrue wait time or expose private diagnostics',()=>{
 const empty={type:'general',status:'running',checkpoint:{timings:[]}};
 assert.equal(publicAssistantJob(empty).processingTimeMs,null);
 const job={type:'general',status:'cancelled',checkpoint:{timings:[entry(0,4000),entry(5000,undefined,'running'),entry(1,-20)],private:'private-model-url-key'}};
 assert.deepEqual(processingSummary(job,1e15),{processingTimeMs:4000,processingTimePartial:true});
 const result=publicAssistantJob(job);assert.equal(result.processingTimeMs,4000);assert.equal(result.processingTimePartial,true);
 assert.doesNotMatch(JSON.stringify(result),/checkpoint|timings|private-model|startedAt|durationMs/);
 assert.equal('processingTimeMs' in publicAssistantJob({type:'estimate',checkpoint:job.checkpoint}),false);
});
test('real stage wrapper registers only work actually running in this process and finalizes on failure',async()=>{
 const job={type:'general',status:'running'};let within;
 await measureStage(job,'analysis',async()=>{within=publicAssistantJob(job);});
 assert.ok(within.processingTimeMs>=0);assert.equal(within.processingTimePartial,false);
 await assert.rejects(measureStage(job,'analysis-repair',async()=>{throw Error('failure');}));
 job.status='failed';const one=processingSummary(job,0),two=processingSummary(job,1e15);assert.deepEqual(one,two);assert.equal(one.processingTimePartial,false);
});
