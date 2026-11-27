// Source: 位号编码规则 V2.0 §2.24 (PDF 3), not the cost template's row numbers.
export const processModules=[
 {code:'2',name:'进料罐与吸入模块'}, {code:'3',name:'进料模块'},
 {code:'4',name:'保安过滤模块'}, {code:'5',name:'增压模块'},
 {code:'6',name:'内循环与膜组模块'}, {code:'7',name:'浓液模块'},
 {code:'8',name:'透析模块'}, {code:'1',name:'清洗模块'},
 {code:'0',name:'加药模块'}, {code:'9',name:'公用工程模块'},
];
export function parseEquipmentTag(tag){
 const m=String(tag||'').toUpperCase().match(/^([STBPHCEI])([0-9])([A-Z]{2,3})([0-9])([0-9A-Z])([0-9]{2})$/);
 if(!m||m[1]==='I'||!['VP','VB','VC','VG','VS','VR','SV','VE','PI','PIT','PT','TI','TT','TIT','FI','FT','FIT','LI','LT','LIT','CIT','YIT','DIT','NIT','ORP','TK','FB','PK','FC','HZ','FM','ST','ZN','SG','HE','LM'].includes(m[3]))return null;
 return{technology:m[1],system:m[2],type:m[3],section:m[4],group:m[5],serial:m[6],owner:m[2]==='0'?'customer':'supplier',module:processModules.find(s=>s.code===m[4])};
}
export function partModule(part){return processModules.find(m=>m.code===String(part.moduleCode??parseEquipmentTag(part.tag)?.section))||null;}
export function pipeModule(link){
 if(!link)return null;const a=link.from,b=link.to;
 let code=/^per/.test(a)||/^per/.test(b)?'8':/^ret(?:CV|Selector|Feed|Cip|Discharge|Outlet)/.test(a)||/^ret(?:CV|Selector|Feed|Cip|Discharge|Outlet)/.test(b)?'7':/^cip/.test(a)||/^cip/.test(b)?'1':/^(feedTank|feedSelect|suction)$/.test(a)?'2':a==='feedPump'?'3':/^(guard|bag)/.test(a)?'4':a==='booster'||a==='loopMix'?'5':/^(loopPump|feedHeader|shell|retHeader)/.test(a)?'6':null;
 // Retentate/permeate returns retain their own segment even when the destination is the CIP tank.
 return processModules.find(m=>m.code===code)||null;
}
export function groupByProcessModule(rows){const order=new Map(processModules.map((m,i)=>[m.name,i]));return [...rows].sort((a,b)=>(order.get(a.section)??99)-(order.get(b.section)??99));}
