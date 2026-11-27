// Only stages running in this process may accrue live time. Persisted "running"
// entries after a restart are evidence gaps, not clocks to resume from yesterday.
const live=new WeakMap();
const instant=value=>typeof value==='string'?Date.parse(value):NaN;
const interval=entry=>{
 const start=instant(entry?.startedAt),duration=entry?.durationMs;
 return Number.isFinite(start)&&typeof duration==='number'&&Number.isFinite(duration)&&duration>=0&&Number.isFinite(start+duration)?[start,start+duration]:null;
};
function merge(intervals){
 const merged=[];
 for(const [start,end] of intervals.sort((a,b)=>a[0]-b[0])){
  const previous=merged.at(-1);
  if(previous&&start<=previous[1])previous[1]=Math.max(previous[1],end);
  else merged.push([start,end]);
 }
 return merged;
}
export function beginProcessingStage(job,entry,now=performance.now()){
 let entries=live.get(job);if(!entries){entries=new Map();live.set(job,entries);}
 entries.set(entry,now);
}
export function endProcessingStage(job,entry){live.get(job)?.delete(entry);}
function archived(cp){
 const rows=cp.processingTimeArchive||[];
 return Array.isArray(rows)?rows.filter(r=>Array.isArray(r)&&r.length===2&&r.every(Number.isFinite)&&r[1]>=r[0]).map(r=>[...r]):[];
}
export function trimProcessingTimings(job,limit=200){
 const cp=job.checkpoint,entries=cp.timings;
 while(entries.length>limit){
  // Never remove an outer active stage while its nested repair is running.
  const index=entries.findIndex(entry=>!live.get(job)?.has(entry));if(index<0)break;
  const [entry]=entries.splice(index,1),span=entry.status!=='running'&&interval(entry);
  if(span)cp.processingTimeArchive=merge([...archived(cp),span]);
  else cp.processingTimeIncomplete=true;
 }
}
export function processingSummary(job,now=performance.now()){
 const cp=job.checkpoint||{},intervals=archived(cp);let partial=!!cp.processingTimeIncomplete||((cp.timings?.length||0)>=200&&!cp.processingTimeArchive);
 for(const entry of cp.timings||[]){
  if(entry.status!=='running'){
   const span=interval(entry);if(span)intervals.push(span);else partial=true;
   continue;
  }
  const clock=live.get(job)?.get(entry),start=instant(entry.startedAt);
  if(job.status==='running'&&clock!==undefined&&Number.isFinite(start)&&Number.isFinite(now)&&now>=clock)intervals.push([start,start+now-clock]);
  else partial=true;
 }
 // Missing old records must never become a fabricated zero-second duration.
 return {processingTimeMs:intervals.length?Math.floor(merge(intervals).reduce((sum,[start,end])=>sum+end-start,0)):null,processingTimePartial:partial};
}
