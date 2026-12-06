import test from 'node:test';
import assert from 'node:assert/strict';
import {exclusiveDuty,verifiedDuty,scopedDutyResult} from '../server/membrane-exclusive-duty.mjs';
import {pipingLedger} from '../server/membrane-piping.mjs';
const values={C8:'批次式',C9:'停机 CIP',C25:'需要'};
const graph=()=>({decision:{budget:{},mode:'batch-one-loop',tankRole:'cip',cipPump:'shared-feed'},nodes:[{id:'cipSelect',kind:'valve',states:['cip'],tag:'V1'}],connections:[['cipTank','cipBottom'],['cipBottom','cipY'],['cipY','cipSelect'],['cipSelect','suction']].map(([from,to])=>({from,to,stream:'clean'}))});
const p={id:'P1',link:'cipBottom__cipY',owner:'我方',source:'测试图',cipFlow:'60',cipClass:'P',graphPresent:true,size:'DN100',pressure:'PN25',material:'316L'};
test('dedicated supply is inactive only for production; active velocity, pending lengths and raw inputs survive',()=>{
 const result=pipingLedger({pipeDetails:JSON.stringify({pipes:[p],interfaces:[]})},graph(),values);
 const pipe=result.detail.pipes[0];
 assert.equal(pipe.dutyReview.production.status,'inactive');
 assert.equal(pipe.dutyReview.production.flow,null);
 assert.ok(pipe.dutyReview.cip.velocity>0);
 assert.equal(pipe.productionFlow??'','');
 assert.equal(pipe.quantity,null);
 assert.match(result.parts.find(x=>x.type==='PP').metadata.BASIS,/V1仅在清洗通路开启/);
});
test('no exception from name, blank class, a shared route, an extra branch or uncertain valve states alone',()=>{
 for(const x of [{C9:'不停机 CIP'},{C8:'连续式'},{C25:'不需要'}])assert.equal(exclusiveDuty(p,graph(),{...values,...x}),undefined);
 for(const x of [{link:'feed-pump'},{productionFlow:'3'},{productionFlow:'0'},{productionClass:'J'},{productionClassNote:'冲洗'},{graphPresent:false},{source:''},{owner:'待确认'},{cipFlow:''}])assert.equal(exclusiveDuty({...p,...x},graph(),values),undefined);
 const g=graph();
 assert.equal(exclusiveDuty(p,g,values,[{...p,link:'cip-in',productionFlow:'5'}]),undefined);
 for(const change of [x=>x.nodes[0].states.push('production'),x=>x.connections.pop(),x=>x.connections.push({from:'other',to:'cipBottom'}),x=>x.connections.push({from:'cipY',to:'other'}),x=>x.decision.tankRole='both',x=>x.decision.cipPump='independent']){
  const h=graph();change(h);assert.equal(exclusiveDuty(p,h,values),undefined);
 }
});
test('old ledgers and different valve identities remain pending; no flow assigned for an inactive path',()=>{
 const scope=exclusiveDuty(p,graph(),values);
 const ledger={profile:'industrial-coil-batch-one-loop',design:{tankRole:'cip'},parts:graph().nodes};
 assert.equal(verifiedDuty(p,ledger,values),undefined);
 const pipe={...p,exclusiveDuty:scope};
 assert.equal(verifiedDuty(pipe,ledger,values),scope);
 for(const s of [{tag:'other'},{mode:'cip'},{path:[]}]){
  assert.equal(verifiedDuty({...pipe,exclusiveDuty:{...scope,...s}},ledger,values),undefined);
 }
 const result=scopedDutyResult({flow:null,velocity:null,sources:[]},scope);
 assert.equal(result.flow,null);assert.equal(result.velocity,null);assert.ok(result.inactiveByDesign);
});
