import {createHash} from 'node:crypto';
export const ledgerPart='customXml/zhouzhi-project-equipment.xml';
export const digest=v=>createHash('sha256').update(typeof v==='string'?v:JSON.stringify(v)).digest('hex');
const decode=s=>String(s).replace(/&(?:amp|lt|gt|quot|apos);/g,c=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[c]));
export async function worksheetPaths(zip){const w=await zip.file('xl/workbook.xml').async('string'),r=await zip.file('xl/_rels/workbook.xml.rels').async('string'),out=new Map();for(const m of w.matchAll(/<sheet\b([^>]+)\/?\s*>/g)){const name=decode(m[1].match(/\bname="([^"]+)"/)?.[1]),id=m[1].match(/\br:id="([^"]+)"/)?.[1],rel=[...r.matchAll(/<Relationship\b([^>]+)\/?\s*>/g)].find(m=>m[1].match(/\bId="([^"]+)"/)?.[1]===id),target=rel?.[1].match(/\bTarget="([^"]+)"/)?.[1];if(target)out.set(name,target.startsWith('/')?target.slice(1):'xl/'+target);}return out;}
// Each worksheet is indexed once per hash operation. Keep the first cell for a
// repeated address, matching the previous per-reference XML search exactly.
export function worksheetCells(xml){
 const cells=new Map();
 for(const m of xml.matchAll(/<c\b([^>]*?)\s*\/>|<c\b([^>]*?)>([\s\S]*?)<\/c>/g)){
  const attributes=m[1]??m[2],address=attributes.match(/\br="([^"]+)"/)?.[1];
  if(address&&!cells.has(address))cells.set(address,{attributes,body:m[3]||''});
 }
 return cells;
}
export async function projectionHash(zip,refs){
 const paths=await worksheetPaths(zip),strings=zip.file('xl/sharedStrings.xml')?[...(await zip.file('xl/sharedStrings.xml').async('string')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>decode([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>m[1]).join(''))):[],cache=new Map(),values=[];
 for(const[sheet,cell]of refs){
  const path=paths.get(sheet);if(!path)throw Error('项目设备明细关联工作表缺失');
  if(!cache.has(path))cache.set(path,worksheetCells(await zip.file(path).async('string')));
  const c=cache.get(path).get(cell),body=c?.body||'',f=body.match(/<f\b[^>]*>([\s\S]*?)<\/f>/),v=body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1];
  let value=f?{formula:decode(f[1]).replace(/^=/,'').trim()}:/\bt="s"/.test(c?.attributes||'')?strings[Number(v)]:/\bt="inlineStr"/.test(c?.attributes||'')?decode([...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>m[1]).join('')):v===undefined?null:Number.isFinite(Number(v))?Number(v):decode(v);
  if(value==='')value=null;values.push([sheet,cell,value]);
 }
 return digest(values);
}
export async function writeProjectPackage(zip,ledger,refs){const payload={schema:'zhouzhi-project-equipment-v1',ledger,projection:{refs,sha256:await projectionHash(zip,refs)}};const encoded=Buffer.from(JSON.stringify(payload)).toString('base64');zip.file(ledgerPart,`<?xml version="1.0" encoding="UTF-8"?><projectEquipment xmlns="urn:zhouzhi:project-equipment:v1"><payload sha256="${digest(JSON.stringify(payload))}">${encoded}</payload></projectEquipment>`);let rel=await zip.file('_rels/.rels').async('string');if(!rel.includes('Id="rIdZhouzhiProjectEquipment"'))rel=rel.replace('</Relationships>','<Relationship Id="rIdZhouzhiProjectEquipment" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" Target="'+ledgerPart+'"/></Relationships>');zip.file('_rels/.rels',rel);}
export async function readProjectPackage(zip){const f=zip.file(ledgerPart);if(!f)return null;const xml=await f.async('string');if(xml.length>2e6)throw Error('项目设备明细过大');const match=xml.match(/<payload sha256="([a-f0-9]{64})">([A-Za-z0-9+/=]+)<\/payload>/);if(!match)throw Error('项目设备明细格式无效');const raw=Buffer.from(match[2],'base64').toString();if(digest(raw)!==match[1])throw Error('项目设备明细指纹不匹配');const p=JSON.parse(raw),l=p.ledger;if(p.schema!=='zhouzhi-project-equipment-v1'||l?.version!==1||!Array.isArray(l.entries)||l.entries.length>300||!Array.isArray(p.projection?.refs)||p.projection.refs.length>5000)throw Error('项目设备明细格式无效');if(await projectionHash(zip,p.projection.refs)!==p.projection.sha256){const error=Error('表内数据已修改，设备明细版本不一致；请重新导入确认后生成，不沿用旧数量或核价');error.code='PROJECT_PROJECTION_CHANGED';throw error;}if(new Set(l.entries.map(r=>r.key)).size!==l.entries.length||l.entries.some(r=>!['design','excluded','needs-design','missing-data'].includes(r.configuration)||r.quantity!==null&&(!((l.confirmedList||r.piping&&r.partType==='PP')?Number.isFinite(r.quantity)&&Math.abs(r.quantity*10-Math.round(r.quantity*10))<1e-6:Number.isSafeInteger(r.quantity))||r.quantity<0)))throw Error('项目设备数量或配置状态无效');return l;}
