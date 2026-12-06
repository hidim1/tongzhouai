import {costListIncludes} from './membrane-selected-cost-spec.mjs';
import DxfParser from 'dxf-parser';
import {interfaceEndpoints} from '../shared/membrane-piping.mjs';
import {coilModelSelection} from '../shared/membrane-coil-selection.mjs';
import {DxfWriter,point3d,Units,Attrib,SeqEnd} from './vendor/dxf-writer-2.10.1/index.mjs';
import {referenceSymbols,verifyReferenceGraph} from './membrane-flow-reference.mjs';
import {fingerprint} from './membrane-bom-evidence.mjs';
const COLORS={material:2,permeate:5,clean:1,drain:8,instrument:3,EQUIPMENT:4,TEXT:7,FRAME:7,PENDING:30,BOUNDARY:6};
const decode=s=>String(s||'').replace(/\\U\+([0-9A-Fa-f]{4})/g,(_,s)=>String.fromCharCode(parseInt(s,16)));
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const norm=n=>n;
const equivalent=(a,b)=>typeof a==='number'&&typeof b==='number'?Math.abs(a-b)<1e-6:Array.isArray(a)&&Array.isArray(b)?a.length===b.length&&a.every((v,i)=>equivalent(v,b[i])):a===b;
function sameGeometry(a,b){if(!a||!b||a.length!==b.length)return false;const rest=[...b];for(const value of a){const i=rest.findIndex(x=>equivalent(value,x));if(i<0)return false;rest.splice(i,1);}return !rest.length;}
export function createReferenceDxf(g,e){
 const checks=verifyReferenceGraph(g),d=new DxfWriter();d.setUnits(Units.Millimeters);for(const[k,c]of Object.entries(COLORS))d.addLayer(k,c,'CONTINUOUS');const style=d.tables.addStyle('ZHOUZHI');style.fontFileName='Arial Unicode.ttf';
 const expected={inserts:[],texts:[],lines:[],polys:[],pages:[],graphChecks:checks};
 const text=(v,x,y,h=3,layer='TEXT')=>{h*=1.25;const t=String(v).replace(/[\r\n]+/g,' ').trim();const en=d.addText(point3d(x,y),h,t,{layerName:layer});en.textStyle='ZHOUZHI';expected.texts.push({text:t,x,y,h,layer});};
 const line=(a,b,layer)=>{d.addLine(point3d(...a),point3d(...b),{layerName:layer});expected.lines.push({a,b,layer});};
 const poly=(p,layer,closed=false)=>{d.addLWPolyline(p.map(([x,y])=>({point:{x,y}})),{layerName:layer,flags:closed?1:0});expected.polys.push({points:p,layer,closed});};
 const arrow=(a,b,l)=>{const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);if(len<8)return;const ux=dx/len,uy=dy/len,p=[b[0]-ux*3,b[1]-uy*3];poly([[p[0]-ux*2+uy,p[1]-uy*2-ux],p,[p[0]-ux*2-uy,p[1]-uy*2+ux]],l);};
 // One process sheet. The engineering audit, evidence and outstanding
 // decisions travel in the existing report, never as additional CAD frames.
 const budget=g.decision.budget,prefix=g.tagContext?.prefix||'S1';
 const moduleName=g.projectEquipment?.moduleType||'卷式膜';
 const title=moduleName+'装置工艺流程图';
 expected.pages.push({x:0,y:0,width:841,height:594,title});
 poly([[8,8],[833,8],[833,586],[8,586]],'FRAME',true);
 const rule=(x,y,X,Y)=>line([x,y],[X,Y],'FRAME');
 rule(512,8,512,55);rule(512,55,833,55);rule(512,30,833,30);
 rule(742,8,742,55);rule(655,8,655,30);
 text(title,522,39,5.4);
 text('初步设计 · 未审签',751,40,3.3);
 text('批次式 / 单组内循环',522,16,3.3);
 text(prefix+'  主机及接口',663,16,3.2);
 text(g.networkLabel||'示意图     1 / 1',751,16,g.networkLabel?2.45:3.2);
 const legend=[['material','料液'],['permeate','透析液'],['clean','清洗供液'],['drain','排放'],['instrument','仪表']];
 legend.forEach(([l,t],i)=>{const x=28+i*83;line([x,32],[x+23,32],l);if(l!=='instrument')arrow([x,32],[x+23,32],l);text(t,x+29,30.5,3.1);});
 const fact=k=>e.facts.find(f=>f.document===e.primary&&f.key===k&&f.usable)?.value;
 const selected=v=>v!=null&&!/待|候选|参考|未定|不详|未选|^[-—?]+$/.test(String(v))?String(v).trim():'';
 const shellCount=g.nodes.filter(n=>n.kind==='membrane').length;
 const model=selected(fact('F10'));
 text('膜组配置',455,536,4);
 text(shellCount+' 壳 × '+budget.cores+' 芯 / 壳    共 '+budget.elements+' 支',455,524,3.2);
 if(model&&model.length<=42)text('膜元件  '+model,455,512,3.1);
 if(Number(budget.pressure)>0)text('设计最高压力  '+budget.pressure+' bar',28,536,3.5);
 if(g.controlMode)text(g.controlMode,28,524,3.1);
 // All old project text and attributes were removed when the source symbol library was extracted.
 const drawGlyph=(b,symbol)=>{for(const en of referenceSymbols.symbols[symbol].entities){const opt={layerName:'0'};if(en.type==='LINE')b.addLine(point3d(en.vertices[0].x,en.vertices[0].y),point3d(en.vertices[1].x,en.vertices[1].y),opt);else if(en.type==='CIRCLE')b.addCircle(point3d(en.center.x,en.center.y),en.radius,opt);else if(en.type==='ARC')b.addArc(point3d(en.center.x,en.center.y),en.radius,en.startAngle*180/Math.PI,en.endAngle*180/Math.PI,opt);else b.addLWPolyline(en.vertices.map(v=>({point:{x:v.x,y:v.y},bulge:v.bulge})),{...opt,flags:en.shape?1:0});}};
 const guidelineMicron=coilModelSelection(e.facts.find(f=>f.document===e.primary&&f.key==='F10'&&f.usable)?.value).filterMicron;
 // Use the selected value inside a permitted interval. A conflicting selection
 // must not become an apparently confirmed guideline value on the drawing.
 const bagRatings=new Map();
 for(const entry of g.projectEquipment?.entries||[]){
  const source=entry.specSources?.find(s=>Object.hasOwn(s,'designMicron'));
  if(source)for(const id of entry.partIds||[])if(/^bag\d+$/.test(id))bagRatings.set(id,source.designMicron);
 }
 const bagMicron=id=>bagRatings.has(id)?bagRatings.get(id):guidelineMicron;

 const cipReviewIds=['perCip','retCip','cipSelect','cipDrain','cipY','cipTank','cipLevel'];
 const shellSpec=g.projectEquipment?.entries.find(entry=>entry.name==='膜壳');
 const partSpecs=new Map();
 for(const n of g.nodes){
  if(n.kind==='membrane'&&shellSpec?.partIds.includes(n.id)){
   partSpecs.set(n.id,shellSpec);
   continue;
  }
  const motor=g.projectEquipment?.dutySelection&&(n.kind==='pump'||n.id.endsWith('-vfd'));
  if(!motor&&n.kind!=='instrument'&&n.kind!=='valve'&&!cipReviewIds.includes(n.id))continue;
  const entry=g.projectEquipment?.entries.find(r=>r.partIds.includes(n.id));
  if(entry)partSpecs.set(n.id,entry);
 }
 const coreSpec=g.projectEquipment?.entries.find(e=>e.name==='膜元件');
 const attrs=(insert,n)=>{insert.attributesFollowFlag=1;const values={PART_ID:n.id,TAG:n.tag,NAME:n.name,STATUS:n.status,RULE_IDS:n.ruleIds.join(','),QTY:'1（设计提案）',...(n.id==='cipLevel'?{SUPPLY_SCOPE:partSpecs.has(n.id)&&costListIncludes(partSpecs.get(n.id))?'separate':'signal-only'}:{}),SOURCE_DRAWING:g.sourceDrawingHash,...(partSpecs.has(n.id)?{SPEC:partSpecs.get(n.id).model||'待确认',MATERIAL:partSpecs.get(n.id).material||'待确认'}:{}),...(g.projectEquipment?{PROJECT_LEDGER:g.projectEquipment.id,CORES:n.cores===undefined?'':String(n.cores),CONFIGURATION:'design'}:{}),...(n.kind==='membrane'&&coreSpec?{CORE_SPEC:coreSpec.model}:{}),...(/^bag\d+$/.test(n.id)&&bagMicron(n.id)?{FILTER_MICRON:bagMicron(n.id)}:{})};for(const[tag,v]of Object.entries(values)){const a=d.modelSpace.addEntity(new Attrib(point3d(n.x,n.y),2,tag,String(v),{visible:false,layerName:'TEXT'}));a.textStyle='ZHOUZHI';}d.modelSpace.addEntity(new SeqEnd()).ownerBlockRecord=insert.handle;return values;};
 for(const n of g.nodes.filter(n=>n.symbol)){
  const name='ZZ_REF_'+n.id,b=d.addBlock(name);drawGlyph(b,n.symbol);if(n.kind==='tank'){b.addLine(point3d(6,29.25),point3d(6,32));b.addLine(point3d(-6,29.25),point3d(-6,32));}
  const rotation=n.id==='cipDrain'?90:0,ins=d.addInsert(name,point3d(n.x,n.y),{layerName:n.kind==='instrument'?'instrument':'EQUIPMENT',rotationAngle:rotation}),values=attrs(ins,n);expected.inserts.push({name,x:n.x,y:n.y,rotation,attrs:values,symbol:n.symbol,geometry:referenceSymbols.symbols[n.symbol].entities});
  if(n.kind==='tank'){
   text(n.tag,n.x-10,n.y+15,2.6);
   if(n.owner!=='customer'&&Number(n.capacity)>0)text(n.capacity+' m³',n.x-7,n.y+7,2.6);
   if(n.owner==='customer')text('进料 / 循环罐',n.x+18,n.y+21,3.1);
   else text('清洗罐',n.x-10,n.y+22,2.8);
  }else if(n.kind==='membrane'){
   text(n.tag,n.x-20,n.y-6.5,2.6);
  }else if(n.kind==='filter'&&n.id.startsWith('bag')){
   text(n.tag,n.x+32,n.y+10,2.9);
   const micron=bagMicron(n.id);
   if(micron||bagRatings.has(n.id))text(micron?'滤袋 '+micron+'μm':'滤袋精度待确认',n.x+32,n.y+4,2.4);
  }else if(n.kind==='driver'){
   text('FC',n.x-1.3,n.y+2,1.6,'instrument');text(n.tag,n.x-10,n.y+9,2.5,'instrument');
  }else if(n.kind==='instrument'){
   text(n.type,n.x-2,n.y+6.5,2.5,'instrument');text(n.tag,n.x-10,n.y+13,2.6,'instrument');
  }else if(n.type==='VE')text(n.tag,n.x+32,n.y+2,2.4,'EQUIPMENT');
  else if(n.kind==='pump'){
   text(n.tag,n.x-15,n.y-10,3.2);
   const power=partSpecs.get(n.id)?.power||g.pumpSpecs?.find(p=>p.id===n.id)?.fields.find(f=>/功率/.test(f.label)&&/^kw$/i.test(f.unit))?.value;
   text(n.name+(power>0?'  '+power+' kW':''),n.x-15,n.y-18,3);
  }else{
   const drain=n.id==='cipDrain';
   text(n.tag,n.x+(drain?9:-10),n.y-(drain?1:10),2.8);
   if(n.id==='cipY')text('Y 型过滤器',n.x-10,n.y+14,2.8);
  }
 }
 // Pipe blocks use the exact logical edge geometry, with explicit project takeoff in attributes.
 // The CAD's schematic coordinates are never converted to installed pipe metres.
 const pipeData=g.projectEquipment?.piping,pipeParts=(g.projectEquipment?.parts||[]).filter(p=>p.origin==='piping');
 function pipingBlock(part,points,edge,origin=points[0]){
  const name='ZZ_PIPE_'+part.id,b=d.addBlock(name),[ox,oy]=origin;b.addLWPolyline(points.map(([x,y])=>({point:{x:x-ox,y:y-oy}})),{layerName:'0'});
  const ins=d.addInsert(name,point3d(ox,oy),{layerName:edge?.stream||'BOUNDARY'});ins.attributesFollowFlag=1;
  const values={PART_ID:part.id,INTERNAL_ID:part.internalId,NAME:part.name,STATUS:'设计提案',PROJECT_LEDGER:g.projectEquipment.id,MEASURE:part.measure===null?'':String(part.measure),...part.metadata};
  for(const[tag,value]of Object.entries(values)){const a=d.modelSpace.addEntity(new Attrib(point3d(ox,oy),2,tag,String(value),{visible:false,layerName:'TEXT'}));a.textStyle='ZHOUZHI';}d.modelSpace.addEntity(new SeqEnd()).ownerBlockRecord=ins.handle;
  expected.inserts.push({name,x:ox,y:oy,rotation:0,attrs:values});
 }
 const pipeEdges=new Set(),pipeLabels=[],interfaceLabels=[];
 for(const part of pipeParts){const record=pipeData.pipes.find(p=>p.id===part.metadata.PIPE_ID),edge=record?.linkInfo&&g.connections.find(e=>e.from===record.linkInfo.from&&e.to===record.linkInfo.to);if(!edge)throw Error('明确管段未接入当前工艺图：'+part.id);
  if(part.type==='PP'){if(pipeEdges.has(edge.id))throw Error('同一逻辑管段重复登记，需拆分明确起终点');pipeEdges.add(edge.id);pipingBlock(part,edge.points,edge);pipeLabels.push({part,edge});}else if(part.type==='IF'){
   const item=pipeData.interfaces.find(i=>'piping-IF-'+i.id===part.id);
   const boundary=interfaceEndpoints.find(e=>e.key===item?.endpoint);
   if(!boundary||![edge.from,edge.to].includes(boundary.node))throw Error('客户接口未匹配本管段的边界端点：'+part.id);
   const atStart=edge.from===boundary.node;
   const anchor=atStart?edge.points[0]:edge.points.at(-1);
   const adjacent=atStart?edge.points[1]:edge.points.at(-2);
   const dx=adjacent[0]-anchor[0],dy=adjacent[1]-anchor[1],length=Math.hypot(dx,dy);
   if(!length)throw Error('客户接口端点缺少有效连接线：'+item.id);
   const nx=-2*dy/length,ny=2*dx/length;
   pipingBlock(part,[[anchor[0]-nx,anchor[1]-ny],[anchor[0]+nx,anchor[1]+ny]],null,anchor);
   interfaceLabels.push({item,anchor});
  }else{const p=edge.points.at(-1),offset=part.type==='FL'?2:5;pipingBlock(part,[[p[0]-offset,p[1]-2],[p[0]-offset+2,p[1]],[p[0]-offset,p[1]+2]],edge);}
 }
 // Show only a concise interface label at its actual boundary. Full takeoff and
 // source details stay in the internal ledger/attributes, without an appendix.
 const short=(v,max)=>Array.from(String(v||'')).length>max?Array.from(String(v)).slice(0,max-1).join('')+'…':String(v||'');
 for(const edge of g.connections){if(!pipeEdges.has(edge.id))poly(edge.points,edge.stream);if(!edge.measurement&&!g.nodes.find(n=>n.id===edge.to)?.kind?.match(/junction|valve/)){const ps=edge.points;arrow(ps.at(-2),ps.at(-1),edge.stream);}}
 // Junction dots exist only at declared manifold junctions; crossing pipelines are not graph connections.
 for(const [x,y,l]of [[135,120,'material'],[210,120,'material'],[255,120,'material'],[370,120,'material'],[475,120,'material'],[565,120,'material'],[715,120,'material'],[690,500,'permeate']])d.addCircle(point3d(x,y),.7,{layerName:l});
 for(const n of g.nodes.filter(n=>n.kind==='membrane'))for(const[x,y,l]of [[475,n.y-8.4375,'material'],[565,n.y-8.4375,'material'],[630,n.y+16,'permeate']])d.addCircle(point3d(x,y),.7,{layerName:l});
 for(const n of g.nodes.filter(n=>/^bag\d+$/.test(n.id)))for(const[x,y]of [[210,n.y+11.19690019],[255,n.y]])d.addCircle(point3d(x,y),.7,{layerName:'material'});
 // The only customer equipment in this verified topology is the feed tank.
 // Distinguish the owner's scope without inventing a peripheral package.
 const dashedBox=(x,y,w,h)=>{
  for(let i=0;i<w;i+=6)for(const Y of [y,y+h])line([x+i,Y],[x+Math.min(i+4,w),Y],'BOUNDARY');
  for(let i=0;i<h;i+=6)for(const X of [x,x+w])line([X,y+i],[X,y+Math.min(i+4,h)],'BOUNDARY');
 };
 dashedBox(49,169,82,49);
 text('S0 客户范围',85,224,3,'BOUNDARY');
 const outlet=(x,y,label)=>{
  poly([[x,y-5],[x+19,y-5],[x+24,y],[x+19,y+5],[x,y+5]],'BOUNDARY',true);
  text(label,x+2,y-1.3,2.4,'BOUNDARY');
 };
 outlet(805,500,'透析液');outlet(805,120,'排料');
 text('清洗排放',76,281,2.9);
 text('浓液内循环',442,71,3,'material');
 text('生产浓液回进料罐',165,464,3,'material');
 text('清洗透析液回CIP罐',165,439,3,'permeate');
 text('清洗浓液回CIP罐',165,394,3,'material');
 // Place arrows on the actual long return runs. Direction comes from the
 // ordered graph, including when the return bends before reaching a tank.
 for(const edge of g.connections){
  if(edge.measurement)continue;
  for(let i=1;i<edge.points.length;i++){
   const [x,y]=edge.points[i-1],[X,Y]=edge.points[i];
   if(y===Y&&Math.abs(X-x)>=120)arrow([x,y],[(x+X)/2,y],edge.stream);
  }
 }
 // Position only annotation text; never move equipment, pipe geometry or takeoff.
 // Short filter branches otherwise put a pipe caption over the next filter tag.
 const width=(s,h)=>Array.from(s).reduce((n,c)=>n+h*(c.codePointAt(0)>255?1:.64),0);
 const bounds=t=>[t.x-1,t.y-t.h*.25-1,t.x+width(t.text,t.h)+1,t.y+t.h+1];
 const overlaps=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
 const glyphBounds=expected.inserts.filter(i=>i.geometry).map(i=>{const ps=[];for(const en of i.geometry){if(en.vertices)ps.push(...en.vertices);if(en.center){ps.push({x:en.center.x-en.radius,y:en.center.y-en.radius},{x:en.center.x+en.radius,y:en.center.y+en.radius});}}const a=i.rotation*Math.PI/180,coords=ps.map(p=>[i.x+p.x*Math.cos(a)-p.y*Math.sin(a),i.y+p.x*Math.sin(a)+p.y*Math.cos(a)]);return[Math.min(...coords.map(p=>p[0]))-1,Math.min(...coords.map(p=>p[1]))-1,Math.max(...coords.map(p=>p[0]))+1,Math.max(...coords.map(p=>p[1]))+1];});
 expected.pipeLabelBounds=[];
 const leaderBounds=[];
 const hitsBox=(a,b,box)=>{let lo=0,hi=1;for(let axis=0;axis<2;axis++){const delta=b[axis]-a[axis],min=box[axis]+.001,max=box[axis+2]-.001;if(Math.abs(delta)<1e-9){if(a[axis]<=min||a[axis]>=max)return false;}else{let u=(min-a[axis])/delta,v=(max-a[axis])/delta;if(u>v)[u,v]=[v,u];lo=Math.max(lo,u);hi=Math.min(hi,v);if(lo>=hi)return false;}}return hi>0&&lo<1;};

 // Both lines of a boundary caption move together. Reserve space for each
 // caption before placing the pipe labels, including two ports on one tank.
 for(const {item,anchor:[ax,ay]} of interfaceLabels){
  const title=short(item.customerTag||item.equipment||item.id,28);
  const detail=[short(item.connectionType,12),item.owner&&item.owner+'接口'].filter(Boolean).join(' · ')||'接口';
  const h=2.75,w=Math.max(width(title,h),width(detail,h));
  const occupied=[...expected.texts.map(bounds),...glyphBounds];
  const candidates=[];
  for(const radius of [7,15,25,38,54,72]){
   for(const x of [ax+radius,ax-radius-w,ax-w/2]){
    for(const y of [ay+radius+7,ay-radius,ay+3])candidates.push([x,y]);
   }
  }
  const position=candidates.find(([x,y])=>{
   const box=[x-1,y-7-h*.25-1,x+w+1,y+h+1];
   return box[0]>10&&box[2]<831&&box[1]>55&&box[3]<530&&
    !occupied.some(obstacle=>overlaps(box,obstacle))&&
    !g.connections.some(edge=>edge.points.slice(1).some((b,i)=>hitsBox(edge.points[i],b,box)));
  });
  if(!position)throw Error('客户接口 '+item.id+' 的标注位置不足，请核对排版');
  text(title,position[0],position[1],2.2,'BOUNDARY');
  text(detail,position[0],position[1]-7,2.2,'BOUNDARY');
 }
 // Keep every measured pipe block. A single caption suffices on both
 // sides of a straight-through fitting only when all design fields agree.
 const pipeCaption=part=>[part.metadata.DN,part.metadata.PN,part.metadata.MATERIAL].map(selected).filter(Boolean).join('-')||'规格待确认';
 const sameRun=(a,b)=>a.edge.stream===b.edge.stream&&a.edge.to===b.edge.from&&
  ['cipY','perCheck'].includes(b.edge.from)&&
  ['DN','PN','MATERIAL','WALL'].every(k=>a.part.metadata[k]===b.part.metadata[k]);
 const captions=pipeLabels.filter(b=>!pipeLabels.some(a=>sameRun(a,b)));
 for(const {part,edge}of captions){const label=pipeCaption(part),h=3.5,w=width(label,h),old=edge.points[Math.floor((edge.points.length-1)/2)],candidates=[[old[0]+2,old[1]+5]];
  const segments=edge.points.slice(1).map((b,i)=>({a:edge.points[i],b})).sort((s,t)=>Math.hypot(t.b[0]-t.a[0],t.b[1]-t.a[1])-Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1]));
  for(const {a,b}of segments){const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;for(const shift of [0,6,-6,12,-12,18,-18,24,-24]){if(a[0]===b[0])candidates.push([x+3,y+shift],[x-w-3,y+shift]);else candidates.push([x-w/2+shift,y+5],[x-w/2+shift,y-h-3]);}}
  const occupied=[...expected.texts.map(bounds),...glyphBounds,...leaderBounds];
  const clear=([x,y])=>{const b=bounds({text:label,x,y,h});return b[0]>10&&b[2]<831&&b[1]>55&&b[3]<530&&!occupied.some(o=>overlaps(b,o))&&!g.connections.some(e=>e.points.slice(1).some((q,i)=>hitsBox(e.points[i],q,b)));};
  let position=candidates.find(clear),leader=null;
  // A short branch can have no room directly beside it. Place only the
  // annotation farther away and point back with a separate TEXT-layer leader.
  // No process line, equipment position, pipe length or connection is changed.
  if(!position){
   const longest=segments[0],anchor=[(longest.a[0]+longest.b[0])/2,(longest.a[1]+longest.b[1])/2];
   search:for(const dy of [18,-18,30,-30,42,-42,60,-60])for(const dx of [0,-24,24,-48,48,-72,72]){
    const candidate=[anchor[0]-w/2+dx,anchor[1]+dy];if(!clear(candidate))continue;
    const box=bounds({text:label,x:candidate[0],y:candidate[1],h}),mx=(box[0]+box[2])/2,my=(box[1]+box[3])/2;
    for(const target of [[box[0]-1.5,my],[box[2]+1.5,my],[mx,box[1]-1.5],[mx,box[3]+1.5]]){
     const paths=[[anchor,target],[anchor,[anchor[0],target[1]],target],[anchor,[target[0],anchor[1]],target]];
     for(const shift of [6,-6,12,-12,24,-24,36,-36])paths.push([anchor,[anchor[0],anchor[1]+shift],[target[0],anchor[1]+shift],target]);
     const safe=paths.map(path=>path.filter((p,i)=>i===0||p[0]!==path[i-1][0]||p[1]!==path[i-1][1])).find(path=>path.slice(1).every((b,i)=>![...occupied,box].some(obstacle=>hitsBox(path[i],b,obstacle))));
     if(safe){position=candidate;leader=safe;break search;}
    }
   }
  }
  if(!position)throw Error('管段 '+part.metadata.PIPE_ID+' 的标注位置不足，需人工核对排版；未移动设备或猜测尺寸');
  text(label,position[0],position[1],h/1.25,edge.stream);
  if(leader){
   poly(leader,'TEXT');const[a,b]=leader,len=Math.hypot(b[0]-a[0],b[1]-a[1]);
   if(len>0){const ux=(b[0]-a[0])/len,uy=(b[1]-a[1])/len,size=Math.min(1.5,len/3);poly([[a[0]+ux*size-uy*size*.45,a[1]+uy*size+ux*size*.45],a,[a[0]+ux*size+uy*size*.45,a[1]+uy*size-ux*size*.45]],'TEXT');}
   for(let i=1;i<leader.length;i++)leaderBounds.push([Math.min(leader[i-1][0],leader[i][0])-.8,Math.min(leader[i-1][1],leader[i][1])-.8,Math.max(leader[i-1][0],leader[i][0])+.8,Math.max(leader[i-1][1],leader[i][1])+.8]);
  }
  expected.pipeLabelBounds.push({pipeId:part.metadata.PIPE_ID,bounds:bounds(expected.texts.at(-1)),occupied,...(leader?{leader:{points:leader,layer:'TEXT',annotationOnly:true}}:{})});
 }
 expected.graph=g;expected.sourceHashes=e.sourceHashes;
 const bytes=Buffer.from(d.stringify());expected.originalDxf=bytes.toString();return {bytes,manifest:expected};
}
function canonical(en){
 const p=v=>[norm(v.x),norm(v.y)];
 if(en.type==='LINE')return ['LINE',en.vertices.map(p)];
 if(en.type==='CIRCLE')return ['CIRCLE',p(en.center),norm(en.radius)];
 if(en.type==='ARC')return ['ARC',p(en.center),norm(en.radius),norm(en.startAngle),norm(en.endAngle)];
 if(en.type==='LWPOLYLINE')return ['LWPOLYLINE',!!en.shape,en.vertices.map(v=>[...p(v),norm(v.bulge||0)])];
 return null;
}
function read(bytes){const raw=bytes.toString(),d=new DxfParser().parseSync(raw),lines=raw.split(/\r?\n/),attributes=new Map();let section='',r=null,parent=null;const end=()=>{if(!r)return;const one=c=>r.pairs.find(p=>p[0]===c)?.[1];if(r.type==='SECTION')section=one(2);if(section==='ENTITIES'){if(r.type==='INSERT'){parent=one(2);attributes.set(parent,{});}else if(r.type==='ATTRIB'&&parent)attributes.get(parent)[one(2)]=decode(one(1));else parent=null;}if(r.type==='ENDSEC')section='';};for(let i=0;i+1<lines.length;i+=2){const c=Number(lines[i].trim()),v=lines[i+1].trim();if(c===0){end();r={type:v,pairs:[]};}else r?.pairs.push([c,v]);}end();return{d,attributes};}
// Only the native editable template has this coordinate contract. Match ordered
// vertices in the re-opened file. The manifest still supplies port names and modes.
function readRoutes(d,graph){
 const paths=[];
 function collect(e,layer,dx=0,dy=0){
  if(e.type!=='LWPOLYLINE'||e.shape||e.vertices.some(p=>p.bulge))return;
  paths.push({layer,points:e.vertices.map(p=>[p.x+dx,p.y+dy])});
 }
 for(const e of d.entities){
  collect(e,e.layer);
  if(e.type!=='INSERT'||!e.name.startsWith('ZZ_PIPE_'))continue;
  const b=d.blocks[e.name];
  if(!b||e.rotation||(e.xScale??1)!==1||(e.yScale??1)!==1||e.rowCount>1||e.columnCount>1)throw Error('管段块变换或阵列待核对 '+e.name);
  for(const child of b.entities)collect(child,child.layer==='0'?e.layer:child.layer,e.position.x-(b.position?.x||0),e.position.y-(b.position?.y||0));
 }
 for(const node of graph.nodes.filter(n=>n.kind==='membrane'||n.symbol==='袋式过滤器')){
  const ref=d.entities.find(e=>e.type==='INSERT'&&e.name==='ZZ_REF_'+node.id);
  if(!ref||!equivalent([ref.position.x,ref.position.y],[node.x,node.y])||ref.rotation||
     (ref.xScale??1)!==1||(ref.yScale??1)!==1||ref.rowCount>1||ref.columnCount>1)
    throw Error('回读管口基准变化 '+node.id);
 }
 const connections=graph.connections.map(edge=>{
  const matches=paths.filter(p=>p.layer===edge.stream&&equivalent(p.points,edge.points));
  if(matches.length!==1)throw Error('回读管线缺失、方向变化或重复 '+edge.from+' → '+edge.to);
  paths.splice(paths.indexOf(matches[0]),1);
  return {...edge,points:matches[0].points};
 });
 return {...graph,connections};
}
export function verifyReferenceReadback(bytes,m){
 const{d,attributes}=read(bytes),issues=[],almost=(a,b)=>Math.abs(a-b)<.001;
 const own=new DxfParser().parseSync(m.originalDxf||'');
 for(const ins of m.inserts){const r=d.entities.filter(en=>en.type==='INSERT'&&en.name===ins.name);if(r.length!==1||!almost(r[0]?.position.x,ins.x)||!almost(r[0]?.position.y,ins.y)||!almost(r[0]?.rotation||0,ins.rotation))issues.push('块或坐标变化：'+ins.name);if(JSON.stringify(attributes.get(ins.name))!==JSON.stringify(ins.attrs))issues.push('位号或来源属性变化：'+ins.name);const expected=own.blocks[ins.name]?.entities.map(canonical).filter(Boolean),actual=d.blocks[ins.name]?.entities.map(canonical).filter(Boolean);if(!sameGeometry(expected,actual))issues.push('原CAD符号几何变化：'+ins.name);}
 const texts=d.entities.filter(en=>en.type==='TEXT');for(const t of m.texts)if(!texts.some(en=>decode(en.text)===t.text&&en.layer===t.layer&&almost(en.textHeight,t.h)&&almost(en.startPoint.x,t.x)&&almost(en.startPoint.y,t.y)))issues.push('文字缺失：'+t.text.slice(0,30));
 const original=own.entities.filter(en=>canonical(en)).map(en=>[en.layer,canonical(en)]),actual=d.entities.filter(en=>canonical(en)).map(en=>[en.layer,canonical(en)]);if(!sameGeometry(original,actual))issues.push('管线、箭头、交点或图框变化');
 if(d.entities.filter(en=>en.type==='INSERT').length!==m.inserts.length)issues.push('部件块数量变化');if(issues.length)throw Object.assign(Error('工艺图原生回读失败：'+issues.slice(0,4).join('；')),{issues});
 const actualGraph=readRoutes(d,m.graph),topology=verifyReferenceGraph(actualGraph);return{passed:true,matchedPaths:actualGraph.connections.length,dxfSha256:fingerprint(bytes),editableBlocks:m.inserts.length,attributes:[...attributes.values()].reduce((a,b)=>a+Object.keys(b).length,0),textObjects:texts.length,connections:m.graph.connections.length,pages:m.pages.length,topology,engineeringApproved:false};
}
export function renderReferenceSvg(bytes,page){
 const{d}=read(bytes),items=[],colors={material:'#8f7900',permeate:'#1c4ddd',clean:'#c52727',drain:'#777777',instrument:'#238247',EQUIPMENT:'#008b9d',TEXT:'#17394b',FRAME:'#17394b',PENDING:'#ab481d',BOUNDARY:'#ad27bb'};
 const draw=(en,dx=0,dy=0,rotation=0,inherit='TEXT')=>{const a=rotation*Math.PI/180,tr=v=>({x:dx+v.x*Math.cos(a)-v.y*Math.sin(a),y:dy+v.x*Math.sin(a)+v.y*Math.cos(a)}),point=v=>{const p=tr(v);return[p.x,594-p.y];},layer=en.layer==='0'?inherit:en.layer,c=colors[layer]||'#17394b';
  if(en.type==='INSERT'){for(const child of d.blocks[en.name]?.entities||[])draw(child,en.position.x,en.position.y,en.rotation||0,layer);return;}
  if(en.type==='LINE')items.push(`<path d="M${point(en.vertices[0])} L${point(en.vertices[1])}" stroke="${c}"/>`);
  else if(en.type==='LWPOLYLINE')items.push(`<${en.shape?'polygon':'polyline'} points="${en.vertices.map(point).join(' ')}" stroke="${c}"/>`);
  else if(en.type==='CIRCLE')items.push(`<circle cx="${point(en.center)[0]}" cy="${point(en.center)[1]}" r="${en.radius}" stroke="${c}"/>`);
  else if(en.type==='ARC'){let delta=en.endAngle-en.startAngle;while(delta<0)delta+=Math.PI*2;const p1=point({x:en.center.x+en.radius*Math.cos(en.startAngle),y:en.center.y+en.radius*Math.sin(en.startAngle)}),p2=point({x:en.center.x+en.radius*Math.cos(en.endAngle),y:en.center.y+en.radius*Math.sin(en.endAngle)});items.push(`<path d="M${p1} A${en.radius} ${en.radius} 0 ${delta>Math.PI?1:0} 0 ${p2}" stroke="${c}"/>`);}
  else if(en.type==='TEXT')items.push(`<text x="${en.startPoint.x}" y="${594-en.startPoint.y}" font-size="${en.textHeight}" stroke="none" fill="${c}">${escape(decode(en.text))}</text>`);
 };for(const en of d.entities)draw(en);return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${page.x} 0 841 594" width="2523" height="1782"><rect x="${page.x}" width="841" height="594" fill="white"/><g fill="none" stroke-width="0.45" font-family="Arial Unicode MS,Noto Sans CJK SC,sans-serif">${items.join('')}</g></svg>`;
}
