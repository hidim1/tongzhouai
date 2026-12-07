import {detachPressureSchedule,matchedSchedule} from './membrane-design-intake.mjs';
import {pressurePlan,addStudyInstruments} from './membrane-pressure-plan.mjs';
import {routeDesign} from './membrane-route-design.mjs';
import {catalog} from '../shared/membrane-step-one-catalog.mjs';
import {calculatePublicModule} from '../shared/membrane-step-one-public-math.mjs';
import {createHash} from 'node:crypto';
import {normalizeStepOne,engineeringKey,moduleFields,moduleConditions,pressureResults} from '../shared/membrane-step-one.mjs';
import {layout} from '../shared/membrane-network.mjs';
import {missingArrangementValues} from '../shared/membrane-case-workflow.mjs';
import {buildProjectEquipment} from './membrane-project-equipment.mjs';
import {costListIncludes,projectCostSpec} from './membrane-selected-cost-spec.mjs';

export const hash=x=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:JSON.stringify(x)).digest('hex');
export const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const coil=t=>['卷式纳滤','卷式反渗透'].includes(t);
export function unitInput(d,m,index=0){
 const draft=structuredClone(d),ns=draft.processRoutes.nodes,at=ns.findIndex(n=>n.id===m.id),node=ns[at];
 // One unit is the sizing basis. Earlier same-type units only reserve tag numbers.
 if(index)ns.splice(at,0,{...node,id:'route-00000000-0000-4000-8000-000000000000',values:{...node.values,deviceCount:String(index)}});
 const detached=detachPressureSchedule(node);
 node.values.deviceCount='1';draft.values.F5=String(+d.values.F5+(index?1:0));
 if(node.review?.values)Object.assign(node.review.values,missingArrangementValues(node));
 return {draft,node,detached};
}
export function planProject(input,edits={},sources=new Map()){
 const d=normalizeStepOne(input),plan=layout(d),rows=[],warnings=[];
 // Derive only an unbranched production stream whose source, time and
 // online count are explicit. Never assign the remaining flow to a branch.
 for(const edge of plan.links){
  const src=plan.modules.find(m=>m.id===edge.from),node=d.processRoutes.nodes.find(n=>n.id===edge.from);
  const stream=/^(透析液|透析|产水|滤液)$/.test(edge.stream)?'product':/^(浓液|浓缩液|浓水)$/.test(edge.stream)?'retentate':null;
  const pattern=stream==='product'?/^(透析液|透析|产水|滤液)$/:/^(浓液|浓缩液|浓水)$/;
  if(!stream||!coil(node.type)||src.running===null||node.values.C8!=='批次式'||!(+node.values.C11>0)||plan.links.filter(x=>x.from===edge.from&&pattern.test(x.stream)).length!==1)continue;
  const result=pressureResults(node.values),basis=node.review?.values?.designBasis;
  const volume=basis==='回收率'?(stream==='product'?result.C16:result.C13):basis==='浓缩倍率'?(stream==='product'?result.factorFiltrate:result.factorConcentrate):null;
  if(!Number.isFinite(volume)||volume<0)continue;
  const mean=+(src.running*volume/Number(node.values.C11)).toFixed(6);
  edge.availableMean=mean;
  if(edge.flow!==null&&edge.flow>mean+0.000001)warnings.push(src.ref+' '+edge.stream+' 所填流量高于生产批次平均值，请核实储罐和运行时段。');
 }
 for(const m of plan.modules){
  const {draft,node,detached}=unitInput(d,m);
  if(detached)warnings.push(m.ref+' 设计压力已改变，停用配套的 40 bar 物料和泵工况。原装芯、排列及清洗罐需复核。');
  m.coil=coil(node.type)&&['F14','C10','C11','F7','F10','F11'].some(k=>node.values[k]?.trim());
  m.params=moduleFields(node.type).filter(f=>node.values[f.cell]&&f.cell!=='deviceCount').map(f=>[f.label,node.values[f.cell],f.unit||'']);
  const profile=catalog.publicCatalog.profiles[node.type];
  if(profile){
   const calc=calculatePublicModule(profile.kind,node.values);
   for(const f of profile.fields.filter(f=>f.auto)){
    const v=calc.outputs[f.cell]??calc.outputs[f.cell.replace(/^pub_/,'')];
    if(Number.isFinite(v))m.params.push([f.label,v,f.unit||'']);
   }
   warnings.push(...calc.warnings.map(w=>m.ref+' '+w));
  }
  m.conditions=moduleConditions(node,d.values,d.notes).values;
  m.units=Array.from({length:m.count},(_,k)=>m.ref+'-'+String(k+1).padStart(2,'0'));
  if(!m.coil){
   rows.push({id:m.id+'/system',whole:true,section:m.label,name:m.custom?m.type:m.type+'设备',spec:m.model,material:'',brand:'',qty:m.count,unit:'台',module:m.id});
   if(node.type==='DTRO'){
    // A membrane element count is not necessarily a count of DT modules.
    const hits=[...(node.values.processRequirement||'').normalize('NFKC').matchAll(/(?:^|[。;\n])\s*每台(?:设备)?\s*DTRO膜组件数量\s*[:=]?\s*([1-9]\d{0,4})\s*(?:个|套|支)?\s*(?=$|[。;\n])/gi)];
    const per=hits.length===1?Number(hits[0][1]):null;
    for(const [key,name] of [['check','透析出口止回阀'],['sample','透析出口取样阀']])
     rows.push({id:m.id+'/dtro-'+key,section:m.label+' · 整机内含',name,spec:'每组件 1 台',material:'',brand:'',unit:'台',per,qty:per===null?null:per*m.count,module:m.id,sourceKey:'dtro-'+key});
    if(!per)warnings.push(m.ref+' 请在工艺要求中单独一行填写“每台DTRO膜组件数量＝实际数值”，两类出口阀逐组件核量。');
   }else warnings.push(m.ref+' 按整机列项，内部物料需依据本机资料补充。');
   continue;
  }
  const ledger=buildProjectEquipment(draft,node,null,sources.get(m.id));
  m.prefix=ledger.tagContext?.prefix||null;m.design=ledger.design;
  m.detail=ledger.profile==='industrial-coil-batch-one-loop'&&!sources.has(m.id);
  if(!m.detail)warnings.push(m.ref+' '+(ledger.scopeIssue||'单机详图待核对'));
  if(m.prefix&&Number(m.prefix.slice(1))+m.count-1>9){m.detail=false;warnings.push(m.ref+' 同类设备位号超出 1–9，扩展编号待确认。')}
  for(const e of ledger.entries){
   if(e.configuration==='excluded'||!costListIncludes(e))continue;
   const q=Number.isFinite(e.quantity)?e.quantity:null;
   rows.push({id:m.id+'/'+e.key,module:m.id,section:m.label+' · '+e.section,name:e.name,spec:projectCostSpec(e)||(e.key==='cost-35'&&e.model==='面积待确认'?'面积待确认':''),material:e.material||'',brand:e.brand||'',unit:e.unit||'',per:q,qty:q===null?null:q*m.count,sourceKey:e.key});
  }
  if(!sources.has(m.id))addStudyInstruments(m,node,rows,warnings,matchedSchedule(node.values,node.review?.values||{}),detached,d.values.C20);
 }
 for(const [i,a] of plan.assets.entries()){
  const members=plan.modules.filter(m=>a.members.includes(m.id));
  if(!a.replace&&rows.some(r=>a.members.includes(r.module)&&r.name===a.name))
   warnings.push(a.name+' 在所属模块中已有同名物料，当前按新增计量。如为共用，请填写“替代物料”以免重复。');
  if(a.replace){
   for(const m of members){
    const hits=rows.filter(r=>r.module===m.id&&r.name===a.replace);
    if(hits.length>1)fail(m.ref+' 有多个同名部件，不能整批替代 '+a.replace+'，请在清单逐项调整数量');
    if(!hits.length){warnings.push(m.ref+' 无单列“'+a.replace+'”，请检查共用范围');continue}
    rows.splice(rows.indexOf(hits[0]),1);
    m.replaced=[...(m.replaced||[]),a.replace];
   }
  }
  a.ref='G'+String(i+1).padStart(2,'0');a.scope=members.map(m=>m.ref).join('、');
  rows.push({id:a.ref,section:(members.length>1?'共用':'补充')+' / '+a.scope,name:a.name,spec:a.spec,unit:a.unit,material:a.material,brand:a.brand,qty:a.qty});
 }
 if(!plan.links.length&&plan.modules.length>1)warnings.push('尚未明确模块间物流，图中只分组，不推断接管。');
 if(new Set(rows.map(r=>r.id)).size!==rows.length)fail('物料标识重复，请检查来源');
 for(const r of rows){
  const edit=Object.hasOwn(edits,r.id)?edits[r.id]:null;if(!edit)continue;
  for(const k of ['spec','material','brand'])if(Object.hasOwn(edit,k)){
   if(typeof edit[k]!=='string'||edit[k].length>240||/[\x00-\x1f]/.test(edit[k]))fail('物料文字无效');
   if(r[k]!==edit[k].trim()){r[k]=edit[k].trim();r.manual=true}
  }
  if(Object.hasOwn(edit,'qty')){
   if(edit.qty!==null&&(!Number.isFinite(edit.qty)||edit.qty<0||edit.qty>1e9))fail('数量须为非负数或留空');
   if(edit.qty!==r.qty){r.qty=edit.qty;r.manual=true;r.manualQty=true}
  }
 }
 for(const m of plan.modules){
  if(m.replaced?.some(n=>!['控制系统','框架'].includes(n))||rows.some(r=>r.module===m.id&&(r.manualQty||r.manual&&['膜壳','膜元件'].includes(r.name))&&!['控制系统','框架'].includes(r.name))){
   m.detail=false;warnings.push(m.ref+' 单机配置已人工调整，需复核内部连接，仅出总图。');
  }
 }
 for(const m of plan.modules.filter(m=>m.coil)){
  const node=d.processRoutes.nodes.find(n=>n.id===m.id);
  if(m.replaced?.some(n=>!['控制系统','框架'].includes(n))||rows.some(r=>r.module===m.id&&r.manualQty&&!['控制系统','框架'].includes(r.name)))continue;
  const design=routeDesign(d,node,node.review?.values||{},rows.filter(r=>r.module===m.id));
  if(design){m.routeDesign=design;warnings.push(...design.warnings.map(w=>m.ref+' '+w))}
 }
 for(const m of plan.modules){
  const node=d.processRoutes.nodes.find(n=>n.id===m.id);
  const pressure=pressurePlan(d,node,m.conditions,rows.filter(x=>x.module===m.id));
  if(pressure){m.pressure=pressure;warnings.push(...pressure.warnings.map(t=>m.ref+' '+t))}
 }
 const key=hash([engineeringKey(d),[...sources].map(([id,s])=>[id,hash(s)])]);
 return {...plan,rows,warnings,key,version:hash([key,rows,...plan.modules.filter(m=>m.pressure).map(m=>m.pressure),...plan.modules.filter(m=>m.routeDesign).map(m=>m.routeDesign)])};
}
export const linkLabel=(plan,e)=>[plan.modules.find(m=>m.id===e.from).ref,'→',plan.modules.find(m=>m.id===e.to).ref,e.stream,e.flow===null?'支路流量待确认':e.flow+' m³/h',e.availableMean==null?'':'上游批均 '+e.availableMean+' m³/h'].join(' ');
export const moduleLabel=m=>m.label+' × '+m.count+' 台'+(m.model?' · '+m.model:'')+' · '+(m.running===null?'运行台数待确认':'运行 '+m.running+' / 备用 '+(m.count-m.running));
