// User-confirmed rule: the piping assemblies, frame and control system each
// follow this process node's deviceCount, not the route's module count (F5).
export const moduleDeviceCount=v=>typeof v.deviceCount==='string'&&v.deviceCount.trim()&&Number.isSafeInteger(Number(v.deviceCount))&&Number(v.deviceCount)>0?Number(v.deviceCount):null;
export function applyModuleQuantities(entries,values){
 const count=moduleDeviceCount(values);
 for(const e of entries.filter(e=>['管路','框架','控制系统'].includes(e.name))){
  e.quantity=count;e.configuration=count===null?'missing-data':'design';e.quantityMode='module-device-count';
  e.quantityBasis='用户已确认的数量规则：本工艺模块管路、框架、控制系统的数量均等于工艺设计参数台数'+(count===null?'（当前未明确，数量待确认）':' '+count)+'；按模块合计计列，不再乘台数，不作为CAD实装数量';
  e.quantitySource={key:'deviceCount',cell:'规模计算表!F34',value:count,scope:'本工艺模块合计',rule:'用户确认：数量与台数一致'};
 }
 return entries;
}
