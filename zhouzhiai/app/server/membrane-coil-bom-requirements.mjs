import {provisionalPermeateGrade} from './membrane-branch-ratings.mjs';
import {accessoryCostSpec} from './membrane-accessory-cost-spec.mjs';
import {coilCaseDesign} from '../shared/membrane-case-design.mjs';
import {filterHousingReference} from '../shared/membrane-selection-engine.mjs';
import {contactMaterial} from './membrane-contact-material.mjs';

// A design requirement does not establish the number of independent inlets,
// their pressure zones, valve sizes, supply scope or installed tags.
export function addHighPressureProtection(entries,review){
 const key='extra-high-pressure-inlet-check';
 if(entries.some(e=>e.key===key))return;
 const basis='卷式膜研发准则 V2.0 正文第37页第13条：超过40 bar，高压泵前需设单向阀保护低压区。';
 const status=review.sel_highPressureCheck==='否'?'项目选择未设置，与准则冲突。':review.sel_highPressureCheck==='是'?'项目已声明设置。':'';
 entries.push({key,row:null,name:'高压泵前止回阀',section:'增压模块',moduleCode:'5',partType:'VR',
  unit:'台',quantity:null,configuration:'needs-design',declaredDesign:true,quantityMode:'declared-design',
  quantityBasis:basis,requirementBasis:basis,partIds:[],tags:[],material:'',brand:'',
  model:status+'按泵前独立管路核对数量、实际通径、反向承压及供货范围。',costSpec:'按设计',
  specSources:[{source:basis,selectionRule:true}],unitPrice:null,amount:null});
}

// Record process requirements even when this layout cannot yet be drawn.
// These rows carry no tag or evidence of installation.
export function addCoilRequirements(entries,values,review,detail){
 const requiredModules=new Set();
 const requirement=(key,name,code,section,spec,basis,role,links=[])=>{
  const e=entries.find(row=>row.key===key);
  if(!e||e.configuration==='excluded')return;
  e.name=name;e.moduleCode=code;e.section=section;e.declaredDesign=true;
  e.quantityMode='declared-design';e.quantityBasis=basis;
  e.requirementBasis=basis;
  const pipes=detail.pipes.filter(p=>links.includes(p.link)&&p.owner==='我方'&&p.source);
  const materials=contactMaterial({id:role},e,null,pipes,values,true);
  e.material=materials.material;e.materialScope=materials.scope;e.specSources=materials.sources;e.materialIssues=materials.issues;
  const interfaces=[...new Set(pipes.map(p=>[p.size,provisionalPermeateGrade(p)?'承压待确认':p.pressure].filter(Boolean).join(' / ')).filter(Boolean))];
  const connection=interfaces.length===1?'关联管路参考 '+interfaces[0]:interfaces.length>1?'进出口接口分别核对':'';
  e.model=[e.model,spec,connection].filter(Boolean).join('；');
  const size=[...new Set(pipes.map(p=>p.size).filter(Boolean))],pn=[...new Set(pipes.filter(p=>!provisionalPermeateGrade(p)).map(p=>p.pressure).filter(Boolean))];
  const display=accessoryCostSpec({name,declared:e.inputDeclaration?.model,size:size.length===1?size[0]:'',pressure:pn.length===1?pn[0]:'',pendingValvePressure:role==='perCheck',reference:true,conflict:size.length>1||pn.length>1});
  if(display)e.costSpec=display;
  requiredModules.add(code);
  return e;
 };
 // A pump rating can include backwash or another service. Size the filter
 // only for a production duty explicitly tied to its inlet segment.
 const inlets=detail.pipes.filter(p=>p.link==='feed-pump'&&p.source&&p.owner==='我方');
 const inlet=inlets.length===1?inlets[0]:null;
 const flow=inlet?.productionClass==='J'?Number(inlet.productionFlow):null;
 const bags=flow>0?Math.ceil(flow/20):null;
 const cip=Number(review.cipFlow);
 const recordedFlow=inlet?.cipClass==='P'&&Number(inlet.cipFlow)>0?Number(inlet.cipFlow):null;
 const filterFlow=(!cip||cip===recordedFlow)?recordedFlow:null;
 const total=bags&&filterFlow?Math.max(bags,Math.ceil(filterFlow/30)):null;
 const housing=filterHousingReference(review.bom11Model,total);
 const spec=['袋式；单袋生产流量20 m³/h',bags?'生产至少'+bags+'袋':'过滤入口生产流量待确认',total?'两工况至少'+total+'袋':'清洗路径与处理量待确认'].join('；');
 const filter=requirement('cost-11','进料保安过滤器','4','保安过滤模块',spec,'卷式膜研发准则正文第9页；滤袋需求与过滤器台数分别核算','filterPI',['feed-pump','booster-in']);
 if(filter&&!filter.inputDeclaration&&filter.quantity===null&&total>0&&total<=6&&housing.comparable)filter.quantity=total;
 const stop=values.C9==='停机 CIP',online=values.C9==='不停机 CIP';
 if(stop||online){
  const valve=requirement('cost-47',online?'各组透析出口止回阀':'透析总管止回阀','8','透析模块',online?'无弹簧；数量按各组透析出口核对':'按独立透析总管数核对','研发准则正文第32、37页；停机和在线清洗分开核对','perCheck',['perHeader__perCheck','perCheck__perSelector']);
  if(valve&&(online?review.sel_groupCheck:review.sel_permeateCheck)==='否')valve.model+='；项目配置与止回保护要求冲突，待确认';
  const low=review.permeateConductivitySource?.trim()&&String(review.permeateConductivity??'').trim()!==''&&Number(review.permeateConductivity)>=0&&Number(review.permeateConductivity)<5;
  const bases=review.designBasis?[review.designBasis]:['回收率','浓缩倍率'];
  const flowNotes=[];
  for(const designBasis of bases){
   const mean=coilCaseDesign(values,{...review,designBasis}).netFlows.permeate;
   if(mean!==null&&Number.isFinite(mean))flowNotes.push(designBasis+'口径生产平均'+Number(mean.toFixed(3))+' m³/h');
  }
  flowNotes.push('与生产测点能否共用、清洗流量及仪表量程待确认');
  if(low)flowNotes.push('透析液电导率低于5 μS/cm，排除电磁型');
  requirement('cost-48','清洗透析流量监测','8','透析模块',flowNotes.join('；'),'卷式膜研发准则正文第7–8、37页；监测需求不能直接换算新增仪表台数','perFIT');
  if(values.C25==='需要'&&!/小型实验|实验室小型/.test(values.processRequirement||''))requirement('extra-cipY','CIP泵前Y型过滤器','1','清洗模块','精度1 mm；卡口式滤篮；泵前路径及供货方待核对','卷式膜研发准则正文第9页；小型实验装置另核适用性','cipY',['cipBottom__cipY','cip-in']);
 }
 return requiredModules;
}
