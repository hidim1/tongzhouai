// Evidence is based on placed geometry and exact line endpoints, never nearest-symbol guesses.
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const cross=(a,b)=>a.x*b.y-a.y*b.x;
const subtract=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
const tagKind=c=>c.tags?.[0]?.match(/^[A-Z][0-9A-Z]([A-Z]{2,3})[0-9A-Z]\d{3}$/)?.[1];
function bowTiePorts(c,epsilon){
 const lines=c.geometry?.filter(g=>g.type==='line')||[];
 for(let i=0;i<lines.length;i++)for(const b of lines.slice(i+1)){
  const a=lines[i],u=subtract(a.b,a.a),v=subtract(b.b,b.a),den=cross(u,v);if(Math.abs(den)<epsilon)continue;
  const w=subtract(b.a,a.a),t=cross(w,v)/den,s=cross(w,u)/den;
  if(Math.abs(t-.5)>epsilon||Math.abs(s-.5)>epsilon||Math.abs(distance(a.a,a.b)-distance(b.a,b.b))>epsilon)continue;
  const points=[a.a,a.b,b.a,b.b],edges=[];for(let j=0;j<4;j++)for(let k=j+1;k<4;k++)edges.push({a:points[j],b:points[k],length:distance(points[j],points[k])});edges.sort((a,b)=>a.length-b.length);
  if(edges[0].length<epsilon||Math.abs(edges[0].length-edges[1].length)>epsilon||edges[2].length/edges[0].length<1.2)continue;
  return {ports:edges.slice(0,2).map(e=>midpoint(e.a,e.b)),sourceRefs:[a.id,b.id]};
 }return null;
}
function onCircle(p,c,epsilon){return Math.abs(distance(p,c.center)-c.radius)<=epsilon;}
function onSegment(p,l,epsilon){return Math.abs(distance(l.a,p)+distance(p,l.b)-distance(l.a,l.b))<=epsilon;}
function follow(start,segments,target,epsilon){
 let current=start,previous=null;const refs=[];
 for(let n=0;n<10;n++){
  const found=target(current);if(found)return {target:found,sourceRefs:refs};
  const next=segments.filter(l=>l.id!==previous&&(distance(l.a,current)<=epsilon||distance(l.b,current)<=epsilon));
  if(next.length!==1)return null;const l=next[0];if(refs.includes(l.id))return null;refs.push(l.id);previous=l.id;current=distance(l.a,current)<=epsilon?l.b:l.a;
 }return null;
}
export function enrichConnections(view){
 const epsilon=Math.max(1,view.bounds[2]-view.bounds[0],view.bounds[3]-view.bounds[1])*1e-6;
 const pipes=view.segments.filter(l=>/管道|管路|物料|process|pipe/i.test(l.layer)),branches=view.segments.filter(l=>/仪表|instrument/i.test(l.layer));
 const instruments=view.components.filter(c=>['PI','PT','PIT'].includes(tagKind(c))&&c.geometry?.some(g=>g.type==='circle'));
 const pumps=view.components.filter(c=>tagKind(c)==='PK'&&c.geometry?.some(g=>g.type==='circle'));
 for(const c of view.components){
  delete c.connectionProof;delete c.portConnections;delete c.connectionAmbiguity;
  if(/手动.*阀/.test(c.block)){
   const valve=bowTiePorts(c,epsilon);
   if(valve)c.portConnections=valve.ports.map(p=>({position:p,pipeRefs:pipes.filter(l=>onSegment(p,l,epsilon)).map(l=>l.id),branchRefs:branches.filter(l=>onSegment(p,l,epsilon)).map(l=>l.id)}));
  }
  if(c.untagged&&/手动.*阀/.test(c.block)){
   const valve=bowTiePorts(c,epsilon);if(!valve)continue;const matches=[];
   for(let i=0;i<2;i++){
    const instrument=follow(valve.ports[i],branches,p=>{const found=instruments.filter(x=>x.geometry.some(g=>g.type==='circle'&&onCircle(p,g,epsilon)));return found.length===1?found[0]:null;},epsilon);
    const process=follow(valve.ports[1-i],branches,p=>{const found=pipes.filter(l=>onSegment(p,l,epsilon));return found.length?found:null;},epsilon);
    if(process&&!process.sourceRefs.length){const direct=[];for(const line of process.target)for(const p of [line.a,line.b])if(distance(p,valve.ports[1-i])>epsilon){for(const trunk of pipes)if(trunk.id!==line.id&&onSegment(p,trunk,epsilon))direct.push(line.id,trunk.id);}process.sourceRefs=[...new Set(direct)];}
    if(instrument&&instrument.sourceRefs.length&&process&&process.sourceRefs.length)matches.push({instrument,process});
   }
   if(matches.length===1){const {instrument,process}=matches[0];c.connectionProof={kind:'instrument-isolation',method:'placed-bow-tie-ports-to-pressure-instrument-and-process-pipe',instrumentId:instrument.target.id,instrumentTags:instrument.target.tags,owner:instrument.target.tags[0]?.[1],sourceRefs:[c.id,...valve.sourceRefs,...instrument.sourceRefs,instrument.target.id,...process.sourceRefs,...process.target.map(l=>l.id)],ports:valve.ports,epsilon};}
  }
  if(c.block==='FC标记'){
   const circles=view.circles.filter(g=>distance(c.position,g.center)<g.radius),found=[];
   if(circles.length!==1)continue;const circle=circles[0];if(view.components.filter(x=>x.block==='FC标记'&&distance(x.position,circle.center)<circle.radius).length!==1)continue;
   for(const line of view.segments)for(const [start,end]of [[line.a,line.b],[line.b,line.a]]){
    if(!onCircle(start,circle,epsilon))continue;
    for(const pump of pumps)if(pump.geometry.some(g=>g.type==='circle'&&onCircle(end,g,epsilon)))found.push({line,pump});
   }
   if(found.length===1){const {line,pump}=found[0];c.connectionProof={kind:'frequency-control',method:'FC-inside-circle-with-explicit-line-to-pump-outline',pumpId:pump.id,pumpTags:pump.tags,owner:pump.tags[0]?.[1],sourceRefs:[c.id,circle.id,line.id,pump.id],epsilon};}
  }
 }
 const controls=view.components.filter(c=>c.connectionProof?.kind==='frequency-control');
 for(const c of controls)if(controls.filter(x=>x.connectionProof?.pumpId===c.connectionProof?.pumpId).length>1){
  c.connectionAmbiguity='同一泵有多个相连FC标记，需确认是否重复表示，不能直接累计';
 }
 for(const c of controls)if(c.connectionAmbiguity)delete c.connectionProof;
 return view;
}
export function connectionType(c){return c.connectionProof?.kind==='instrument-isolation'?'VB':c.connectionProof?.kind==='frequency-control'?'FC':null;}
export function connectedTag(c){return c.connectionProof?.instrumentTags?.[0]||c.connectionProof?.pumpTags?.[0]||null;}
