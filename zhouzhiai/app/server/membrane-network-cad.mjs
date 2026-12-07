import {drawPressure} from './membrane-pressure-plan.mjs';
import {drawDesign} from './membrane-route-design.mjs';
import {DxfWriter,point3d,Units} from './vendor/dxf-writer-2.10.1/index.mjs';
import DxfParser from 'dxf-parser';
import {buildProjectEquipment} from './membrane-project-equipment.mjs';
import {createReferenceDxf,verifyReferenceReadback} from './membrane-flow-reference-cad.mjs';
import {unitInput,fail,linkLabel} from './membrane-network-plan.mjs';
const decode=s=>s.replace(/\\U\+([0-9a-f]{4})/gi,(_,n)=>String.fromCharCode(parseInt(n,16)));
export function networkCad(d,plan,unit){
 if(unit){
  const m=plan.modules.find(x=>x.units.includes(unit));
  if(!m?.detail)fail('当前单机尚无可核实的详细工艺图');
  const input=unitInput(d,m,m.units.indexOf(unit));let cad;
  buildProjectEquipment(input.draft,input.node,null,null,null,(g,e)=>{
   const ledger=g.projectEquipment;
   for(const entry of ledger.entries){
    const r=plan.rows.find(x=>x.module===m.id&&x.sourceKey===entry.key);
    if(r){entry.model=r.spec;entry.material=r.material}
   }
   g.networkLabel=unit+' / '+plan.version.slice(0,10);
   cad=createReferenceDxf(g,e);
  });
  if(!cad)fail('单机图纸依据不足');
  return {bytes:cad.bytes,verify:b=>verifyReferenceReadback(b,cad.manifest)};
 }
 const w=new DxfWriter();w.setUnits(Units.Millimeters);
 for(const [k,c] of Object.entries({UNIT:7,FLOW:4,COMMON:3,NOTE:8}))w.addLayer(k,c,'CONTINUOUS');
 w.tables.addStyle('ZHOUZHI').fontFileName='Arial Unicode.ttf';
 const labels=[],lines=[];
 const text=(x,y,s,layerName='UNIT',h=4)=>{s=String(s).trim().replace(/[\r\n]/g,' ');w.addText(point3d(x,y),h,s,{layerName}).textStyle='ZHOUZHI';labels.push(s)};
 const line=(a,b,layerName='FLOW')=>{w.addLine(point3d(...a),point3d(...b),{layerName});lines.push([a,b])};
 const box=(x,y,width,height,l)=>{const pts=[[x,y],[x+width,y],[x+width,y-height],[x,y-height],[x,y]];for(let i=1;i<pts.length;i++)line(pts[i-1],pts[i],l)};
 text(0,30,(d.values.B4||'项目')+'   工艺流程总图   '+plan.version.slice(0,10),'UNIT',7);
 text(0,15,'仅绘已明确物流。设备框内逐台列示，运行与备用分配按工况核对。','NOTE');
 const pos=new Map();let y=0;
 for(const route of new Set(plan.modules.map(m=>m.route))){
  const group=plan.modules.filter(m=>m.route===route);
  const n=plan.links.filter(e=>group.some(m=>[e.from,e.to].includes(m.id))).length;
  text(0,y,route,'UNIT',5);const top=y-20-n*10;
  let x=0;
  for(const m of group){
   const width=Math.max(180,20+12*plan.links.filter(e=>[e.from,e.to].includes(m.id)).length);
   box(x,top,width,35+10*m.count,'UNIT');pos.set(m.id,{x:x+12,y:top,bus:top+8,route});
   text(x+6,top-10,m.ref+'  '+m.type+'  × '+m.count);
   text(x+6,top-20,m.running===null?'运行分配待确认':'运行 '+m.running+'   备用 '+(m.count-m.running),'NOTE');
   m.units.forEach((id,k)=>text(x+6,top-32-10*k,id+'  '+(m.prefix&&(+m.prefix.slice(1)+k<=9)?m.prefix[0]+(+m.prefix.slice(1)+k):'')+'  '+m.model));
   const shared=plan.assets.filter(a=>a.members.includes(m.id)).map(a=>a.ref);
   if(shared.length)text(x+6,top-30-10*m.count,shared.join(' / '),'COMMON');
   x+=width+32;
  }
  y=top-60-10*Math.max(...group.map(m=>m.count));
 }
 const tracks=new Map(),track=p=>{const v=tracks.get(p.route)||p.bus;tracks.set(p.route,v+10);return v};
 plan.links.forEach((e,i)=>{
  const a=pos.get(e.from),b=pos.get(e.to),x=a.x,z=b.x,u=track(a),v=a.route===b.route?u:track(b),lane=-25-i*12;
  a.x+=12;b.x+=12;
  const points=[[x,a.y],[x,u],...(a.route===b.route?[]:[[lane,u],[lane,v]]),[z,v],[z,b.y]];
  for(let k=1;k<points.length;k++)line(points[k-1],points[k]);
  for(const dx of [-2,2])line([z+dx,b.y+4],[z,b.y]);
  const tag='L'+(i+1);text(x+1,u+1,tag,'FLOW',3);text(z+1,b.y+4,tag,'FLOW',3);
  text(0,y,tag+'   '+linkLabel(plan,e),'FLOW');y-=10;
 });
 for(const a of plan.assets){
  const r=plan.rows.find(r=>r.id===a.ref);
  text(0,y,[a.ref,a.scope,r.name,(r.qty??'待确认')+r.unit,r.spec,r.material].join('   '),'COMMON');y-=11;
 }
 for(const m of plan.modules){
  if(m.routeDesign)y=drawDesign(m,y-22,{text,line,box});
  if(m.pressure)y=drawPressure(m,y-12,{text,line,box});
 }
 const bytes=Buffer.from(w.stringify());
 return {bytes,verify(b){
  const ents=new DxfParser().parseSync(b.toString()).entities;
  const actual=ents.filter(e=>e.type==='TEXT').map(e=>decode(e.text)).sort();
  const key=p=>p.map(a=>a.map(v=>Math.round(v*1000)).join(',')).join('/');
  const paths=ents.filter(e=>e.type==='LINE').map(e=>key(e.vertices.map(v=>[v.x,v.y]))).sort();
  if(JSON.stringify(actual)!==JSON.stringify([...labels].sort())||JSON.stringify(paths)!==JSON.stringify(lines.map(key).sort()))fail('总图回读发现文字或连接线差异');
  return {passed:true,labels:labels.length,lines:lines.length};
 }};
}
