import basis from './membrane-pipe-basis.json' with {type:'json'};
export {basis as pipeBasis};
export const pipeLinks=[['feed-in','客户进料罐 → 进料切换','feedTank','feedSelect'],['feed-pump','进料泵 → 保安过滤入口','feedPump','guardIn'],['booster-in','保安过滤出口 → 增压泵','guardOut','booster'],['membrane-in','循环泵 → 膜组进料总管','loopPump','feedHeader'],['loop-return','膜组浓液总管 → 循环汇合','retHeader','loopMix'],['customer-return','浓液回客户罐','retFeed','feedTank'],['product-out','透析产品 → 客户接口','perProduct','perOutlet'],['cip-in','清洗过滤 → 清洗供液切换','cipY','cipSelect'],['drain-out','清洗排放 → 客户接口','cipDrain','drainOutlet']].map(([key,label,from,to])=>({key,label,from,to}));
// Additional routes mirror the existing, validated coil graph. No new equipment or routing is invented.
const fixedLinks=[['feedSelect','suction','进料切换 → 泵吸入口汇合'],['suction','feedPump','吸入口汇合 → 进料泵'],['cipTank','cipBottom','清洗罐 → 罐底汇合'],['cipBottom','cipY','清洗罐底 → Y型过滤器'],['cipSelect','suction','清洗供液切换 → 泵吸入口'],['booster','loopMix','增压泵 → 循环汇合'],['loopMix','loopPump','循环汇合 → 循环泵'],['retHeader','retCV','浓液总管 → 调节阀'],['retCV','retSelector','调节阀 → 浓液分流'],['retSelector','retFeed','浓液分流 → 客户回流阀'],['retSelector','retCip','浓液分流 → 清洗回液阀'],['retCip','cipTank','浓液清洗回液阀 → 清洗罐'],['retSelector','retDischarge','浓液分流 → 浓液排放阀'],['retDischarge','retOutlet','浓液排放阀 → 客户排放接口'],['perHeader','perCheck','透析总管 → 止回阀'],['perCheck','perSelector','止回阀 → 透析分流'],['perSelector','perProduct','透析分流 → 产品阀'],['perSelector','perCip','透析分流 → 清洗回液阀'],['perCip','cipTank','透析清洗回液阀 → 清洗罐'],['cipBottom','cipDrain','清洗罐底 → 排放阀']];
for(const[from,to,label]of fixedLinks)pipeLinks.push({key:from+'__'+to,from,to,label});
for(let n=0;n<12;n++)for(const[from,to,label]of [['feedHeader','shell'+n,'进料总管 → 膜壳'+(n+1)],['shell'+n,'retHeader','膜壳'+(n+1)+' → 浓液总管'],['shell'+n,'perHeader','膜壳'+(n+1)+' → 透析总管']])pipeLinks.push({key:from+'__'+to,from,to,label});
for(let n=0;n<6;n++)for(const[from,to,label]of [['guardIn','bag'+n,'保安过滤入口 → 过滤器'+(n+1)],['bag'+n,'guardOut','过滤器'+(n+1)+' → 保安过滤出口'],['bag'+n,'bag'+n+'Vent','过滤器'+(n+1)+' → 排气支管']])pipeLinks.push({key:from+'__'+to,from,to,label});
export const interfaceEndpoints=[['feed-in','客户进料/循环罐','feedTank'],['customer-return','客户浓液回流','feedTank'],['product-out','客户透析产品接收','perOutlet'],['drain-out','客户清洗排放接收','drainOutlet'],['retDischarge__retOutlet','客户浓液/批末排放接收','retOutlet']].map(([key,label,node])=>({key,label,node}));
const fields={pipes:['id','link','size','pressure','material','length','flanges','clamps','clampRule','source','owner'],interfaces:['id','endpoint','equipment','customerTag','pipeId','direction','connectionType','owner','source']};
export function normalizePiping(raw){
 if(raw===undefined||raw===null||raw==='')return{version:1,pipes:[],interfaces:[]};
 if(typeof raw==='string'){if(raw.length>64000)throw Error('管段与接口明细过长，请拆分工艺节点');try{raw=JSON.parse(raw);}catch{throw Error('管段与接口明细格式无效');}}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('管段与接口明细无效');
 const out={version:1,pipes:[],interfaces:[]};
 for(const type of ['pipes','interfaces']){if(!Array.isArray(raw[type])||raw[type].length>(type==='pipes'?64:10))throw Error('管段或接口条目超限');const ids=new Set();
  out[type]=raw[type].map(x=>{if(!x||typeof x!=='object')throw Error('明细条目无效');const value=Object.fromEntries(fields[type].map(k=>[k,String(x[k]??'').replace(/[\r\n\t]+/g,' ').trim()]));if(!/^[A-Za-z][A-Za-z0-9_-]{0,30}$/.test(value.id)||ids.has(value.id))throw Error('管段或接口编号重复或无效');ids.add(value.id);if(Object.values(value).some(v=>v.length>300||/[\u0000-\u001f\u007f]/.test(v)))throw Error('明细字段过长');
   for(const k of type==='pipes'?['length','flanges','clamps']:[]){if(value[k]!==''&&(!/^\d+(?:\.\d)?$/.test(value[k])||!Number.isFinite(Number(value[k]))||Number(value[k])>1000000||k!=='length'&&!Number.isSafeInteger(Number(value[k]))))throw Error('长度允许一位小数，连接件数量须为非负整数');}
   if(value.owner&&!['我方','客户','待确认'].includes(value.owner))throw Error('供货边界无效');
   if(type==='pipes'&&value.link&&!pipeLinks.some(l=>l.key===value.link)||type==='interfaces'&&value.endpoint&&!interfaceEndpoints.some(l=>l.key===value.endpoint))throw Error('不支持的管段或接口位置');
   if(type==='pipes'&&value.clampRule&&!['manual','shells-x4'].includes(value.clampRule))throw Error('卡箍数量依据无效');return value;});}
 const links=out.pipes.map(p=>p.link).filter(Boolean);if(new Set(links).size!==links.length)throw Error('同一连接位置只能登记一次；分段起终点需另行明确，不能重复累计');
 if(out.pipes.filter(p=>p.clampRule==='shells-x4').length>1)throw Error('每壳×4只可明确用于一组管段，不能按候选管径重复计数');
 const json=JSON.stringify(out);if(json.length>64000)throw Error('管段与接口明细过长');return out;
}
export function wallLookup(size,pressure){const matches=basis.rows.filter(r=>r.size===size&&r.pressure===pressure),values=new Set(matches.map(r=>r.thickness));return matches.length&&values.size===1?{...matches[0],sources:matches.map(r=>r.source),basisSha256:basis.sha256}:null;}
export function derivePiping(raw,review={}){
 const inputs=normalizePiping(raw),pipes=inputs.pipes.map(p=>{const link=pipeLinks.find(l=>l.key===p.link),wall=wallLookup(p.size,p.pressure),source=p.source||null,eligible=Boolean(link&&source&&p.owner==='我方'),n=k=>p[k]!==''&&eligible?Number(p[k]):null;let clamps=n('clamps');if(p.clampRule==='shells-x4')clamps=eligible&&review.loopGroups==='1'&&review.groupsA==='1'&&Number.isSafeInteger(Number(review.shellsA))&&Number(review.shellsA)>0?Number(review.shellsA)*4:null;
  return{...p,linkInfo:link||null,wall,quantity:n('length'),flangeQuantity:n('flanges'),clampQuantity:clamps,eligible,pending:[!link?'缺少明确起终点':null,!source?'缺少本项目依据及版本':null,p.owner!=='我方'?'供货边界未确认为我方；不计入我方用量':null,!wall?'原表没有唯一匹配的管径/压力等级壁厚':null,p.length===''?'管长待确认':null,p.flanges===''?'法兰数量待确认；原表抬头引用不采用':null,p.clampRule==='shells-x4'&&clamps===null?'每壳×4需要明确单组内循环和膜壳数':p.clampRule!=='shells-x4'&&p.clamps===''?'卡箍数量待确认':null].filter(Boolean)};});
 const interfaces=inputs.interfaces.map(i=>{const endpoint=interfaceEndpoints.find(e=>e.key===i.endpoint),pipe=pipes.find(p=>p.id===i.pipeId),valid=Boolean(endpoint&&pipe&&pipe.link===i.endpoint&&i.equipment&&i.connectionType&&i.source&&i.owner&&i.owner!=='待确认'&&i.direction);return{...i,endpointInfo:endpoint||null,pipe:pipe||null,quantity:valid?1:null,pending:valid?[]:['需明确匹配管段、客户接收设备、方向、连接方式、供货边界及依据']};});
 return{inputs,pipes,interfaces,basisSha256:basis.sha256};
}
