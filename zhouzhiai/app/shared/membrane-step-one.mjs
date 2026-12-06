import {networkShape,layout} from './membrane-network.mjs';
import {projectFluxBasis} from './membrane-case-design.mjs';
import {resolveCaseReview,caseLinkKeys} from './membrane-case-workflow.mjs';
import {guidelineTypes,guidelineFields,guidelineInputIssues,evaluateGuidelineSelection} from './membrane-guideline-selection.mjs';
import {selectionFieldKeys,selectionInputIssues} from './membrane-selection-engine.mjs';
import {pumpConnectionOptions} from './membrane-pump-connection.mjs';
import {cipSourceKeys,cipSourceInputIssues} from './membrane-flow-engineering.mjs';
import {normalizePiping} from './membrane-piping.mjs';
import {otherEquipmentSpec} from './membrane-bom.mjs';
import {catalog} from './membrane-step-one-catalog.mjs';
import {calculatePublicModule} from './membrane-step-one-public-math.mjs';
import {equipmentLedger} from './membrane-equipment.mjs';
export const moduleTypes=['多介质预处理','中空超滤','陶瓷超滤','管式膜','DTRO','卷式纳滤','卷式反渗透','螯合树脂','电渗析','双极膜','冷冻结晶','MBR','EDI','高密池','板框'];
const pages=['project','process','system','delivery'],labGroups=['introduction','feed','experiment','evaluation'];
const fields=catalog.schema.fields,options=catalog.schema.options;
const extra=[{cell:'deviceCount',label:'台数',type:'number',min:.1},{cell:'designCapacity',label:'设计处理量',type:'number',min:0},{cell:'processRequirement',label:'工艺要求与说明'}];
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v);
const safe=k=>/^[a-zA-Z0-9_\-\u3400-\u9fff]+$/.test(k)&&!['__proto__','prototype','constructor'].includes(k);
function error(message){throw Object.assign(new Error(message),{status:400});}
function strings(v,allowed){if(v===undefined)return {};if(!plain(v))error('填写数据格式无效');const out={};for(const [k,x]of Object.entries(v)){if(!safe(k))error('填写字段无效');if(allowed&&!allowed.has(k))continue;if(typeof x!=='string'||x.length>12000)error('填写内容过长或格式无效');out[k]=x;}return out;}
function review(v,depth=0){if(v===undefined)return {};if(depth>8)error('核对数据层级过多');if(typeof v==='string'){if(v.length>12000)error('核对内容过长');return v;}if(typeof v==='boolean'||v===null||typeof v==='number'&&Number.isFinite(v))return v;if(Array.isArray(v)){if(v.length>100)error('核对数据过多');return v.map(x=>review(x,depth+1));}if(!plain(v))error('核对数据格式无效');const out={};for(const[k,x]of Object.entries(v)){if(!safe(k))error('核对字段无效');out[k]=k==='pipeDetails'&&typeof x==='string'?JSON.stringify(normalizePiping(x)):review(x,depth+1);}return out;}
export const moduleMaterialFields=fields.filter(f=>f.group==='material');
export const materialKeys=new Set(moduleMaterialFields.map(f=>f.cell));
export const moduleOperationFields=fields.filter(f=>f.group==='operation');
export const moduleCleaningFields=fields.filter(f=>f.group==='clean');
export const moduleScopedFields=[...moduleOperationFields,...moduleCleaningFields,...moduleMaterialFields];
export const moduleScopedKeys=new Set(moduleScopedFields.map(f=>f.cell));
// Read old project defaults without mutating saved data. Explicit module blanks override them.
function scopedValues(specs,node={},values={},notes={}){
 const own=node.values||{},ownNotes=node.notes||{};
 return {values:Object.fromEntries(specs.map(f=>[f.cell,Object.hasOwn(own,f.cell)?own[f.cell]:values[f.cell]||''])),notes:Object.fromEntries(specs.map(f=>[f.cell,Object.hasOwn(ownNotes,f.cell)?ownNotes[f.cell]:Object.hasOwn(own,f.cell)?'':notes[f.cell]||'']))};
}
export const moduleMaterials=(node,values,notes)=>scopedValues(moduleMaterialFields,node,values,notes);
export const moduleConditions=(node,values,notes)=>scopedValues(moduleScopedFields,node,values,notes);
export function moduleFields(type){const profile=catalog.publicCatalog.profiles[type];return [...(profile?[{...extra[0],integer:true,min:1},...profile.fields]:[...extra.slice(0,1),...fields.filter(f=>f.group==='process'&&!f.auto),...extra.slice(1)]),...moduleScopedFields].map(f=>f.cell==='F11'&&['陶瓷超滤','管式膜','中空超滤'].includes(type)?{...f,preservePrecision:true}:f);}
import {syncProductArea,productCheck} from './membrane-research.mjs';
export function normalizeStepOne(input){
 if(!plain(input)||JSON.stringify(input).length>750000)error('步骤一数据格式无效或内容过大');
 const allowed=new Set([...fields.filter(f=>!f.auto).map(f=>f.cell),...options.map(([k])=>k)]);
 const values=strings(input.values,allowed),notes=strings(input.notes),nodes=input.processRoutes?.nodes??[];
 if(!Array.isArray(nodes)||nodes.length>100)error('工艺流程最多支持100个节点');
 const ids=new Set();
 const cleanParameters=(v,type)=>strings(v,new Set(moduleFields(type).map(f=>f.cell)));
 const cleanNode=n=>{if(!plain(n)||!/^route-[a-f0-9-]{36}$/.test(n.id)||ids.has(n.id))error('流程节点标识无效或重复');ids.add(n.id);if(n.type!==''&&!moduleTypes.includes(n.type))error('工艺模块无效');
  const drafts={};if(plain(n.drafts))for(const[type,v]of Object.entries(n.drafts)){if(!moduleTypes.includes(type))continue;drafts[type]={values:cleanParameters(v.values,type),notes:strings(v.notes),review:review(v.review)};}
  const clean={id:n.id,type:n.type,values:cleanParameters(n.values,n.type),notes:strings(n.notes),review:review(n.review),drafts};syncProductArea(clean);if(['卷式纳滤','卷式反渗透'].includes(clean.type))clean.review=resolveCaseReview({...values,...clean.values,...moduleConditions(clean,values,notes).values},clean.review,projectFluxBasis({values,points,processRoutes:{nodes}},clean));return clean;};
 const points=input.points??Array.from({length:5},()=>['','','']);if(!Array.isArray(points)||points.length>50||points.some(p=>!Array.isArray(p)||p.length!==3||p.some(x=>typeof x!=='string'||x.length>50)))error('实验点位格式无效');
 return {values,notes,points:structuredClone(points),tab:pages.includes(input.tab)?input.tab:'project',labOpen:input.labOpen===true,designReview:review(input.designReview),processRoutes:{version:2,...networkShape(input.processRoutes?.network),nodes:nodes.map(cleanNode)}};
}
// Only the selected balance is required. Supplied values on the other
// chain are still checked independently and never derived from this one.
export function unusedBalanceInput(node,key){
 if(!['卷式纳滤','卷式反渗透'].includes(node.type))return false;
 const basis=node.review?.values?.designBasis;
 return (basis==='回收率'&&key==='concentrationFactor')||(basis==='浓缩倍率'&&key==='C12');
}
export function pressureResults(values){
 const n=k=>typeof values[k]==='string'&&values[k].trim()!==''&&Number.isFinite(Number(values[k]))?Number(values[k]):null;
 const nn=x=>x!==null&&Number.isFinite(x)&&x>=0,pos=x=>nn(x)&&x>0,div=(a,b)=>nn(a)&&pos(b)?a/b:null;
 const feed=n('C10'),percent=n('C12'),water=n('C15'),factor=n('concentrationFactor'),hours=n('C11'),flux=n('F7'),element=n('F11');
 const C16=nn(feed)&&nn(percent)&&percent<=100?feed*percent/100:null,C13=C16===null?null:feed-C16,F15=C16!==null&&pos(flux)&&pos(hours)?C16*1000/flux/hours:null;
 const factorConcentrate=nn(feed)&&factor!==null&&factor>=1?feed/factor:null,factorFiltrate=factorConcentrate!==null&&nn(water)?feed-factorConcentrate+water:null,factorArea=factorFiltrate!==null&&pos(flux)&&pos(hours)?factorFiltrate*1000/flux/hours:null;
 return {C16,C13,F15,F16:div(F15,element),C14:div(water,C13),factorConcentrate,factorFiltrate,factorArea,factorCount:div(factorArea,element),factorWaterRatio:div(water,factorConcentrate)};
}
// Choosing a downstream basis never derives or overwrites the other input chain.
export function coilReviewResults(computed,values={}){
 const basis=values.designBasis,area=basis==='浓缩倍率'?computed.factorArea:basis==='回收率'?computed.F15:null;
 const membranes=basis==='浓缩倍率'?computed.factorCount:basis==='回收率'?computed.F16:null;
 const cores=typeof values.cores==='string'&&values.cores.trim()!==''?Number(values.cores):null;
 const raw=Number.isFinite(membranes)&&membranes!==null&&membranes>=0&&Number.isSafeInteger(cores)&&cores>0?membranes/cores:null;
 return {basis:['浓缩倍率','回收率'].includes(basis)?basis:null,area,membranes,rawShells:raw,recommendedShells:raw===null?null:Math.ceil(raw)};
}
// Only confirmed engineering inputs enter downstream generation; UI position/caches are not a new design revision.
function reviewInputs(r){const links=caseLinkKeys(r?.caseLinks);return {...(r?.standardName?{standardName:r.standardName}:{}),values:r?.values||{},equipmentInputs:r?.equipment?.inputs||{},...(r?.casePipeAuto===true?{casePipeAuto:true}:{}),...(links.length?{caseLinks:links}:{})};}
const nodeFilled=v=>({...filled(v),...Object.fromEntries(Object.entries(v||{}).filter(([k,x])=>moduleScopedKeys.has(k)&&x===''))});
const filled=v=>Object.fromEntries(Object.entries(v||{}).filter(([,x])=>typeof x==='string'&&x.trim()!==''));
export function engineeringInputs(d){const count=Number(d.values.F5)||0;return {...networkShape(d.processRoutes.network),values:filled(d.values),notes:filled(d.notes),labOpen:d.labOpen,points:d.points.filter(p=>p.some(x=>x.trim())),designReview:reviewInputs(d.designReview),nodes:d.processRoutes.nodes.slice(0,count).map(n=>({id:n.id,type:n.type,values:nodeFilled(n.values),notes:nodeFilled(n.notes),review:reviewInputs(n.review)}))};}

function stable(v){if(Array.isArray(v))return v.map(stable);if(plain(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));return v;}
export const engineeringKey=d=>JSON.stringify(stable(engineeringInputs(d)));
export function stepOneIssues(d){
 const out=[],add=(key,label,page='process')=>out.push({key,message:label,page});
 if(d.processRoutes.network)try{layout(d)}catch(e){add('F5',e.message,'project')}
 function check(f,value,notes,key,page,required){const s=value??'';
  if(required&&!s.trim()){add(key,'请'+(f.options?'勾选':'填写')+f.label,page);return;}
  if(!s.trim())return;
  if(f.options&&!f.options.includes(s))add(key,f.label+'选项无效',page);
  if(s==='其他'&&!notes[f.cell]?.trim())add(key+'-note','请填写'+f.label+'“其他”的具体内容',page);
  if(f.type==='number'){const n=Number(s);if(!Number.isFinite(n))add(key,f.label+'必须是有效数值',page);else if(f.integer&&!Number.isInteger(n))add(key,f.label+'必须填写整数',page);else if(f.min!==undefined&&n<f.min||f.max!==undefined&&n>f.max)add(key,f.label+'超出允许范围',page);else if(!f.preservePrecision&&!Number.isInteger(n*10)&&Math.abs(n*10-Math.round(n*10))>1e-7)add(key,f.label+'最多保留一位小数',page);}
 }
 for(const f of fields){if(f.auto||['process','factor-results','recovery-results','material','operation','clean'].includes(f.group)||labGroups.includes(f.group)&&!d.labOpen)continue;
  const page=['basic','extra'].includes(f.group)?'project':['operation',...labGroups].includes(f.group)?'process':['scope','document'].includes(f.group)?'delivery':'system';
  if(f.checklist){if(!d.values[f.cell])continue;try{const c=JSON.parse(d.values[f.cell]);if(!Array.isArray(c.selected)||c.selected.some(s=>![...f.checklist.map(x=>x[0]),'其他'].includes(s)))throw Error();if(c.selected.includes('其他')&&!d.notes[f.cell+'Other']?.trim())add(f.cell+'Other','请填写其他选项的具体内容',page);}catch{add(f.cell,'勾选内容无效',page);}continue;}
  check(f,d.values[f.cell],d.notes,f.cell,page,!f.optional||labGroups.includes(f.group));
 }
 for(const[k,label]of options)check({cell:k,label,options:['不需要','需要','其他']},d.values[k],d.notes,k,'project',false);
 const count=Number(d.values.F5);if(Number.isInteger(count)&&count>0&&count<=100){if(d.processRoutes.nodes.length<count)add('F5','工艺流程节点不足','project');
  for(const n of d.processRoutes.nodes.slice(0,count)){
   if(!n.type&&d.processRoutes.network?.groups.some(g=>g.id===n.id&&g.custom))continue;
   if(!n.type){add(n.id,'请选择工艺模块','project');continue;}
   const profile=catalog.publicCatalog.profiles[n.type];
   const materials=moduleConditions(n,d.values,d.notes);
   for(const f of moduleFields(n.type))check({...f,preservePrecision:moduleScopedKeys.has(f.cell)?false:!!profile||f.preservePrecision},moduleScopedKeys.has(f.cell)?materials.values[f.cell]:n.values[f.cell],moduleScopedKeys.has(f.cell)?materials.notes:n.notes,n.id+'-'+f.cell,'process',moduleScopedKeys.has(f.cell)?!f.optional:!f.researchOptional&&!unusedBalanceInput(n,f.cell));
   for(const issue of guidelineInputIssues(n.type,n.review?.values||{}))add(n.id+'-'+issue.key,issue.message);
   if(['卷式纳滤','卷式反渗透'].includes(n.type))for(const conflict of evaluateGuidelineSelection(n.type,{...n.values,...materials.values},n.review?.values||{},materials.notes).hardConflicts.filter(c=>c.id==='model-declaration-conflict'))add(n.id+'-sel_product',conflict.reason);
   if(['卷式纳滤','卷式反渗透'].includes(n.type))for(const issue of selectionInputIssues(n.review?.values||{}))add(n.id+'-m-review-'+issue.key,issue.message);
   if(['卷式纳滤','卷式反渗透'].includes(n.type))for(const issue of cipSourceInputIssues(n.review?.values||{}))add(n.id+'-m-review-'+issue.key,issue.message);
   if(['卷式纳滤','卷式反渗透'].includes(n.type))for(const[key,raw]of Object.entries(n.review?.values||{})){
    if(typeof raw!=='string'||!raw.trim())continue;
    if(cipSourceKeys.includes(key))continue;
    if(/^pump[0-6]CasingPressure$/.test(key)){const x=Number(raw);if(!Number.isFinite(x)||x<=0||Math.abs(x*10-Math.round(x*10))>1e-7)add(n.id+'-m-review-'+key,'泵壳所需耐压应为大于0的数，最多一位小数');continue;}
    const connection=key.match(/^pump([0-6])Connection$/);if(connection){if(!pumpConnectionOptions.includes(raw))add(n.id+'-m-review-'+key,'请选择有效的泵连接形式');if(raw==='其他'&&!n.review.values[key+'Note']?.trim())add(n.id+'-m-review-'+key+'Note','请填写其他泵连接形式的说明');continue;}
    const bom=otherEquipmentSpec(key);if(bom){if(bom.suffix==='State'&&!bom.options.includes(raw))add(n.id+'-m-review-'+key,'请选择有效的配置确认状态');if(bom.type==='number'){const x=Number(raw);if(!Number.isFinite(x)||x<0||bom.integer&&!Number.isSafeInteger(x))add(n.id+'-m-review-'+key,'请核对配件数量或单价');}continue;}
    if(!/^pump[0-8](?:Count|Standby|Power|Flow|Head|Hours|Load|UnitPrice)$|^pipe(?:Feed|LoopA|LoopB|Makeup|Cleaning)(?:Parallel|DN|PN)$|^(?:annualDays|electricityPrice|dailyFeedVolume|dailyProductVolume)$/.test(key))continue;
    const number=Number(raw),integer=/Count$|Standby$|Parallel$/.test(key),positive=/Power$|DN$|PN$|^annualDays$/.test(key);
    if(!Number.isFinite(number)||number<0||positive&&number<=0||integer&&!Number.isSafeInteger(number)||/Load$/.test(key)&&number>1||/Hours$/.test(key)&&number>24||key==='annualDays'&&number>366)add(n.id+'-m-review-'+key,'请核对设备或管路参数的数值范围');
   }
   if(profile){const num=k=>n.values['pub_'+k]?.trim()?Number(n.values['pub_'+k]):null,q=num('q'),product=num('product');
    const issue=(k,s)=>add(n.id+'-pub_'+k,s);
    if(num('online')>Number(n.values.deviceCount))issue('online','同时运行台数不能大于本节点台数');
    if(['ed','edi'].includes(profile.kind)&&product!==null&&q!==null&&product>q)issue('product','产水流量不能大于进水流量');
    if(profile.kind==='ed'&&num('currentDensity')!==null&&num('limitingDensity')!==null&&num('currentDensity')>num('limitingDensity'))issue('currentDensity','工作点超过允许电流密度上限');
    if(profile.kind==='freeze'&&num('iceRate')!==null&&num('massFlow')!==null&&num('iceRate')>num('massFlow'))issue('iceRate','冰产量不能大于进料质量流量');
    if(profile.kind==='press'&&num('cycle')!==null&&num('hours')!==null&&num('cycle')>num('hours'))issue('cycle','运行时间不足一个完整压滤周期');
   }
  }
 }
 if(d.labOpen)d.points.forEach((p,i)=>{if(p.some(s=>s.trim()))p.forEach((x,j)=>{if(!x.trim()||!Number.isFinite(Number(x))||Number(x)<0)add('point-'+i+'-'+j,'请补全实验点位的非负数值');});});
 return out;
}
export function describeStepOne(d){
 const raw=engineeringInputs(d),describe=(values,specs)=>specs.filter(f=>values[f.cell]?.trim()).map(f=>({field:f.cell,label:f.label,value:values[f.cell],unit:f.unit||''}));
 return {schemaVersion:1,...networkShape(d.processRoutes.network),projectInputs:describe(raw.values,fields.filter(f=>!f.auto&&!['material','operation','clean'].includes(f.group))),optionalEquipment:options.filter(([k])=>raw.values[k]).map(([k,label])=>({label,value:raw.values[k],note:raw.notes[k]||''})),notes:raw.notes,experimentIncluded:raw.labOpen,experimentPoints:raw.points,
  orderedModules:raw.nodes.map((n,i)=>({sequence:i+1,id:n.id,type:n.type||raw.network?.groups.find(g=>g.id===n.id)?.custom,...(n.type==='卷式纳滤'&&productCheck(n.values)?{productCheck:productCheck(n.values)}:{}),selectionReview:evaluateGuidelineSelection(n.type,{...n.values,...moduleConditions(n,raw.values,raw.notes).values},n.review?.values||{},{...n.notes,...moduleConditions(n,raw.values,raw.notes).notes}),inputs:describe({...n.values,...moduleConditions(n,raw.values,raw.notes).values},moduleFields(n.type)),notes:{...n.notes,...moduleConditions(n,raw.values,raw.notes).notes},calculated:catalog.publicCatalog.profiles[n.type]?calculatePublicModule(catalog.publicCatalog.profiles[n.type].kind,n.values):pressureResults(n.values),...(['卷式纳滤','卷式反渗透'].includes(n.type)?{equipmentLedger:equipmentLedger({...raw.values,...n.values},{...raw.notes,...n.notes},n.review.values,n.id)}:{}),designReview:['中空超滤','卷式纳滤','卷式反渗透'].includes(n.type)?n.review:'待完善，未开展设计核对'})),
  boundary:'浓缩倍率与回收率独立计算，不互相换算。公开资料模块仅作基础计算，待完善模块不得宣称已完成设备选型；无价格依据不形成成本结论。工艺数据需工程审核。'};
}
