import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotRefresh,workspacePollDelay} from '../src/workspace-sync.ts';
const deferred=()=>{let resolve,reject;return{promise:new Promise((yes,no)=>{resolve=yes;reject=no;}),resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('slow refreshes coalesce; mutation discards older snapshots and waits for a fresh read',async()=>{
 const requests=[],applied=[];let active=0,maxActive=0;
 const sync=createSnapshotRefresh({read:async()=>{active++;maxActive=Math.max(active,maxActive);const d=deferred();requests.push(d);try{return await d.promise;}finally{active--;}},apply:v=>applied.push(v)});
 const first=sync.refresh(),same=sync.refresh();assert.equal(first,same);assert.equal(requests.length,1);
 const afterMutation=sync.refresh(true);requests[0].resolve('stale');await tick();assert.deepEqual(applied,[]);assert.equal(requests.length,2);
 requests[1].resolve('fresh');await afterMutation;assert.deepEqual(applied,['fresh']);assert.equal(maxActive,1);sync.dispose();
});
test('a failed view read never retries a business operation, and can recover on the next refresh',async()=>{
 let reads=0;const errors=[],applied=[];
 const sync=createSnapshotRefresh({read:async()=>{if(++reads===1)throw Error('offline');return 'reconnected';},apply:v=>applied.push(v),onError:e=>errors.push(e.message)});
 await assert.rejects(sync.refresh(),/offline/);assert.equal(reads,1);assert.deepEqual(errors,['offline']);
 await sync.refresh();assert.deepEqual(applied,['reconnected']);sync.dispose();
});
test('disposing a view aborts its read; a late transport cannot overwrite another view',async()=>{
 const d=deferred(),applied=[];let signal;
 const sync=createSnapshotRefresh({read:s=>{signal=s;return d.promise;},apply:v=>applied.push(v)});
 const pending=sync.refresh();sync.dispose();await assert.rejects(pending,{name:'AbortError'});assert.equal(signal.aborted,true);
 d.resolve('late');await tick();assert.deepEqual(applied,[]);await assert.rejects(sync.refresh(),{name:'AbortError'});
});
test('a hanging status read times out without imposing a deadline on AI work',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let aborted=false;
 const sync=createSnapshotRefresh({timeoutMs:20000,read:s=>{s.addEventListener('abort',()=>aborted=true);return new Promise(()=>{});},apply:()=>assert.fail('no snapshot')});
 const pending=sync.refresh(),check=assert.rejects(pending,{name:'AbortError'});t.mock.timers.tick(20001);await check;assert.equal(aborted,true);sync.dispose();
 assert.equal(workspacePollDelay({active:true}),1500);assert.equal(workspacePollDelay({}),10000);assert.equal(workspacePollDelay({active:true,hidden:true}),30000);
 assert.deepEqual([1,2,3,4,5].map(failures=>workspacePollDelay({failures})),[5000,10000,20000,30000,30000]);
});
