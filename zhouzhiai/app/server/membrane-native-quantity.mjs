// A projection for one verified, generated drawing only. Never replace the
// full server evidence used for version, metadata, ownership and recount checks.
export function nativeQuantityEvidence(scale,view,generated) {
 const p=scale.projectEquipment;
 if (!generated || scale.externalDrawing || !p?.id || p.sourceBackfill || p.confirmedList ||
     p.profile==='source-reconstructed-pressure-membrane' || (scale.drawingLedgerId && scale.drawingLedgerId!==p.id)) return null;
 const ids=new Set(p.parts.map(part=>part.id));
 const placed=view.components.filter(c=>c.equipmentId);
 if(!placed.length || ids.size!==p.parts.length || !ids.size ||
    new Set(view.components.map(c=>c.id)).size!==view.components.length ||
    view.components.some(c=>!c.id || (c.equipmentId
      ? c.ledgerId!==p.id || (!ids.has(c.equipmentId) && !(c.tags?.length===1 && /^S0[A-Z]+[0-9]+$/.test(c.tags[0])))
      : c.ledgerId || !['文字位号','FC标记'].includes(c.block)))) return null;
 const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>o[k]!=null && o[k]!=='' && !(Array.isArray(o[k])&&!o[k].length)).map(k=>[k,o[k]]));
 return {
  scale:{sha256:scale.sha256,rows:scale.rows.map(r=>pick(r,['id','section','name','unit','configuration','partIds','quantityMode'])),
   projectEquipment:{id:p.id,profile:p.profile,moduleDeviceCount:p.moduleDeviceCount,engineeringApproved:false,
    parts:p.parts.map(part=>pick(part,['id','tag','internalId','type','cores','measure','owner']))}},
  view:{id:view.id,title:view.title,frameRef:view.frameRef,ledgerId:p.id,
   components:view.components.map(c=>pick({...c,owner:c.owner||c.metadata?.OWNER},['id','block','tags','rangeInvalid','equipmentId','internalId','cores','measure','owner','untagged']))}
 };
}
export const nativeQuantityInstructions='本轮是本项目生成图的数量核对。read_view顶层ledgerId仅适用于带equipmentId的图元，未带equipmentId的是文字位号或FC标记，不能替代设备。S0开头位号为客户自有，不计入本机。按partIds和equipmentId对应，sourceIds只填图元id。两个读取工具各读一次后立即提交完整映射校验。原始属性、管段、位号、数量和版本仍由服务端用原图逐项核验。\n';
