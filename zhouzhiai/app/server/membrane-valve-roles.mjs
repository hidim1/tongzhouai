// 位号编码规则 V2.0 第3–4页。工段可区分配套清单中合列的用途。
// 清洗回罐还须符合 01 编号。仅核图示数量，不从历史清单选规格或认定供货。
const roles={
 cipSelect:{stage:'1',section:'清洗模块',purpose:'清洗供液切换'},
 retCip:{stage:'7',section:'浓液模块',purpose:'浓液回清洗罐'},
 perCip:{stage:'8',section:'透析模块',purpose:'透析回清洗罐'}
};
const positions=new Map([
 ['清洗、进料切换阀',['cipSelect','feed']],
 ['清洗供液切换阀',['cipSelect']],
 ['浓缩清洗回罐、透析清洗回罐',['retCip','perCip']],
 ['浓缩清洗回罐',['retCip']],
 ['透析清洗回罐',['perCip']]
]);
export function readValveRows(units){
 const found=[],mentions=new Map();
 for(const unit of units){
  for(const tag of unit.text.match(/S[1-9]VP\d{4}(?!\d)/gi)||[])mentions.set(tag.toUpperCase(),(mentions.get(tag.toUpperCase())||0)+1);
  for(const line of unit.text.split(/\r?\n/)){
   if(!line.includes('VP'))continue;
   const cells=line.split(/\s*\|\s*/).map(t=>/^([A-Z]+)(\d+)\s+(.+)$/.exec(t.trim()));
   if(cells.some(c=>!c||c[2]!==cells[0][2])||new Set(cells.map(c=>c[1])).size!==cells.length)continue;
   const {C,G,J,K}=Object.fromEntries(cells.map(c=>[c[1],c[3].trim()]));
   const ids=positions.get(K),tags=J?.split(/\s+/);
   if(!ids||!tags||!['气动蝶阀','自动阀门','气动球阀'].includes(C)||G!==String(ids.length)||tags.length!==ids.length||
      tags.some(t=>!/^S[1-9]VP\d{4}$/.test(t)||t.slice(0,2)!==tags[0].slice(0,2)))continue;
   const resolved=ids.map(id=>{
    const stage=id==='feed'?'2':roles[id].stage;
    const matches=tags.filter(t=>t[4]===stage);
    if(matches.length!==1||(['retCip','perCip'].includes(id)&&!matches[0].endsWith('01')))return null;
    return {id,tag:matches[0],ordinal:unit.ordinal,row:Number(cells[0][2])};
   });
   if(resolved.every(Boolean))found.push(...resolved.filter(r=>r.id!=='feed'));
  }
 }
 return found.filter(r=>mentions.get(r.tag)===1&&found.filter(p=>p.id===r.id&&p.tag.slice(0,2)===r.tag.slice(0,2)).length===1);
}

export function matchValveRoles(scale,view,answer,prefix,owned){
 const proof=scale.pumpProof,result=new Map();
 if(!proof?.revision||!proof.drawingHash||proof.drawingHash!==scale.originalDrawingHash)return result;
 for(const v of proof.valves||[]){
  const role=roles[v.id];
  if(!role||!v.tag.startsWith(prefix+'VP'+role.stage))continue;
  const rows=scale.rows.filter(r=>r.partIds?.includes(v.id));
  const parts=scale.projectEquipment.parts.filter(p=>p.id===v.id);
  if(rows.length!==1||parts.length!==1)continue;
  const row=rows[0],part=parts[0];
  if(row.partIds.length!==1||row.section!==role.section||row.quantityMode!=='count-parts'||
     part.type!=='VP'||part.quantity!==1||row.tags?.length!==1||part.tag!==row.tags[0]||!part.tag.startsWith(prefix+'VP'+role.stage))continue;
  const source=view.components.filter(c=>c.tags.includes(v.tag));
  if(source.length!==1)continue;
  const c=source[0],proposal=answer.rows.find(m=>m.rowId===row.id);
  if(!proposal||c.block!=='自动开关阀'||c.tags.length!==1||c.rangeInvalid||!owned(c))continue;
  if(proposal.certainty==='direct'&&(proposal.sourceIds.length!==1||proposal.sourceIds[0]!==c.id))continue;
  if(answer.rows.some(m=>m.rowId!==row.id&&m.certainty==='direct'&&m.sourceIds.includes(c.id)))continue;
  result.set(row.id,{id:c.id,evidence:{revision:proof.revision,ordinal:v.ordinal,row:v.row,tag:v.tag,purpose:role.purpose}});
 }
 return result;
}
