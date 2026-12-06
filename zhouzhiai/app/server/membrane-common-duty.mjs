import {pipeLinks,pipeDutyReview} from '../shared/membrane-piping.mjs';
import {cipFlowsAgree} from '../shared/membrane-known-rules.mjs';

const routes={
 P:[['cipTank','cipBottom','cipY','cipSelect','suction','feedPump','guardIn'],['guardOut','booster','loopMix']],
 Q:[['perHeader','perCheck','perSelector','perCip','cipTank']],
 R:[['retHeader','retCV','retSelector','retCip','cipTank']]
};
const edgesOf=path=>path.slice(1).map((to,i)=>path[i]+'>'+to);
const classes=new Map(Object.entries(routes).flatMap(([c,paths])=>paths.flatMap(edgesOf).map(k=>[k,c])));
const blank=v=>v==null||String(v).trim()==='';
const num=v=>['number','string'].includes(typeof v)&&!blank(v)&&Number.isFinite(Number(v))?Number(v):null;
const category=p=>{
 const link=pipeLinks.find(l=>l.key===p.link);
 return link&&classes.get(link.from+'>'+link.to);
};

// Prove the active topology before using conservation on a header. Neither
// the flow in an individual parallel branch nor the loop recycle is determined.
export function closedCipCircuit(g){
 if(g?.decision?.mode!=='batch-one-loop'||g.decision.tankRole!=='cip'||g.decision.cipPump!=='shared-feed')return false;
 if(!Array.isArray(g.nodes)||!Array.isArray(g.connections))return false;
 const nodes=new Map(g.nodes.map(n=>[n.id,n]));
 const valves={feedSelect:'production',retFeed:'production',retDischarge:'discharge',perProduct:'production',cipDrain:'discharge',cipSelect:'cip',retCV:'cip,production',retCip:'cip',perCheck:'cip,production',perCip:'cip'};
 const expected=[...classes.keys(),'loopMix>loopPump','loopPump>feedHeader','retHeader>loopMix'];
 expected.push(...[['feedTank','feedSelect','suction'],['retSelector','retFeed','feedTank'],['retSelector','retDischarge','retOutlet'],['perSelector','perProduct','perOutlet'],['cipBottom','cipDrain','drainOutlet']].flatMap(edgesOf));
 const {bags,shells}=g.decision.budget||{};
 if(!Number.isInteger(bags)||bags<1||bags>6||!Number.isInteger(shells)||shells<1||shells>g.nodes.length)return false;
 for(let i=0;i<bags;i++){
  expected.push('guardIn>bag'+i,'bag'+i+'>guardOut');
  if(nodes.get('bag'+i)?.kind!=='filter')return false;
  expected.push('bag'+i+'>bag'+i+'Vent');valves['bag'+i+'Vent']='vent';
 }
 for(let i=0;i<shells;i++)expected.push('feedHeader>shell'+i,'shell'+i+'>perHeader','shell'+i+'>retHeader');
 for(let i=0;i<shells;i++)if(nodes.get('shell'+i)?.kind!=='membrane')return false;
 for(const [id,states] of Object.entries(valves)){
  const n=nodes.get(id);
  if(n?.kind!=='valve'||!n.tag||!Array.isArray(n.states)||[...n.states].sort().join(',')!==states)return false;
 }
 const actual=[];
 for(const e of g.connections){
  if(!nodes.has(e.from)||!nodes.has(e.to))return false;
  if(e.stream==='instrument'&&e.measurement===true&&['instrument','driver'].includes(nodes.get(e.to).kind))continue;
  const stream=e.from==='cipDrain'||e.to==='cipDrain'?'drain':
   ['cipTank','cipBottom','cipY','cipSelect'].includes(e.from)?'clean':
   e.to==='perHeader'||e.from.startsWith('per')?'permeate':'material';
  if(e.measurement||e.stream!==stream)return false;
  actual.push(e.from+'>'+e.to);
 }
 return nodes.size===g.nodes.length&&JSON.stringify(actual.sort())===JSON.stringify(expected.sort());
}

export function sharedCipFlows(v,r,pipes){
 if(v.C8!=='批次式'||v.C9!=='停机 CIP'||v.C25!=='需要'||blank(r.basis)||r.stoppedBoosterPassage!=='已确认可以')return null;
 const P=num(r.cipFlow),stated=num(r.cipPermeateFlow),flux=num(r.cipWaterFlux);
 if(!(P>0)||/^(待确认|待补充|无|未知|[-—])$/.test(String(r.basis).trim()))return null;
 const n=num(r.shells),k=num(r.cores),a=num(v.F11);
 if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(k)||k<1||!(a>0))return null;
 const calculated=flux>0?flux*n*k*a/1000:null;
 const Q=stated??calculated;
 if(!blank(r.cipPermeateFlow)&&!(stated>0)||!blank(r.cipWaterFlux)&&!(flux>0)||
    stated!==null&&calculated!==null&&!cipFlowsAgree(stated,calculated)||Q!==null&&(!(Q>0)||Q>=P))return null;
 const flows={P,Q,R:Q===null?null:P-Q};
 for(const p of pipes){
  const c=category(p);
  if(!c)continue;
  if(!blank(p.cipClassNote)||p.cipClass&&p.cipClass!==c)return null;
  if(!blank(p.cipFlow)&&flows[c]!=null&&(!(num(p.cipFlow)>0)||!cipFlowsAgree(num(p.cipFlow),flows[c])))return null;
 }
 return {flows,permeateBasis:stated!==null?'项目清洗透析流量':'清洗纯水通量×设计膜面积÷1000'};
}

// Parallel legs and recycle have no unique flow. Check explicit declarations
// only on the same headers for which conservation proves a single duty.
const sharedHeader=p=>{
 const link=pipeLinks.find(l=>l.key===p.link);
 return link&&['suction>feedPump','feedPump>guardIn','guardOut>booster','booster>loopMix','perHeader>perCheck','perCheck>perSelector'].includes(link.from+'>'+link.to);
};
export function headerConflicts(values,inputs,pipes){
 const balance=sharedCipFlows(values,inputs,[]);
 if(!balance)return [];
 return pipes.filter(p=>{
  if(!sharedHeader(p)||!p.source||p.owner!=='我方'||!blank(p.cipClassNote))return false;
  const c=category(p),q=balance.flows[c];
  if(p.cipClass&&['P','Q','R'].includes(p.cipClass)&&p.cipClass!==c)return true;
  return q>0&&!blank(p.cipFlow)&&(!(num(p.cipFlow)>0)||!cipFlowsAgree(num(p.cipFlow),q));
 }).map(p=>p.id);
}
export function projectedCip(p,balance){
 const c=category(p),flow=balance?.flows[c];
 if(!(flow>0)||!p.graphPresent||!p.source||p.owner!=='我方'||!blank(p.cipFlow)||!blank(p.cipClassNote)||p.cipClass&&p.cipClass!==c)return;
 const link=pipeLinks.find(l=>l.key===p.link);
 if(!sharedHeader(p))return;
 const duty=pipeDutyReview({...p,cipClass:c,cipFlow:String(flow)},p.wall||null,link).cip;
 const formula=c==='P'?'项目清洗供液总流量':c==='Q'?balance.permeateBasis:'清洗供液减透析流量';
 const basis='停机清洗共用管按初稿阀态及'+formula+'核算，停机过流能力及阻力仍须核实';
 return {...duty,fromCircuit:true,reason:basis+'；'+duty.reason.replace('所填工况','本段工况'),sources:[...duty.sources,'本项目清洗工况及图示通路，规模计算表 '+c+' 列']};
}


// A stored projection is only reusable when the current engineering inputs
// still produce the same value, diameter, class, velocity and evidence.
export function currentCipBalance(ledger,values,inputs,checks=[]){
 if(ledger?.profile!=='industrial-coil-batch-one-loop'||ledger.design?.tankRole!=='cip'||ledger.sourceBackfill)return null;
 if(checks.some(c=>c.id.startsWith('source-conflict-')))return null;
 const {shells,cores,elementArea}=ledger.design;
 if(num(values.shells)!==shells||num(values.cores)!==cores||num(values.F11)!==elementArea)return null;
 return sharedCipFlows(values,{...inputs,shells,cores},ledger.piping?.pipes||[]);
}
export function matchingCip(p,balance){
 const stored=p.dutyReview?.cip;
 if(!stored?.fromCircuit)return;
 const fresh=projectedCip(p,balance);
 if(fresh&&['category','flow','innerDiameter','velocity','limit','status','reason'].every(k=>fresh[k]===stored[k]))return fresh;
}
