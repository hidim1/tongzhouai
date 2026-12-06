import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {closedCipCircuit,sharedCipFlows,projectedCip} from '../server/membrane-common-duty.mjs';
import {pipingLedger} from '../server/membrane-piping.mjs';
import {qualifiedPipeWall} from '../shared/membrane-piping.mjs';

const graph=()=>JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-cip-short-pipe-failure.json',import.meta.url))).graph;
const v={C8:'批次式',C9:'停机 CIP',C25:'需要',F11:'37'};
const r={basis:'隔离回归',stoppedBoosterPassage:'已确认可以',shells:'3',cores:'4',cipFlow:'60',cipPermeateFlow:'22.2',cipWaterFlux:'50'};
const pipe={id:'P1',link:'feed-pump',owner:'我方',source:'项目输入',productionFlow:'70',productionClass:'J',size:'DN100',pressure:'PN25',material:'316L',graphPresent:true};
const p={...pipe,wall:qualifiedPipeWall(pipe)};
test('shared CIP requires the complete routing, branch recombination and correct valve states',()=>{
 assert.ok(closedCipCircuit(graph()));
 for(const mutate of [
  g=>g.decision.cipPump='independent',g=>g.decision.mode='continuous',
  g=>g.connections.push({from:'guardIn',to:'suction',stream:'clean'}),
  g=>g.connections.splice(g.connections.findIndex(x=>x.from==='bag1'&&x.to==='guardOut'),1),
  g=>g.nodes.find(n=>n.id==='perProduct').states.push('cip'),
  g=>g.nodes.find(n=>n.id==='retCip').states=[],
 ]){const g=graph();mutate(g);assert.equal(closedCipCircuit(g),false)}
});
test('cleaning flow comes from the project and the actual area, never production flow or guideline return-sizing flux',()=>{
 const s=sharedCipFlows(v,r,[p]);
 assert.deepEqual(s.flows,{P:60,Q:22.2,R:37.8});
 const fromFlux=sharedCipFlows(v,{...r,cipPermeateFlow:''},[p]);
 assert.equal(fromFlux.flows.Q,22.2);
 const missing=sharedCipFlows({...v,F14:'63'}, {...r,cipPermeateFlow:'',cipWaterFlux:''},[p]);
 assert.equal(missing.flows.P,60);assert.equal(missing.flows.Q,null);assert.equal(missing.flows.R,null);
 for(const change of [{basis:''},{stoppedBoosterPassage:'待确认'},{cipFlow:'0'},{cipPermeateFlow:'60'},{cipPermeateFlow:'39'}])assert.equal(sharedCipFlows(v,{...r,...change},[p]),null);
 assert.equal(sharedCipFlows({...v,C9:'不停机 CIP'},r,[p]),null);
 assert.equal(sharedCipFlows(v,r,[{...p,cipFlow:'20'}]),null);
 assert.equal(sharedCipFlows(v,r,[{...p,cipClass:'Q'}]),null);
});
test('real wall controls velocity; no copying to loop, outlet, individual filters or manual entries',()=>{
 const s=sharedCipFlows(v,r,[p]),d=projectedCip(p,s);
 assert.equal(d.category,'P');assert.equal(d.flow,60);assert.equal(d.innerDiameter,108.3);
 assert.ok(Math.abs(d.velocity-1.81)<0.02);assert.equal(d.status,'reference');
 assert.equal(projectedCip({...p,link:'perCheck__perSelector'},s).flow,22.2);
 assert.equal(projectedCip({...p,wall:null},s).status,'pending');
 const small={...p,size:'DN50',pressure:'PN40'};
 assert.equal(projectedCip({...small,wall:qualifiedPipeWall(small)},s).status,'over-limit');
 for(const change of [{link:'membrane-in'},{link:'loop-return'},{link:'product-out'},{link:'guardIn__bag0'},{graphPresent:false},{owner:'待确认'},{cipFlow:'0'},{cipFlow:'66'},{cipClass:'其他'}])assert.equal(projectedCip({...p,...change},s),undefined);
});
test('saved raw pipe remains blank while design audit and CAD attributes carry the shared duty',()=>{
 const a=pipingLedger({...r,pipeDetails:JSON.stringify({pipes:[pipe],interfaces:[]})},graph(),v);
 assert.equal(a.detail.inputs.pipes[0].cipFlow??'','');
 assert.equal(a.detail.pipes[0].dutyReview.cip.flow,60);
 assert.equal(a.detail.pipes[0].dutyReview.production.flow,70);
 assert.match(a.parts.find(x=>x.type==='PP').metadata.BASIS,/共用管/);
});
test('no projection for stale area, opposing evidence, ambiguous measurement branches or a changed valve route',async()=>{
 const {currentCipBalance,matchingCip}=await import('../server/membrane-common-duty.mjs');
 const design={tankRole:'cip',shells:3,cores:4,elementArea:37};
 const ledger={profile:'industrial-coil-batch-one-loop',design,piping:{pipes:[p]}},values={...v,shells:'3',cores:'4'};
 const b=currentCipBalance(ledger,values,r),saved={...p,dutyReview:{cip:projectedCip(p,b)}};
 assert.equal(matchingCip(saved,b).flow,60);
 for(const change of [{F11:35},{shells:4},{C8:'连续式'},{C25:'不需要'}])
  assert.equal(currentCipBalance(ledger,{...values,...change},r),null);
 assert.equal(currentCipBalance(ledger,values,r,[{id:'source-conflict-cipFlow'}]),null);
 assert.equal(matchingCip(saved,currentCipBalance(ledger,values,{...r,cipFlow:61})),undefined);
 assert.equal(matchingCip({...saved,wall:null},b),undefined);
 assert.equal(matchingCip(p,b),undefined);
 for(const mutate of [
  g=>g.connections.push({from:'guardIn',to:'guardOut',stream:'instrument',measurement:true}),
  g=>g.connections.push({from:'perProduct',to:'retFeed',stream:'material'}),
  g=>g.connections.find(e=>e.to==='perCheck').stream='material',
  g=>g.nodes.find(n=>n.id==='retCV').tag='',
  g=>g.nodes.find(n=>n.id==='cipSelect').kind='junction',
  g=>g.nodes.splice(g.nodes.findIndex(n=>n.id==='booster'),1),
 ]){const g=graph();mutate(g);assert.equal(closedCipCircuit(g),false)}
});
test('offline shared supply requires matching design budget and leaves manual pipe values untouched',()=>{
 const ledger=(g,pipe)=>pipingLedger({...r,pipeDetails:JSON.stringify({pipes:[pipe],interfaces:[]})},g,v).detail.pipes[0];
 const g=graph();g.decision.budget.cipFlow=61;
 assert(!ledger(g,pipe).dutyReview.cip.fromCircuit);
 const conflict=flow=>pipingLedger({...r,pipeDetails:JSON.stringify({pipes:[{...pipe,cipFlow:flow,cipClass:'P'}],interfaces:[]})},graph(),v).detail.cipHeaderConflicts;
 assert.deepEqual(conflict('39'),['P1']);assert.deepEqual(conflict('0'),['P1']);assert.equal(conflict('60'),undefined);
 const manual=ledger(graph(),{...pipe,cipFlow:'39',cipClass:'P'});
 assert.equal(manual.dutyReview.cip.flow,39);assert(!manual.dutyReview.cip.fromCircuit);
});
