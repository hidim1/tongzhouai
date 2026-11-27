import {branchByColumn,branchSourceKnown,retentateRatingText} from './membrane-branch-ratings.mjs';
import {pumpPortReference} from '../shared/membrane-pump-ports.mjs';
// The case's velocity table describes a duty. The loop takeoff describes a physical circuit.
const pending='待确认';
const manualKeys={J:'Feed',L:'LoopA',M:'LoopB',N:'Makeup',P:'Cleaning'};
const distinct=values=>[...new Set(values.filter(v=>v!==null&&v!==undefined&&v!==''))];
function common(values){
 const unique=distinct(values);
 return unique.length===1 && values.every(v=>v===unique[0])?unique[0]:null;
}
function displayCode(value,prefix){
 const text=String(value??'').trim();
 if(!text)return null;
 const match=new RegExp('^(?:'+prefix+')?([1-9]\\d*(?:\\.\\d+)?)$','i').exec(text);
 return match?Number(match[1]):text;
}
// Only infer a duty for an unlabelled segment with an unambiguous stream.
const linkDuty={'product-out':'K','customer-return':'O','feed-pump':'J','cip-in':'P','perCip__cipTank':'Q','retCip__cipTank':'R'};
function inDuty(pipe,col){
 // The template records the final pump suction segment in J93. Its size and
 // suction-side pressure must not participate in the discharge header J91:J92.
 if(col==='J'&&pipe.link==='suction__feedPump')return false;
 const assigned='PQR'.includes(col)?pipe.cipClass:pipe.productionClass;
 return assigned?assigned===col:linkDuty[pipe.link]===col;
}
const isLoop=p=>['membrane-in','loop-return','loopMix__loopPump'].includes(p.link)||/^(?:feedHeader__shell\d+|shell\d+__retHeader)$/.test(p.link);
function sumRecorded(pipes,key){
 return pipes.length && pipes.every(p=>Number.isFinite(p[key]))?
  Number(pipes.reduce((sum,p)=>sum+p[key],0).toFixed(2)):pending;
}
export async function writeHydraulicDesign(ledger,state,write){
 const pipes=ledger.piping.pipes.filter(p=>p.eligible&&p.graphPresent!==false);
 for(const duty of ledger.knownRules.pipes.rows){
  const col=duty.column, key=manualKeys[col], selected=pipes.filter(p=>inDuty(p,col));
  const explicit=suffix=>key?displayCode(state['pipe'+key+suffix],suffix):null;
  const inactive=duty.status==='inactive',invalid=['invalid','out-of-range'].includes(duty.status);
  const chosen=selected.length?common(selected.map(p=>p.size)):duty.candidate?.size;
  const missingSize=duty.status==='pending'&&['Q','R'].includes(col)?'缺清洗分流量':pending;
  const conflictingSize=selected.some(p=>Object.values(p.dutyReview||{}).some(d=>d.category===col&&['over-limit','class-mismatch'].includes(d.status)));
  const dn=inactive?'—':invalid||conflictingSize?pending:explicit('DN')??displayCode(chosen,'DN')??missingSize;
  const rated=branchByColumn[col]?selected.filter(branchSourceKnown):selected;
  let pn=inactive?'—':explicit('PN')??displayCode(common(rated.map(p=>p.pressure)),'PN')??pending;
  const ratings=ledger.piping.branchRatings||{};
  const branch=ratings[branchByColumn[col]];
  if(!inactive&&branch)pn=branch.conflict?'等级冲突':displayCode(branch.grade,'PN');
  if(!inactive&&col==='O'&&retentateRatingText(ratings))pn=retentateRatingText(ratings);
  if(col==='O'&&pn===pending){
   const valve=ledger.entries.find(e=>e.partIds.includes('retCV'));
   const head=valve?.specSources?.find(s=>s.link==='loop-return'&&s.pressure);
   if(head)pn='阀前'+head.pressure+'，阀后待确认';
  }
  if(!inactive&&ledger.segmentPressures?.some(d=>d.status==='conflict'&&selected.some(p=>p.link===d.link)))pn='等级冲突';
  if(pn===pending)pn=({K:'透析产品段耐压待确认',P:'清洗供液段耐压待确认',Q:'透析回洗段耐压待确认',R:'浓液回洗段耐压待确认'})[col]||'缺该段耐压';
  await write(col+'91',dn);await write(col+'92',pn);
  for(const size of duty.options){
   const row=size.sourceRef.match(/\d+$/)[0];
   const selectedSize=typeof dn==='number'&&size.size==='DN'+dn;
   await write(col+row,null,{formula:`IF(COUNT(${col}$71)=1,${col}$71/3600*10^6/(3.14/4*(${size.outerDiameter}-${size.wall}*2)^2),"")`,velocityHighlight:selectedSize});
  }
 }
 const suction=pipes.filter(p=>p.link==='suction__feedPump');
 const inlet=pumpPortReference(state.pump0Model,state.pump0Connection);
 const suctionSize=common(suction.map(p=>p.size));
 await write('J93',displayCode(suctionSize??(suction.length?null:inlet.size),'DN')||'缺泵入口尺寸');
 const loop=pipes.filter(isLoop);
 const grades=distinct(loop.map(p=>p.pressure));
 await write('M97',common(loop.map(p=>p.pressure))??(grades.length>1?'分段 '+grades.join(' / '):pending));
 const oneGroup=Number(state.loopGroups)===1;
 const isolation=ledger.entries.find(e=>e.name==='内循环隔断阀');
 await write('J98',oneGroup&&Number.isInteger(isolation?.quantity)?isolation.quantity:pending);
 const grouped=new Map();
 for(const pipe of loop){
  const group=JSON.stringify([pipe.size,pipe.pressure,pipe.material]);
  if(!grouped.has(group))grouped.set(group,[]);
  grouped.get(group).push(pipe);
 }
 const groups=[...grouped.values()];
 if(groups.length>8)throw Error('本项目内循环管材组合超过原表的八行容量，请按工艺模块拆分核算');
 for(let row=100;row<=107;row++){
  const items=groups[row-100];
  if(!items){
   for(const col of 'IKLMNOPQRST')await write(col+row,null);
   if(!groups.length&&row===100)for(const col of 'IKLMN')await write(col+row,pending);
   continue;
  }
  const pipe=items[0];
  await write('I'+row,pipe.size||pending);await write('J'+row,pipe.material||pending);
  const wall=common(items.map(p=>p.wall?.thickness));
  const source=common(items.map(p=>p.wall?.source))?.match(/^规模计算表!W(\d+):Y\1$/);
  if(wall!==null&&source){
   const idx=source[1],grade=grades.length===1?'$M$97':'"'+pipe.pressure+'"';
   await write('K'+row,null,{formula:`IF(AND(I${row}=$W$${idx},${grade}=$X$${idx}),$Y$${idx},"待确认")`});
  }else await write('K'+row,wall??pending);
  for(const [col,key] of [['L','quantity'],['M','flangeQuantity']])
   await write(col+row,oneGroup?sumRecorded(items,key):pending);
  const scoped=items.find(p=>p.clampRule==='shells-x4' && Number.isSafeInteger(p.clampQuantity) && p.clampQuantity>0);
  // One documented group-wide takeoff covers the shell connections once.
  // Positive manual counts in the same size row may overlap that takeoff.
  if(oneGroup&&scoped&&groups.length===1&&!items.some(p=>p!==scoped&&p.clampQuantity>0))
   await write('N'+row,null,{formula:`IF(AND(ISNUMBER($J$97),$J$97=${scoped.clampQuantity/4}),$J$97*4,"待确认")`});
  else await write('N'+row,oneGroup&&!scoped?sumRecorded(items,'clampQuantity'):pending);
  for(const col of 'OPQ')await write(col+row,null);
  await write('S'+row,oneGroup?1:pending);
  await write('R'+row,null,{formula:`IF(COUNT(L${row}:Q${row})=6,ROUNDUP(L${row}*O${row}+M${row}*P${row}+N${row}*Q${row},-3),"")`});
  await write('T'+row,null,{formula:`IF(COUNT(R${row}:S${row})=2,R${row}*S${row},"")`});
 }
}
