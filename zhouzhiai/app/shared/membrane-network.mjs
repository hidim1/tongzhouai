// Stable node IDs keep route membership, explicit streams and shared assets
// independent of the display order. Empty legacy projects retain their old key.
const fail=m=>{throw Object.assign(Error(m),{status:400})};
const str=(v,max=100)=>{if(v==null)return '';if(typeof v!=='string'||v.length>max||/[\x00-\x1f]/.test(v))fail('路线字段格式或长度无效');return v.trim()};
const list=v=>{if(v==null)return [];if(!Array.isArray(v)||v.length>300)fail('路线配置列表无效');return v};
export function networkShape(raw){
 const groups=list(raw?.groups).map(g=>({id:str(g.id),custom:str(g.custom,60),count:str(g.count,6),route:str(g.route,40),running:str(g.running,6),model:str(g.model)}));
 const links=list(raw?.links).map(e=>({from:str(e.from),to:str(e.to),stream:str(e.stream,48),flow:str(e.flow,20)}));
 const assets=list(raw?.assets).map(a=>({name:str(a.name),replace:str(a.replace),members:[...new Set(list(a.members).map(x=>str(x)))],qty:str(a.qty,18),unit:str(a.unit,12),spec:str(a.spec,180),material:str(a.material),brand:str(a.brand)}));
 if(new Set(groups.map(g=>g.id)).size!==groups.length)fail('同一模块重复分配');
 return groups.length||links.length||assets.length?{network:{groups,links,assets}}:{};
}
export function projectWide(d){
 const nodes=d?.processRoutes?.nodes?.slice(0,Number(d.values?.F5)||0)||[];
 return nodes.length>1||nodes.some(n=>+n.values?.deviceCount>1)||!!networkShape(d?.processRoutes?.network).network;
}
export function layout(d){
 const ns=d.processRoutes.nodes.slice(0,Number(d.values.F5)||0),{groups=[],links=[],assets=[]}=networkShape(d.processRoutes.network).network||{};
 if(!ns.length||ns.length!==Number(d.values.F5))fail('请先选好全部工艺模块');
 const ids=new Set(ns.map(n=>n.id)),routes=new Map();
 if(groups.some(g=>!ids.has(g.id)))fail('路线中有已移除的模块，请更新配置');
 const modules=ns.map((n,i)=>{
  const g=groups.find(x=>x.id===n.id)||{},route=g.route||'路线一',type=n.type||g.custom,count=Number(n.type?n.values.deviceCount:g.count),online=n.values.pub_online;
  if(!type)fail('请先选好全部工艺模块，或在路线分配中填写项目专用设备');
  if(g.running&&online&&+g.running!==+online)fail('流程'+(i+1)+' 的运行台数与工艺参数不一致');
  const running=g.running||online?Number(g.running||online):null;
  if(!Number.isSafeInteger(count)||count<1||count>999)fail('流程'+(i+1)+' 请填写有效台数');
  if(running!==null&&(!Number.isInteger(running)||running<0||running>count))fail('运行台数应为零至设备台数之间的整数');
  if(!routes.has(route))routes.set(route,[]);
  const ref='M'+String(i+1).padStart(2,'0'),m={id:n.id,ref,type,custom:!n.type,route,count,running,model:g.model||'',label:route+' / '+ref+' '+type};
  routes.get(route).push(m);return m;
 });
 const num=x=>x===''?null:/^\d+(\.\d+)?$/.test(x)&&Number.isFinite(+x)?+x:fail('数量与流量须为非负数，未知请留空');
 const seen=new Set();
 for(const e of links){
  if(!ids.has(e.from)||!ids.has(e.to)||e.from===e.to||!e.stream)fail('请核实物流的起点、终点和介质');
  const key=JSON.stringify([e.from,e.to,e.stream]);if(seen.has(key))fail('同一物流连接重复');seen.add(key);e.flow=num(e.flow);
 }
 const replaced=new Set();
 for(const a of assets){
  if(!a.name||!a.unit||!a.members.length||a.members.some(id=>!ids.has(id)))fail('请核实共用或补充物料名称、单位及所属模块');
  a.qty=num(a.qty);
  for(const id of a.members)if(a.replace){const k=id+'|'+a.replace;if(replaced.has(k))fail('同一模块物料不能重复归入共用系统');replaced.add(k)}
 }
 return {modules,links,assets};
}
