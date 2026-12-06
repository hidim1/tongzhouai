// A material range is a cross-check, never a list of observed tags.
export function readFilterRows(units){
 const rows=[];
 for(const u of units)for(const line of u.text.split(/\r?\n/)){
  if(!/S[1-9]FB4/.test(line))continue;
  const cells=line.split(/\s*\|\s*/).map(s=>/^([A-Z]+)(\d+)\s+(.+)$/.exec(s.trim()));
  if(cells.some(c=>!c||c[2]!==cells[0][2])||new Set(cells.map(c=>c[1])).size!==cells.length)return [];
  const {C,F,G,I,J,K}=Object.fromEntries(cells.map(c=>[c[1],c[3].trim()]));
  const range=/^(S[1-9]FB4[1-9]01)\s*[~～]\s*(S[1-9]FB4[1-9]01)$/.exec(J);
  if(C!=='袋式过滤器'||F!=='台'||I!=='图纸确认'||K!=='进料管路'||!range||!/^[1-9]\d*$/.test(G))return [];
  rows.push({ordinal:u.ordinal,row:Number(cells[0][2]),first:range[1],last:range[2],quantity:Number(G)});
 }
 return rows;
}
export const omissionPattern=/^(?:中间)?省略\s*(\d{1,3})\s*(?:个|台|只|套)$/;
export function hasFilterOmission(view,selected){
 return selected.some(c=>c.tags.some(t=>/^S[1-9]FB4/.test(t))) &&
  (view.annotations||[]).some(t=>omissionPattern.test(t.text));
}
export function filterOmission(scale,view,selected){
 if(!hasFilterOmission(view,selected))return null;
 const pending={issue:'图中有省略标注，需核实主机图框、标注位置和同版材料清单，不能只计画出的过滤器'};
 const proof=scale.pumpProof, notes=view.annotations.filter(t=>omissionPattern.test(t.text));
 if(!proof?.revision||!scale.originalDrawingHash||proof.drawingHash!==scale.originalDrawingHash||
    !/主机工艺流程图/.test(view.title)||scale.repeatedFrameTitles?.includes(view.title)||
    notes.length!==1||!notes[0].id||selected.length<2)return pending;
 const ordered=[...selected].sort((a,b)=>a.tags[0]?.localeCompare(b.tags[0]));
 const first=ordered[0].tags[0],last=ordered.at(-1).tags[0],prefix=first?.slice(0,5);
 if(!/^S[1-9]FB4$/.test(prefix)||ordered.some(c=>c.tags.length!==1||!c.tags[0].startsWith(prefix)||
    !/[1-9]01$/.test(c.tags[0])||c.rangeInvalid||!c.position||c.block==='文字位号'))return pending;
 const sameGroup=c=>c.tags.some(t=>t.startsWith(prefix));
 if(view.components.filter(sameGroup).length!==ordered.length||(view.attributeCandidates||[]).some(sameGroup)||
    ordered.some(c=>[c.owner,c.metadata?.OWNER,...(c.technicalAttributes||[]).filter(a=>/^(供货范围|SUPPLY_SCOPE)$/i.test(a.key)).map(a=>a.value)]
      .some(v=>v&&!/^(1|我方|本机|设备方|同舟|vendor|ours|supplier)$/i.test(v))))return pending;
 const rows=(proof.filters||[]).filter(r=>r.first.startsWith(prefix)),row=rows[0];
 const omitted=Number(omissionPattern.exec(notes[0].text)[1]);
 if(rows.length!==1||row.first!==first||row.last!==last||!omitted||row.quantity!==ordered.length+omitted||
    row.quantity!==Number(last[5])-Number(first[5])+1)return pending;
 // Require a single gap bracketed by symbols on the same axis, with a nearby note.
 const gaps=ordered.slice(1).map((c,i)=>Number(c.tags[0][5])-Number(ordered[i].tags[0][5]));
 if(gaps.filter(n=>n!==1).length!==1||!gaps.includes(omitted+1))return pending;
 const i=gaps.indexOf(omitted+1),a=ordered[i].position,b=ordered[i+1].position,p=notes[0].position;
 const axis=Math.abs(b.x-a.x)>Math.abs(b.y-a.y)?'x':'y',cross=axis==='x'?'y':'x',span=b[axis]-a[axis];
 if(!p||!span||!((p[axis]-a[axis])/span>0&&(p[axis]-a[axis])/span<1)||
    !(Math.abs(p[cross]-a[cross])<=Math.abs(span)/5)||
    !ordered.every((c,j)=>Math.abs(c.position[cross]-a[cross])<=Math.abs(span)/20&&
      (!j||(c.position[axis]-ordered[j-1].position[axis])*span>0)))return pending;
 return {quantity:row.quantity,visible:ordered.length,omitted,noteId:notes[0].id,
  sheet:row.ordinal,row:row.row,revision:proof.revision,drawingHash:proof.drawingHash,
  reason:'图示'+ordered.length+'台，标注省略'+omitted+'台，与同版材料清单第'+row.row+'行一致。仅核设计数量，省略部分未补造位号'};
}
