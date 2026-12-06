// Only the generated batch topology carries valve-state evidence. A blank
// flow on a shared line, a different drawing or an online CIP remains unknown.
import {closedCipCircuit} from './membrane-common-duty.mjs';
import {pipeLinks} from '../shared/membrane-piping.mjs';
const paths=[
 ['cipSelect','cip',['cipBottom','cipY','cipSelect','suction']],
 ['feedSelect','production',['feedTank','feedSelect','suction']],
 ['retFeed','production',['retSelector','retFeed','feedTank']],
 ['retCip','cip',['retSelector','retCip','cipTank']],
 ['perProduct','production',['perSelector','perProduct','perOutlet']],
 ['perCip','cip',['perSelector','perCip','cipTank']]
];
const blank=x=>String(x??'').trim()==='';
const isBatch=v=>v.C8==='批次式'&&v.C9==='停机 CIP'&&v.C25==='需要';
// Q is also the worksheet column for cleaning permeate. On the isolated
// product outlet the column alone does not establish a second operating duty.
const productColumn=p=>p.link==='product-out'&&p.cipClass==='Q'&&blank(p.cipFlow)&&blank(p.cipClassNote);
function pathFor(p){
 const link=pipeLinks.find(l=>l.key===p.link);
 if(!link||!p.graphPresent||!p.source||!p.owner||p.owner==='待确认')return;
 return paths.find(([,active,path])=>path.some((from,i)=>link.from===from&&link.to===path[i+1])&&
  ['Flow','Class','ClassNote'].every(k=>k==='Class'&&productColumn(p)||blank(p[(active==='cip'?'production':'cip')+k]))&&Number(p[active+'Flow'])>0);
}
export function exclusiveDuty(p,g,values,pipes=[]){
 if(!isBatch(values)||g?.decision?.mode!=='batch-one-loop'||g.decision.tankRole!=='cip'||g.decision.cipPump!=='shared-feed')return;
 const rule=pathFor(p);if(!rule)return;
 if(productColumn(p)&&(!closedCipCircuit(g)||pipes.some(q=>
  ['perSelector__perProduct','product-out'].includes(q.link)&&
  (!blank(q.cipFlow)||!blank(q.cipClassNote)||(!blank(q.cipClass)&&q.cipClass!=='Q')))))return;
 const [valve,active,path]=rule;
 const other=active==='cip'?'production':'cip';
 if(pipes.some(q=>{
  const link=pipeLinks.find(l=>l.key===q.link);
  return link&&path.some((from,i)=>link.from===from&&link.to===path[i+1])&&Number(q[other+'Flow'])>0;
 }))return;
 const nodes=g.nodes.filter(n=>n.id===valve);
 if(nodes.length!==1||!nodes[0].tag||nodes[0].kind!=='valve'||nodes[0].states?.length!==1||nodes[0].states[0]!==active)return;
 const edges=g.connections.filter(e=>!e.measurement&&e.stream!=='instrument');
 if(!path.slice(1).every((to,i)=>edges.filter(e=>e.from===path[i]&&e.to===to).length===1))return;
 if(valve==='cipSelect'){
  const inlet=edges.filter(e=>e.to==='cipBottom');
  if(inlet.length!==1||inlet[0].from!=='cipTank'||edges.some(e=>e.from==='cipBottom'&&!['cipY','cipDrain'].includes(e.to)))return;
 }
 // A bypass or extra takeoff at the valve or Y strainer breaks exclusivity.
 if(path.slice(1,-1).some(id=>edges.filter(e=>e.from===id||e.to===id).length!==2))return;
 return {valve,active,path,tag:nodes[0].tag||'',mode:active==='cip'?'production':'cip'};
}
export function verifiedDuty(p,ledger,values){
 const s=p.exclusiveDuty,rule=pathFor(p);
 if(!s||!rule||!isBatch(values)||ledger?.profile!=='industrial-coil-batch-one-loop'||ledger.design?.tankRole!=='cip')return;
 const [valve,active,path]=rule;
 if(s.valve!==valve||s.active!==active||s.mode!==(active==='cip'?'production':'cip')||JSON.stringify(s.path)!==JSON.stringify(path))return;
 if(!s.tag||!ledger.parts?.some(n=>n.id===valve&&n.tag===s.tag))return;
 return s;
}
export function scopedDutyResult(r,s){
 const mode=s.active==='cip'?'清洗':'生产',other=s.mode==='cip'?'清洗':'生产';
 const reason='本项目批次停机清洗，'+s.tag+'仅在'+mode+'通路开启，'+other+'工况不计流速。按初稿阀态核对，现场切换及其他工况另核。';
 return {...r,status:'inactive',reason,sources:[...r.sources,'本项目工艺路线 '+s.path.join(' → ')+'，切换阀 '+s.tag+'，'+mode+'通路'],inactiveByDesign:true};
}
