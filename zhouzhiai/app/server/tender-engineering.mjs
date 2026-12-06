// Only decide a comparison whose subject, field, value and operator can all be bound.
const compact=s=>String(s??'').normalize('NFKC').replace(/\s/g,'').toUpperCase();
const grade='(?:SUS|SS)?(?:316L|304L|316|304)|UPVC|CPVC|PVC|PVDF|FRP|PTFE|2205';
const amount='[0-9]+(?:\\.[0-9]+)?';
const rules=[
 ['material','材质',new RegExp('^(?:材质|材料)?('+grade+')$','i')],
 ['diameter','管径',/^\s*(?:公称直径|公称通径|管径|口径|通径)?DN(\d+)$/i],
 ['rating','耐压',/^(?:公称压力|压力等级|耐压|承压)?PN(\d+(?:\.\d+)?)$/i],
 ['quantity','数量',new RegExp('^(?:数量)?('+amount+')(台|套|支|只|个|根|件|片|组)$')],
];
function subject(t){return t.replace(/^(?:本项目|本装置|所有|全部|各|每个|每台|的)+/g,'').replace(/的$/,'');}
function decision(status,explanation,refs=[]){return {status,explanation,refs};}
const pending=(s,refs)=>decision('待澄清',s,refs);
function comparator(raw){
 if(/不少于|至少|不低于|不小于|≥|>=/.test(raw))return 'min';
 if(/不超过|至多|不高于|不大于|≤|<=/.test(raw))return 'max';
 return 'eq';
}
function compare(a,b,op){return op==='min'?a>=b:op==='max'?a<=b:a===b;}
function material(t){return compact(t).replace(/^(?:SUS|SS)(?=\d)/,'');}
function removeOperator(s){return s.replace(/(?:应当|必须|应|须|要求|需|选用|采用|使用|为|是|等于|数量为|不少于|至少|不低于|不小于|不超过|至多|不高于|不大于|≥|≤|>=|<=|[:：=]|的)/g,'');}
function equipmentValue(r,kind){
 if(kind==='material')return new RegExp('^(?:'+grade+')$','i').test(compact(r.material))?material(r.material):null;
 if(kind==='quantity')return r.quantity!=null&&String(r.quantity).trim()!==''&&Number.isFinite(Number(r.quantity))?Number(r.quantity):null;
 const spec=compact(r.spec);
 if(/待确认|参考|或|阀前|阀后/.test(spec))return null;
 const hits=[...spec.matchAll(kind==='rating'?/PN(\d+(?:\.\d+)?)(?![\d.])/g:/DN(\d+)(?![\d.])/g)];
 return hits.length===1?Number(hits[0][1]):null;
}
function summarize(values,expected,op,refs,unit){
 if(values.some(v=>v!==null&&!compare(v,expected,op)))return decision('存在偏差','清单或工艺参数与招标要求不一致。',refs);
 if(values.some(v=>v===null)||!values.length)return pending('工程字段缺值或口径待核。',refs);
 return decision('有依据响应','已核对项目值'+(unit?'（'+unit+'）':'')+'。',refs);
}
function singleClause(c,rows,context){
 const quote=compact(c.quote).replace(/^(?:第\d+条[:：]?|\d+[.、)])/,'').replace(/[。.;；]$/,'');
 const op=comparator(quote);
 // A mixed/conditional clause cannot be confirmed by proving just one of its conditions.
 if(/[或与及和、，,；;]|不含|除外|不得采用|不得使用|可选|优先|每台|每套|每个/.test(quote))return pending('条款含多个条件或有适用范围，需逐项复核。');
 const live=rows.filter(r=>r.action!=='删除');
 const sections=[...new Set(live.map(r=>compact(r.bomSource?.section)).filter(Boolean))];
 const section=sections.find(s=>quote.startsWith(s));
 const target=section?quote.slice(section.length).replace(/^的/,''):quote;
 for(let i=1;i<target.length;i++){
  const rest=removeOperator(target.slice(i));
  for(const [kind,label,pattern] of rules){
   const m=rest.match(pattern);if(!m)continue;
   const name=subject(target.slice(0,i));
   const group=live.filter(r=>{
    if(kind!=='quantity'&&r.quantity===0)return false;
    if(section&&compact(r.bomSource?.section)!==section)return false;
    const actual=compact(r.name).split(/[（(]/)[0];
    return actual===name||(name==='阀门'&&/阀(?:门)?$/.test(actual))||(name==='泵'&&actual.endsWith('泵'));
   });
   if(!group.length)continue;
   const refs=group.map(r=>{
    const value=kind==='material'?r.material:kind==='quantity'?(r.quantity==null?'':r.quantity+(r.unit||'')):r.spec;
    return '步骤二 '+[r.bomSource?.section,r.name].filter(Boolean).join(' / ')+'（'+(r.bomSource?.sourceRef||r.id)+'）'+label+'：'+(value||'待确认');
   });
   if(kind==='material'&&op!=='eq')return pending('材质替代关系需工程复核。',refs);
   const expected=kind==='material'?material(m[1]):Number(m[1]);
   let values=group.map(r=>equipmentValue(r,kind));
   if(kind==='quantity'){
    if(group.some(r=>r.unit!==m[2])||values.includes(null))return pending('数量单位或设计数量待核。',refs);
    values=[values.reduce((a,b)=>a+b,0)];
   }
   return summarize(values,expected,op,refs,m[2]);
  }
 }
 for(const f of context?.inputs||[]){
  const label=compact(f.label);if(!label||!quote.startsWith(label))continue;
  const tail=removeOperator(quote.slice(label.length));
  const ref=['步骤一 '+context.moduleType+' / '+f.label+'（'+f.key+'）：'+f.value+(f.unit||'')];
  const val=compact(f.value),unit=compact(f.unit);
  if(!val||/待确认|按设计|其他|参考/.test(val))return pending('项目字段尚未确定。',ref);
  if(op==='eq'&&tail===val+unit)return decision('有依据响应','已核对项目字段。',ref);
  if(op==='eq'&&!unit&&/材质/.test(label)&&[val,tail].every(s=>new RegExp('^(?:'+grade+')$','i').test(s)))return summarize([material(val)],material(tail),op,ref,'');
  if(unit&&tail.endsWith(unit)&&/^\d+(?:\.\d+)?$/.test(val)){
   const n=tail.slice(0,-unit.length);
   if(/^\d+(?:\.\d+)?$/.test(n))return summarize([Number(val)],Number(n),op,ref,unit);
  }
  return pending('单位、区间或适用条件须复核。',ref);
 }
 return pending('尚未匹配到能直接证明该条款的工程字段或已采用清单行。');
}

// Normalize only explicitly stated units and scopes. A compound clause
// passes only if every independent part can be proved from this revision.
const scalarFields=[
 ['C10',/^(?:每批进料(?:量)?|单套进料总量)([\d.]+)M3(?:\/批)?$/,'m³/批'],
 ['C11',/^(?:净运行(?:时间)?|设计工作时间)([\d.]+)(?:H|HR|小时)(?:\/批)?$/,'h/批'],
 ['C12',/^(?:按)?(?:体积)?回收率([\d.]+)%(?:设计)?$/,'%'],
 ['F7',/^设计(?:膜)?通量([\d.]+)LMH$/,'LMH'],
 ['F12',/^(?:来料|进料)(?:温度)?(-?[\d.]+)°C$/,'℃'],
 ['F14',/^(?:最高设计压力|设计最高压力)([\d.]+)BAR$/,'bar'],
 ['C28',/^清洗温度(-?[\d.]+)°C$/,'℃'],
 ['loopGroups',/^采用(一|\d+)组内循环$/,'组'],
];
const range=/^(-?\d+(?:\.\d+)?)(?:至|~|–|—|-)(-?\d+(?:\.\d+)?)$/;
function projectCondition(raw,context){
 const s=raw.replace(/^(每批进料量?|净运行时间|体积回收率|回收率|设计膜?通量|进料温度|来料温度|清洗温度|最高设计压力|设计最高压力)(?:为|是|:)/,'$1');
 function verify(key,unit,match){
  const f=context?.inputs?.find(x=>x.key===key);
  if(!f||!compact(f.value))return pending('尚缺对应的步骤一参数。');
  const refs=['步骤一 '+context.moduleType+' / '+f.label+' '+f.value+(f.unit||unit)];
  const ok=match(compact(f.value));
  return ok==null?pending('项目值或适用条件待核。',refs):decision(ok?'有依据响应':'存在偏差',ok?'初设参数与条款一致。':'当前项目参数与条款不一致。',refs);
 }
 for(const [key,re,unit] of scalarFields){
  const m=s.match(re);if(!m)continue;
  const n=Number(m[1]==='一'?1:m[1]);if(!Number.isFinite(n))return pending('数值待核。');
  if(key==='C12'&&context?.designBasis==='浓缩倍率')return pending('回收率未选作本次设计依据。');
  return verify(key,unit,v=>Number.isFinite(Number(v))?Number(v)===n:null);
 }
 if(/^(?:期间|生产期间)?不加水$/.test(s))return verify('C15','m³',v=>Number.isFinite(Number(v))?Number(v)===0:null);
 if(/^(?:采用)?工控机全自动(?:控制)?$/.test(s))return verify('C20','',v=>v==='工控机全自动'?true:/半自动|手动/.test(v)?false:null);
 if(/^(?:采用)?停机CIP$/.test(s))return verify('C9','',v=>v==='停机CIP'?true:v==='不停机CIP'?false:null);
 if(/^(?:设计)?控温范围/.test(s)&&s.endsWith('°C')){
  const want=s.replace(/^(?:设计)?控温范围(?:为|:)?/,'').slice(0,-2).match(range);
  if(want)return verify('F13','℃',v=>{
   const got=v.replace(/°C$/,'').match(range);
   return got&&+got[1]<=+got[2]&&+want[1]<=+want[2]?+got[1]===+want[1]&&+got[2]===+want[2]:null;
  });
 }
 return null;
}
export function checkTenderClause(c,rows,context){
 const quote=compact(c.quote).replace(/^(?:第\d+条:?|\d+[.、)])/,'').replace(/[。.;]$/,'');
 const parts=quote.split(/[,;、。]/).filter(Boolean);
 const conditional=/或者|或|若|除外|不含|可选|优先|每台|每套|不得|不要求|条件下|除非|仅当|否则|假设|试验|保证|待核|待确认/.test(quote);
 const checks=parts.map(q=>projectCondition(q,context)||singleClause({quote:q},rows,context));
 const refs=[...new Set(checks.flatMap(x=>x.refs))];
 if(/交接|接口|法兰/.test(quote)){
  for(const i of context?.interfaces||[]){
   refs.push('项目接口 '+[i.id,i.location,i.equipment,i.direction,i.connection,i.size,i.pressure,i.material].filter(Boolean).join(' ')+'。需核实是否为条款所指接口。');
  }
 }
 // Equipment mentions in scope/compound text provide evidence only. Their
 // presence cannot prove scope, approvals, guarantees or a whole assembly.
 for(const row of rows){
  if(row.action==='删除'||!(Number(row.quantity)>0))continue;
  const name=compact(row.name).split('(')[0];
  const aliases=({'保安过滤器':['保安过滤'],'循环泵':['内循环'],'膜元件':['膜组'],'膜壳':['膜组'],'框架':['机架'],'控制系统':['控制柜'],'清洗水罐':['清洗罐']})[name]||[];
  if(name.length<2||![name,...aliases].some(x=>quote.includes(x)))continue;
  if(checks.length===1&&refs.length)break;
  refs.push('步骤二 '+[row.bomSource?.section,row.name].filter(Boolean).join('/')+' '+row.quantity+(row.unit||'')+' '+[row.spec,row.material].filter(Boolean).join(' '));
 }
 if(conditional)return pending('含适用条件、试验或承诺要求，需按当前项目复核。',refs);
 if(checks.length===1)return {...checks[0],refs};
 if(checks.some(x=>x.status==='存在偏差'))return decision('存在偏差','至少一项与当前设计不符，其他条件分别复核。',refs);
 if(checks.length&&checks.every(x=>x.status==='有依据响应'))return decision('有依据响应','各项已逐一核对当前设计。',refs);
 return pending('已匹配部分见依据，其余条件需复核。',refs);
}
