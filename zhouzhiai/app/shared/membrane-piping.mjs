import basis from './membrane-pipe-basis.json' with {type:'json'};
import sizing from './membrane-known-basis.json' with {type:'json'};
export {basis as pipeBasis};
export const pipeDutyOptions=[{key:'production',label:'生产',columns:sizing.columns.filter(c=>'JKLMNO'.includes(c.column))},{key:'cip',label:'CIP',columns:sizing.columns.filter(c=>'PQR'.includes(c.column))}];
export const pipeLinks=[['feed-in','客户进料罐 → 进料切换','feedTank','feedSelect'],['feed-pump','进料泵 → 保安过滤入口','feedPump','guardIn'],['booster-in','保安过滤出口 → 增压泵','guardOut','booster'],['membrane-in','循环泵 → 膜组进料总管','loopPump','feedHeader'],['loop-return','膜组浓液总管 → 循环汇合','retHeader','loopMix'],['customer-return','浓液回客户罐','retFeed','feedTank'],['product-out','透析产品 → 客户接口','perProduct','perOutlet'],['cip-in','清洗过滤 → 清洗供液切换','cipY','cipSelect'],['drain-out','清洗排放 → 客户接口','cipDrain','drainOutlet']].map(([key,label,from,to])=>({key,label,from,to}));
// Additional routes mirror the existing, validated coil graph. No new equipment or routing is invented.
const fixedLinks=[['feedSelect','suction','进料切换 → 泵吸入口汇合'],['suction','feedPump','吸入口汇合 → 进料泵'],['cipTank','cipBottom','清洗罐 → 罐底汇合'],['cipBottom','cipY','清洗罐底 → Y型过滤器'],['cipSelect','suction','清洗供液切换 → 泵吸入口'],['booster','loopMix','增压泵 → 循环汇合'],['booster','booster2','一级增压泵 → 二级增压泵'],['booster2','loopMix','二级增压泵 → 循环汇合'],['loopMix','loopPump','循环汇合 → 循环泵'],['retHeader','retCV','浓液总管 → 调节阀'],['retCV','retSelector','调节阀 → 浓液分流'],['retSelector','retFeed','浓液分流 → 客户回流阀'],['retSelector','retCip','浓液分流 → 清洗回液阀'],['retCip','cipTank','浓液清洗回液阀 → 清洗罐'],['retSelector','retDischarge','浓液分流 → 浓液排放阀'],['retDischarge','retOutlet','浓液排放阀 → 客户排放接口'],['perHeader','perCheck','透析总管 → 止回阀'],['perCheck','perSelector','止回阀 → 透析分流'],['perSelector','perProduct','透析分流 → 产品阀'],['perSelector','perCip','透析分流 → 清洗回液阀'],['perCip','cipTank','透析清洗回液阀 → 清洗罐'],['cipBottom','cipDrain','清洗罐底 → 排放阀']];
for(const[from,to,label]of fixedLinks)pipeLinks.push({key:from+'__'+to,from,to,label});
for(let n=0;n<12;n++)for(const[from,to,label]of [['feedHeader','shell'+n,'进料总管 → 膜壳'+(n+1)],['shell'+n,'retHeader','膜壳'+(n+1)+' → 浓液总管'],['shell'+n,'perHeader','膜壳'+(n+1)+' → 透析总管']])pipeLinks.push({key:from+'__'+to,from,to,label});
for(let n=0;n<6;n++)for(const[from,to,label]of [['guardIn','bag'+n,'保安过滤入口 → 过滤器'+(n+1)],['bag'+n,'guardOut','过滤器'+(n+1)+' → 保安过滤出口'],['bag'+n,'bag'+n+'Vent','过滤器'+(n+1)+' → 排气支管']])pipeLinks.push({key:from+'__'+to,from,to,label});
// These exact endpoints are the permeate edges in the validated coil reference graph.
const permeateLinks=new Set(['perHeader__perCheck','perCheck__perSelector','perSelector__perProduct','perProduct__perOutlet','perSelector__perCip','perCip__cipTank',...Array.from({length:12},(_,i)=>'shell'+i+'__perHeader')]);
for(const link of pipeLinks)if(permeateLinks.has(link.from+'__'+link.to))link.stream='permeate';
export const interfaceEndpoints=[['feed-in','客户进料/循环罐','feedTank'],['customer-return','客户浓液回流','feedTank'],['product-out','客户透析产品接收','perOutlet'],['drain-out','客户清洗排放接收','drainOutlet'],['retDischarge__retOutlet','客户浓液/批末排放接收','retOutlet']].map(([key,label,node])=>({key,label,node}));
export function boundaryDirectionConflict(item){
 const boundary=interfaceEndpoints.find(endpoint=>endpoint.key===item.endpoint);
 const link=pipeLinks.find(pipe=>pipe.key===item.endpoint);
 if(!item.direction||!boundary||!link)return null;
 const expected=boundary.node===link.from?'入设备':'出设备';
 return item.direction===expected?null:boundary.label+'的介质方向应为'+expected+'，已填'+item.direction+'，请核对项目接口条件';
}
// The original J90 note applies to external connections, not every internal
// production or CIP line. A stricter stream limit (e.g. permeate) still wins.
for(const link of pipeLinks)if(interfaceEndpoints.some(e=>e.key===link.key))link.customerBoundary=true;
const boundaryVelocity={limit:2.5,source:'规模计算表!J90'};
const fields={pipes:['id','link','size','pressure','material','length','flanges','clamps','clampRule','source','owner'],interfaces:['id','endpoint','equipment','customerTag','pipeId','direction','connectionType','owner','source']};
const dutyFields=pipeDutyOptions.flatMap(d=>[d.key+'Flow',d.key+'Class',d.key+'ClassNote']);
export function normalizePiping(raw){
 if(raw===undefined||raw===null||raw==='')return{version:1,pipes:[],interfaces:[]};
 if(typeof raw==='string'){if(raw.length>64000)throw Error('管段与接口明细过长，请拆分工艺节点');try{raw=JSON.parse(raw);}catch{throw Error('管段与接口明细格式无效');}}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('管段与接口明细无效');
 const out={version:1,pipes:[],interfaces:[]};
 for(const type of ['pipes','interfaces']){if(!Array.isArray(raw[type])||raw[type].length>(type==='pipes'?64:10))throw Error('管段或接口条目超限');const ids=new Set();
  out[type]=raw[type].map(x=>{if(!x||typeof x!=='object')throw Error('明细条目无效');const keys=[...fields[type],...(type==='pipes'?dutyFields.filter(k=>Object.hasOwn(x,k)):[])],value=Object.fromEntries(keys.map(k=>[k,String(x[k]??'').replace(/[\r\n\t]+/g,' ').trim()]));if(!/^[A-Za-z][A-Za-z0-9_-]{0,30}$/.test(value.id)||ids.has(value.id))throw Error('管段或接口编号重复或无效');ids.add(value.id);if(Object.values(value).some(v=>v.length>300||/[\u0000-\u001f\u007f]/.test(v)))throw Error('明细字段过长');
   for(const k of type==='pipes'?['length','flanges','clamps']:[]){if(value[k]!==''&&(!/^\d+(?:\.\d)?$/.test(value[k])||!Number.isFinite(Number(value[k]))||Number(value[k])>1000000||k!=='length'&&!Number.isSafeInteger(Number(value[k]))))throw Error('长度允许一位小数，连接件数量须为非负整数');}
   if(type==='pipes')for(const d of pipeDutyOptions){const q=value[d.key+'Flow'],c=value[d.key+'Class'];if(q!==undefined&&q!==''&&(!/^\d+(?:\.\d)?$/.test(q)||!Number.isFinite(Number(q))||Number(q)>1000000))throw Error('管段工况流量须为非负数，最多一位小数');if(c&&c!=='其他'&&!d.columns.some(x=>x.column===c))throw Error(d.label+'工况流量类别无效');}
   if(value.owner&&!['我方','客户','待确认'].includes(value.owner))throw Error('供货边界无效');
   if(type==='pipes'&&value.link&&!pipeLinks.some(l=>l.key===value.link)||type==='interfaces'&&value.endpoint&&!interfaceEndpoints.some(l=>l.key===value.endpoint))throw Error('不支持的管段或接口位置');
   if(type==='pipes'&&value.clampRule&&!['manual','shells-x4'].includes(value.clampRule))throw Error('卡箍数量依据无效');return value;});}
 const links=out.pipes.map(p=>p.link).filter(Boolean);if(new Set(links).size!==links.length)throw Error('同一连接位置只能登记一次；分段起终点需另行明确，不能重复累计');
 if(out.pipes.filter(p=>p.clampRule==='shells-x4').length>1)throw Error('每壳×4只可明确用于一组管段，不能按候选管径重复计数');
 const json=JSON.stringify(out);if(json.length>64000)throw Error('管段与接口明细过长');return out;
}
export function wallLookup(size,pressure){const matches=basis.rows.filter(r=>r.size===size&&r.pressure===pressure),values=new Set(matches.map(r=>r.thickness));return matches.length&&values.size===1?{...matches[0],sources:matches.map(r=>r.source),basisSha256:basis.sha256}:null;}
// The original reference matrix is not a material strength/temperature table.
// Keep it intact; only the steel grades already covered by case sizing may use
// its dimensions. Other grades need an explicit applicable source, not a guess.
export function pipeWallMaterialSupported(material){return /^(?:(?:SUS|SS|不锈钢)\s*)?(?:304|316L?)$/i.test(String(material||'').trim());}
export function qualifiedPipeWall(pipe){return pipeWallMaterialSupported(pipe.material)?wallLookup(pipe.size,pipe.pressure):null;}
export function pipeSizeCandidates(pipe,{family=/^DN\d+$/.test(pipe.size||'')?'DN':/^\d+(?:\.\d+)?"$/.test(pipe.size||'')?'inch':null}={}){
 const link=pipeLinks.find(l=>l.key===pipe.link);
 const current=pipeDutyReview(pipe,qualifiedPipeWall(pipe),link||false),active=Object.values(current).filter(r=>r.flow>0);
 const result={status:'pending',family,pressure:pipe.pressure||null,candidates:[],complete:false,reason:'先明确尺寸系列、压力等级、起终点和至少一个有依据的工况；不跨系列或自动提高PN',engineeringApproved:false};
 if(!pipeWallMaterialSupported(pipe.material))return {...result,reason:'该材质的外径与壁厚适用依据待确认，不套用原钢管表'};
 if(!['DN','inch'].includes(family)||!pipe.pressure||!link||!pipe.source||!pipe.owner||pipe.owner==='待确认'||!active.length)return result;
 if(active.some(r=>!r.category||r.status==='class-mismatch'))return {...result,reason:'工况类别未明确或与管路用途不符，不能筛选尺寸'};
 const sizes=[...new Set(basis.rows.filter(r=>r.pressure===pipe.pressure&&(family==='DN'?/^DN\d+$/.test(r.size):/^\d+(?:\.\d+)?"$/.test(r.size))).map(r=>r.size))];
 for(const size of sizes){const wall=wallLookup(size,pipe.pressure);if(!wall||wall.outerDiameter-2*wall.thickness<=0)continue;const duty=pipeDutyReview({...pipe,size},wall,link);if(Object.values(duty).some(r=>['over-limit','class-mismatch'].includes(r.status)))continue;if(!Object.values(duty).some(r=>r.status==='reference'))continue;result.candidates.push({size,pressure:pipe.pressure,outerDiameter:wall.outerDiameter,thickness:wall.thickness,innerDiameter:wall.outerDiameter-2*wall.thickness,duty,sources:wall.sources});}
 result.candidates.sort((a,b)=>a.innerDiameter-b.innerDiameter);result.complete=Object.values(current).every(r=>['reference','over-limit','inactive'].includes(r.status));result.status=result.candidates.length?'candidates':'out-of-range';result.reason=result.candidates.length?'仅列满足已填工况限速的同系列、同PN尺寸；未填工况及材质温压适用性仍待确认':'原表同系列、同PN没有满足已填工况的尺寸，不外推壁厚或跨系列代选';return result;
}
export function pipeDutyReview(pipe,wall,linked=true){
 const innerDiameter=wall?wall.outerDiameter-2*wall.thickness:null,ready=linked&&Boolean(pipe.source&&pipe.owner&&pipe.owner!=='待确认');
 return Object.fromEntries(pipeDutyOptions.map(d=>{const raw=pipe[d.key+'Flow'],flow=raw!==undefined&&raw!==''?Number(raw):null,category=d.columns.find(c=>c.column===pipe[d.key+'Class'])||null,boundary=linked?.customerBoundary===true&&!!category,limit=category?Math.min(category.limit,boundary?boundaryVelocity.limit:Infinity):null;let velocity=null,status='pending',reason='需明确本管段工况流量、原表类别、尺寸/压力及本项目依据；不借用其他泵或膜壳推荐流量';
  if(ready&&flow===0){status='inactive';reason='本管段本工况明确为0，不据此确认其他工况或厂家选型';}
  else if(ready&&flow>0&&category&&innerDiameter>0){velocity=flow/3600*1e6/(sizing.pi/4*innerDiameter**2);status=velocity<=limit?'reference':'over-limit';reason=status==='reference'?'所填工况流速未超过原表上限；仅算术参考，厂家温压/介质及其他工况仍须确认':'所填工况流速超过原表上限；需核对工况及所选尺寸，不自动改管径';}
  const expected=linked?.stream==='permeate'?sizing.columns.find(c=>c.column===(d.key==='production'?'K':'Q')):null,mismatch=ready&&flow>0&&category&&expected&&category.column!==expected.column;
  if(mismatch){status='class-mismatch';reason='本管段在已核对范式中为透析管路，'+d.label+'应核对透析类别'+expected.column+'（原表上限'+expected.limit+'m/s）；当前类别'+category.column+'不匹配，未自动改写类别、流量或管径';}
  if(pipe[d.key+'Class']==='其他'&&status==='pending')reason='其他工况的类别及限速依据待确认，不套用原表其他类别的限值；'+(pipe[d.key+'ClassNote']||'请填写工况说明');
  if(boundary)reason+='；外围对接按原表J90原则上≤2.5m/s，与该流股上限取更严者；工程例外未提供，不代为批准';
  return[d.key,{status,flow,category:category?.column||null,limit,innerDiameter,velocity,source:pipe.source||null,sources:[...(wall?.sources||[]),...(category?[category.sourceRef]:[]),...(mismatch?[expected.sourceRef]:[]),...(boundary?[boundaryVelocity.source]:[])],reason,...(boundary?{boundaryLimit:boundaryVelocity.limit,categoryLimit:category.limit}:{}),...(mismatch?{expectedCategory:expected.column,expectedLimit:expected.limit}:{}),...(pipe[d.key+'Class']==='其他'?{otherNote:pipe[d.key+'ClassNote']||''}:{}),engineeringApproved:false}];}));
}
export const isLoopPipe=p=>['membrane-in','loop-return','loopMix__loopPump'].includes(p.link)||/^(?:feedHeader__shell\d+|shell\d+__retHeader)$/.test(p.link);

// The source counts one group of shell connections once, across the entire loop.
function groupClampIssue(pipe,review,pipes){
 if(!isLoopPipe(pipe))return '每壳×4仅用于单组内循环管段，其他管段请按图手填卡箍数量';
 const count=Number(review.shellsA);
 if(Number(review.loopGroups)!==1||Number(review.groupsA)!==1||!Number.isSafeInteger(count*4)||!Number.isSafeInteger(count)||count<1)
  return '每壳×4需要明确单组内循环和膜壳数';
 if(Number(review.groupsB||0)!==0||Number(review.shellsB||0)!==0)
  return '第二种排列仍有数据，请核对单组配置';
 if(String(review.shells??'').trim()&&Number(review.shells)!==count)
  return '选用膜壳总数与单组壳数不一致，请核对';
 const branch=pipe.link.match(/shell(\d+)/);
 if(branch&&Number(branch[1])>=count)return '所选膜壳支路超出本组壳数';
 if(pipe.clamps!==''&&Number(pipe.clamps)!==count*4)
  return '手填卡箍数与每壳×4不一致，请选择手填或清空冲突值';
 if(pipes.some(p=>p!==pipe&&isLoopPipe(p)&&p.owner==='我方'&&Number(p.clamps)>0))
  return '其他内循环管段已有手填卡箍，整组数量可能重复，请按图分段核对';
 return null;
}
export function derivePiping(raw,review={}){
 const inputs=normalizePiping(raw),pipes=inputs.pipes.map(p=>{const link=pipeLinks.find(l=>l.key===p.link),wall=qualifiedPipeWall(p),source=p.source||null,eligible=Boolean(link&&source&&p.owner==='我方'),n=k=>p[k]!==''&&eligible?Number(p[k]):null;const fromGroup=p.clampRule==='shells-x4',issue=fromGroup?groupClampIssue(p,review,inputs.pipes):null;
  const clamps=fromGroup?(eligible&&!issue?Number(review.shellsA)*4:null):n('clamps');
  return{...p,linkInfo:link||null,wall,dutyReview:pipeDutyReview(p,wall,link||false),quantity:n('length'),flangeQuantity:n('flanges'),clampQuantity:clamps,eligible,pending:[!link?'缺少明确起终点':null,!source?'缺少本项目依据及版本':null,p.owner!=='我方'?'供货边界未确认为我方；不计入我方用量':null,!pipeWallMaterialSupported(p.material)?'该材质的外径与壁厚适用依据待确认，不套用原钢管表':!wall?'原表没有唯一匹配的管径/压力等级壁厚':null,p.length===''?'管长待确认':null,p.flanges===''?'法兰数量待确认；原表抬头引用不采用':null,issue||(clamps===null?'卡箍数量待确认':null)].filter(Boolean)};});
 const interfaces=inputs.interfaces.map(i=>{
  const endpoint=interfaceEndpoints.find(e=>e.key===i.endpoint),pipe=pipes.find(p=>p.id===i.pipeId);
  const directionIssue=boundaryDirectionConflict(i);
  const valid=Boolean(endpoint&&pipe&&pipe.link===i.endpoint&&i.equipment&&i.connectionType&&i.source&&i.owner&&i.owner!=='待确认'&&i.direction&&!directionIssue);
  return{...i,endpointInfo:endpoint||null,pipe:pipe||null,quantity:valid?1:null,pending:valid?[]:[directionIssue||'需明确匹配管段、客户接收设备、方向、连接方式、供货边界及依据']};
 });
 return{inputs,pipes,interfaces,basisSha256:basis.sha256};
}
