import {omissionPattern} from './membrane-filter-omissions.mjs';
import {costListIncludes,projectCostSpec} from './membrane-selected-cost-spec.mjs';
import {pipeWallMaterialSupported,pipeDutyReview,pipeLinks} from '../shared/membrane-piping.mjs';
import {partSpecification} from './membrane-actual-bom.mjs';
import {readCaseSource} from './membrane-case-source.mjs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import DxfParser from 'dxf-parser';
import {createHash} from 'node:crypto';
import {enrichConnections} from './membrane-bom-geometry.mjs';
import {readProjectPackage} from './membrane-ledger-package.mjs';
import {reviewProjectGap} from './membrane-bom-gap-review.mjs';
export const fingerprint=bytes=>createHash('sha256').update(bytes).digest('hex');
const text=v=>String(v??'').replace(/\\U\+([0-9A-Fa-f]{4})/g,(_,h)=>String.fromCharCode(parseInt(h,16))).replace(/\\P/g,' ').replace(/\\[A-Za-z][^;{}]*;/g,'').replace(/[{}]/g,'').replace(/\s+/g,' ').trim();
const scalar=c=>c?.value?.richText?c.value.richText.map(x=>x.text).join(''):c?.value?.formula?null:typeof c?.value==='object'?c.value?.text??null:c?.value??null;
// Only arithmetic references to this workbook are evaluated. Cached values and external formulas are never trusted.
function numeric(sheet,address,seen=new Set()){
 const c=sheet.getCell(address),v=c.value;if(typeof v==='number')return Number.isFinite(v)?v:null;if(!c.formula||seen.has(address))return null;
 const f=c.formula.replace(/\$/g,''),tokens=f.match(/[A-Z]{1,3}[1-9]\d*|\d+(?:\.\d+)?|[+*/()\-]/g);if(!tokens||tokens.join('')!==f.replace(/\s/g,''))return null;
 const next=new Set([...seen,address]),expanded=[];for(const t of tokens){if(/^[A-Z]/.test(t)){const n=numeric(sheet,t,next);if(n===null)return null;expanded.push('('+n+')');}else expanded.push(t);}
 try{const n=Function('"use strict";return ('+expanded.join('')+')')();return Number.isFinite(n)?n:null;}catch{return null;}
}
export async function readScaleEvidence(bytes){
 const zip=await JSZip.loadAsync(bytes);let expanded=0;for(const [name,f]of Object.entries(zip.files)){expanded+=f._data?.uncompressedSize||0;if(/vbaProject/i.test(name))throw Error('请使用不含宏的规模计算表');}if(expanded>80*1024*1024)throw Error('规模计算表解压后过大');
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes);const cost=wb.worksheets.find(s=>/成本.*核算|成本.*计算/.test(s.name)),scale=wb.worksheets.find(s=>/规模.*计算/.test(s.name));if(!cost||!scale)throw Error('未找到规模计算表和成本核算表，请上传含原有两张表的文件');
 if(cost.rowCount>2000||cost.columnCount>100||scale.rowCount>3000||scale.columnCount>150)throw Error('表格范围超过本轮核对上限');
 let header=null;cost.eachRow(r=>{if(header)return;const cells=[];r.eachCell(c=>cells.push([c.col,text(scalar(c))]));const col=re=>cells.find(([,t])=>re.test(t))?.[0];const name=col(/^名称$|部件名称|设备名称/),qty=col(/^数量$|^用量$/);if(name&&qty)header={row:r.number,name,quantity:qty,spec:col(/^规格|^型号/),material:col(/^材质/),unit:col(/^单位/),brand:col(/品牌|厂家/)};});
 if(!header)throw Error('成本核算表缺少名称或数量表头');const rows=[];let section='';
 for(let r=header.row+1;r<=cost.rowCount;r++){const at=k=>header[k]?cost.getCell(r,header[k]):null,name=text(scalar(at('name')));if(!name)continue;const q=at('quantity'),unit=text(scalar(at('unit')));if(/合计|小计|总计/.test(name))continue;if(q?.isMerged&&q.master.col===header.name||!unit&&!q?.formula&&scalar(q)===null){section=name;continue;}rows.push({id:'cost-'+r,section,name,spec:text(scalar(at('spec'))),material:text(scalar(at('material'))),brand:text(scalar(at('brand'))),unit,referenceQuantity:header.quantity?numeric(cost,q.address):null,quantityFormula:q?.formula||null,sourceRef:cost.name+'!'+r});}
 if(!rows.length||rows.length>250)throw Error('成本条目为空或超过250项，请拆分文件');
 const projectEquipment=await readProjectPackage(zip);
 if(projectEquipment?.piping?.pipes?.some(p=>p.wall&&!pipeWallMaterialSupported(p.material)))throw Object.assign(Error('原规模表的管段材质与壁厚适用范围尚未按当前规则核对，请保留原件、按当前项目重新生成两表；不沿用未确认材质的钢管壁厚。'),{code:'PROJECT_PIPE_MATERIAL_STALE'});
 // An older projection may label an external J/P line with only the internal
 // column limit. Preserve that file, but do not reuse its overstated allowance.
 for(const pipe of projectEquipment?.piping?.pipes||[]){
  const link=pipeLinks.find(l=>l.key===pipe.link);if(!link?.customerBoundary)continue;
  const current=pipeDutyReview(pipe,pipe.wall||null,link);
  for(const mode of ['production','cip']){const now=current[mode],old=pipe.dutyReview?.[mode];if(now.velocity!==null&&now.boundaryLimit&&typeof old?.limit==='number'&&old.limit>now.limit)throw Object.assign(Error('原规模表的外围接口流速未纳入原表J90参考，请保留原件、按当前项目重新生成两表；不沿用内部管段限速作为外围对接依据。'),{code:'PROJECT_BOUNDARY_VELOCITY_STALE'});}
 }
 // Older signed ledgers can have an explicit accessory DN but no interface
 // check. Require a fresh projection instead of accepting their old result.
 for(const entry of projectEquipment?.entries||[]){
  const model=entry.inputDeclaration?.model;if(!model||!projectEquipment.piping)continue;
  for(const id of entry.partIds||[]){const part=projectEquipment.parts.find(p=>p.id===id);if(!part)continue;
   const current=partSpecification(part,{model},null,projectEquipment.piping).connectionCheck;
   if(current&&!entry.connectionCheck)throw Object.assign(Error('原规模表的部件接口尺寸尚未按当前规则核对，请保留原件、按当前项目重新生成两表后再核对；不沿用旧尺寸结论。'),{code:'PROJECT_PART_SPEC_STALE'});
  }
 }

 // A valid package hash proves unchanged cells, not that an old single-tank
 // drawing rule respected the entered tank count. Reject that stale projection.
 if(projectEquipment?.profile==='industrial-coil-batch-one-loop'){
  const counts=[],labels=new Set(['原水箱','进料罐体积/数量','缓冲罐/清洗罐容积','CIP清洗罐容积/数量','缓冲罐/清洗罐容积/数量']);
  scale.eachRow(row=>row.eachCell(c=>{if(c.isMerged&&c.master.address!==c.address)return;if(!labels.has(text(scalar(c)).replace(/\s/g,'')))return;const value=text(scalar(scale.getCell(row.number,c.col+2))),match=value.match(/[（(]\s*(\d+(?:\.\d+)?)\s*[）)]\s*个/);counts.push(match?Number(match[1]):null);}));
  if(counts.length!==1||counts[0]!==1||projectEquipment.design?.cipTankCount!==undefined&&projectEquipment.design.cipTankCount!==1)throw Object.assign(Error('原文件的清洗罐数量与单罐图纸范式不一致或数量未明确，请核对本模块罐数并重新生成两表；不沿用旧单罐数量。'),{code:'PROJECT_TANK_COUNT_STALE'});
 }
 const caseSource=readCaseSource(scale,rows,numeric);
 // Explicit engineering label whitelist: excludes the project/contact/title block and free-form customer notes.
 const engineering=[];const labels=/^(单套进料总量|设计工作时间|回收率|浓缩倍数|浓缩倍率|透析液总体积|浓缩液总量|计算总膜面积|计算总膜数量|设计膜通量|膜元件面积|膜元件型号|选用膜壳装?芯数|计算膜壳数量|选用膜壳数量|设计膜数量|设计膜总面积|富裕膜面积|设计内循环组数|设计内循环排列形式|设计单支膜壳循环流量|设计单组循环流量|设计进料流量)/;
 let designRow=null;scale.eachRow(row=>row.eachCell(c=>{if(text(scalar(c)).replace(/\s/g,'')==='工艺设计参数')designRow=designRow===null?row.number:Math.min(designRow,row.number);}));
 scale.eachRow(row=>row.eachCell(c=>{const label=text(scalar(c));if(!labels.test(label)||c.isMerged&&c.master.address!==c.address)return;let valueCell=scale.getCell(row.number,c.col+1);if(valueCell.isMerged&&valueCell.master.col===c.col)return;const value=valueCell.formula?numeric(scale,valueCell.address):scalar(valueCell),role=designRow!==null&&c.col<9&&row.number<designRow?'experiment':'design';engineering.push({id:'scale-'+valueCell.address,label,value,role,formula:valueCell.formula||null,sourceRef:scale.name+'!'+valueCell.address});}));
 const projectRows=projectEquipment?.entries.filter(costListIncludes).map(r=>({id:r.key,section:r.section,name:r.name,brand:r.brand||'',spec:projectCostSpec(r),material:r.material,materialReference:r.material?null:(r.piping?null:text(scalar(cost.getCell(r.row,header.material)))||r.referenceMaterial||null),unit:r.unit,referenceQuantity:r.quantity,quantityFormula:r.piping?null:cost.getCell('D'+r.row).formula||null,sourceRef:r.piping?'项目内部管段/接口记录：'+r.key:cost.name+'!'+r.row,ledgerKey:r.key,configuration:r.configuration,quantityMode:r.quantityMode,quantityBasis:r.quantityBasis,inputDeclaration:r.inputDeclaration||null,gapReview:r.quantity===null?reviewProjectGap(r,projectEquipment):undefined,partIds:r.partIds,tags:r.tags}));
 return {sha256:fingerprint(bytes),sheetNames:wb.worksheets.map(s=>s.name),rows:projectRows||rows,engineering,projectEquipment,caseSource,warnings:[projectEquipment?'本项目设计明细已校验表内数据版本；图示数量、设计用量与实际装填/采购批准分开核对。':'成本表原有数量仅作比较，不作为图纸确认数量。','公式只重算受支持算术，其他公式不采缓存值。']};
}
export function expandTags(value){
 const clean=text(value).toUpperCase().replace(/\s/g,'');const found=[];const re=/([A-Z][0-9A-Z](?:[A-Z]{2,3})[0-9A-Z])(\d{3})(?:[~～\-—至]([A-Z][0-9A-Z][A-Z]{2,3}[0-9A-Z])?(\d{1,4}))?/g;let m;
 while((m=re.exec(clean))){const start=+m[2],suffix=m[4],end=suffix?+(suffix.length===4?suffix.slice(1):suffix):start,mismatch=m[3]&&m[3]!==m[1]||suffix?.length===4&&suffix[0]!==m[1].at(-1);if(mismatch||end<start||end-start>200){found.push({tags:[m[1]+m[2]],rangeInvalid:true});continue;}found.push({tags:Array.from({length:end-start+1},(_,i)=>m[1]+String(start+i).padStart(3,'0')),rangeInvalid:false});}return found;
}
function records(raw){const l=raw.split(/\r?\n/),out=[];let section='',cur=null;for(let i=0;i+1<l.length;i+=2){const code=Number(l[i].trim()),v=l[i+1].trim();if(code===0){if(cur)out.push(cur);cur={type:v,section,pairs:[]};}else if(cur){cur.pairs.push([code,v]);if(cur.type==='SECTION'&&code===2){section=v;cur.section=v;}if(cur.type==='ENDSEC')section='';}}if(cur)out.push(cur);return out;}
const one=(r,k,d='')=>r.pairs.find(([c])=>c===k)?.[1]??d;
const identity=[1,0,0,1,0,0],point=(m,p)=>({x:m[0]*p.x+m[2]*p.y+m[4],y:m[1]*p.x+m[3]*p.y+m[5]});
const multiply=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
const inside=(p,b)=>p.x>=b[0]&&p.x<=b[2]&&p.y>=b[1]&&p.y<=b[3];
const box=ps=>[Math.min(...ps.map(p=>p.x)),Math.min(...ps.map(p=>p.y)),Math.max(...ps.map(p=>p.x)),Math.max(...ps.map(p=>p.y))];
function technical(t){return omissionPattern.test(t)||/S[0-9A-Z][A-Z]{2,3}[0-9A-Z]\d{3}|\bFC\b|\bDN\s*\d|\d\s*(?:KW|kW|kw|bar|m[³3]|m²)|^(?:304|316L?|FRP|PE|PP|PVC)$|(?:工艺流程图|主机|外围|膜壳|膜堆|清洗罐|过滤器|电动机|循环泵|输料泵|增压泵|换热器|排污|排空|排渣|放空|地漏|回收率|浓缩倍率|浓缩倍数|设计依据|设计处理量|设计工作时间|进料总量|设计膜通量|膜元件型号|膜元件面积|设计最高压力|项目名称|装置名称|应用类型|^物料类别\s*[:：=]|进料质量一般或污染重|运行模式|清洗模式|管路材质|泵材质|台数|加水体积)/.test(t)&&!/@|电话|联系人|审核|绘图|设计人|批准|公司|有限公司/.test(t);}
export function readDrawingEvidence(bytes){
 const raw=bytes.toString('utf8');if(!/SECTION/.test(raw))throw Error('图纸转换结果不是有效的DXF');if(bytes.length>80*1024*1024)throw Error('图纸内容过大，请按装置拆分');const rs=records(raw),attributes=new Map(),visibility=new Map();let owner;
 for(const r of rs){const h=one(r,5);visibility.set(h,{hidden:one(r,60)==='1',paper:one(r,67)==='1',layout:one(r,410,'Model')});if(r.type==='INSERT'){owner=h;attributes.set(h,[]);}else if(r.type==='ATTRIB'&&owner)attributes.get(owner).push({key:text(one(r,2)),value:text(one(r,1)),handle:h,hidden:Boolean(Number(one(r,70))&1)});else owner=null;}
 const d=new DxfParser().parseSync(raw);if(d.entities.length>100000)throw Error('图元超过本轮上限');const layers=d.tables?.layer?.layers||{},symbols=[],attributeCandidates=[],texts=[],rects=[],segments=[],circles=[],warnings=[];let visited=0;
 function geometry(entities,m,parent,depth=0){const out=[];if(depth>5)return out;for(const e of entities||[]){const id=parent+'/'+e.handle;if(e.type==='LINE'&&e.vertices?.length===2)out.push({id,type:'line',a:point(m,e.vertices[0]),b:point(m,e.vertices[1])});else if(e.type==='CIRCLE'&&Math.abs(Math.hypot(m[0],m[1])-Math.hypot(m[2],m[3]))<1e-6)out.push({id,type:'circle',center:point(m,e.center),radius:e.radius*Math.hypot(m[0],m[1])});}return out;}
 function walk(entities,m,parent='',stack=[],inherited='0',layout='Model',withinSymbol=false){
  for(const e of entities||[]){if(++visited>200000)throw Error('图纸嵌套图元过多');const vis=visibility.get(e.handle)||{},layer=e.layer==='0'?inherited:e.layer;if(vis.hidden||layers[layer]?.visible===false||layers[layer]?.frozen)continue;const id=parent?parent+'/'+e.handle:e.handle,lay=vis.layout==='Model'?layout:vis.layout;
   if(e.type==='INSERT'){
    const b=d.blocks[e.name];
    // Some converters drop the block definition but preserve its placed attributes.
    // Keep these separate from countable symbols, even when the tag looks valid.
    if(!withinSymbol&&!b?.xrefPath&&!b?.entities?.length&&e.position){
     const refs=(attributes.get(e.handle)||[]).filter(x=>!x.hidden&&!visibility.get(x.handle)?.hidden&&/类型|TYPE|位号|编号|TAG/i.test(x.key)&&! /^(FROM|TO)_TAG$/i.test(x.key));
     const ranges=expandTags([...refs.filter(x=>/类型|TYPE/i.test(x.key)),...refs.filter(x=>!/类型|TYPE/i.test(x.key))].map(x=>x.value).join(''));
     if(ranges.length===1&&!ranges[0].rangeInvalid&&ranges[0].tags.length===1){
      attributeCandidates.push({id,layout:lay,position:point(m,e.position),tags:ranges[0].tags,attributeRefs:refs.map(x=>x.handle),geometryMissing:true});
      warnings.push('图块缺少几何，仅保留位号线索 '+ranges[0].tags[0]);
      continue;
     }
    }
    if(!b){warnings.push('未读取外部块 '+e.handle);continue;}if(b.xrefPath){warnings.push('外部参照未合并 '+e.handle);continue;}if(stack.includes(e.name)||stack.length>12){warnings.push('循环或深层块未展开 '+e.handle);continue;}
    const angle=(e.rotation||0)*Math.PI/180,sx=e.xScale??1,sy=e.yScale??1,base=b.position||{x:0,y:0},p=e.position||{x:0,y:0};const bm=[Math.cos(angle)*sx,Math.sin(angle)*sx,-Math.sin(angle)*sy,Math.cos(angle)*sy,0,0];bm[4]=p.x-bm[0]*base.x-bm[2]*base.y;bm[5]=p.y-bm[1]*base.x-bm[3]*base.y;
    const a=attributes.get(e.handle)||[],tagText=[...a.filter(x=>/类型|TYPE/i.test(x.key)),...a.filter(x=>/位号|编号|TAG/i.test(x.key)&&! /^(?:FROM|TO)_TAG$/i.test(x.key))].map(x=>x.value).join(''),ranges=expandTags(tagText),tags=ranges.flatMap(x=>x.tags),isSymbol=a.some(x=>x.key==='INTERNAL_ID')||tags.length||/阀|泵|压力|温度|流量|液位|换热/.test(e.name);
    if(!withinSymbol&&(isSymbol||a.some(x=>/^(?:DN|PN|管径|压力等级)$/.test(x.key)))){const attr=key=>a.find(x=>x.key===key)?.value||'';symbols.push({id,handle:e.handle,block:text(e.name),position:point(m,p),layout:lay,tags,rangeInvalid:ranges.some(x=>x.rangeInvalid),attributeRefs:a.filter(x=>/类型|位号|编号|TAG|INTERNAL_ID|TYPE|LEDGER|PART_ID|CORES|MEASURE|PIPE_ID|DN|PN|WALL|MATERIAL|BASIS|OWNER|LINK/i.test(x.key)).map(x=>x.handle),technicalAttributes:a.filter(x=>/^(?:SUPPLY_SCOPE|供货范围|SPEC|MODEL|RANGE|量程|测量范围|SIZE|DN|PN|WALL|MATERIAL|BRAND|CORES|FLOW|HEAD|POWER|MOTOR_RATED_POWER_KW|VALVE_SIZING_PRESSURE_BAR|比例调节阀选型压力|MANUFACTURER_NOISE_DB|厂家噪声指标|电机额定功率|电机铭牌功率|FROM_TAG|TO_TAG|规格型号|型号|规格|材质|品牌|装芯数|流量|扬程|功率|管径|压力等级)$/i.test(x.key)&&x.value.length<=500).map(x=>({key:x.key,value:x.value,handle:x.handle})),equipmentId:attr('PART_ID'),internalId:attr('INTERNAL_ID'),ledgerId:attr('PROJECT_LEDGER'),cores:/^\d+$/.test(attr('CORES'))?Number(attr('CORES')):null,measure:/^\d+(?:\.\d+)?$/.test(attr('MEASURE'))?Number(attr('MEASURE')):null,metadata:Object.fromEntries(['PIPE_ID','DN','PN','WALL','MATERIAL','BASIS','OWNER','LINK'].map(k=>[k,attr(k)])),untagged:!tags.length,geometry:geometry(b.entities,multiply(m,bm),id)});}
    // Attributes have insertion-space coordinates, not block-local coordinates. Their text is not counted a second time.
    walk(b.entities,multiply(m,bm),id,[...stack,e.name],layer,lay,withinSymbol||Boolean(isSymbol));
   }else if(e.type==='TEXT'||e.type==='MTEXT'){
    const t=text(e.text),p=e.position||e.startPoint;if(!p||!technical(t))continue;const pos=point(m,p);texts.push({id,handle:e.handle,text:t,position:pos,layout:lay});const ranges=expandTags(t);if(ranges.length)symbols.push({id,handle:e.handle,block:'文字位号',position:pos,layout:lay,tags:ranges.flatMap(x=>x.tags),rangeInvalid:ranges.some(x=>x.rangeInvalid),attributeRefs:[],untagged:false});else if(t==='FC'&&!withinSymbol)symbols.push({id,handle:e.handle,block:'FC标记',position:pos,layout:lay,tags:[],rangeInvalid:false,attributeRefs:[],untagged:true});
   }else if(e.type==='LWPOLYLINE'&&e.shape&&e.vertices?.length===4){const ps=e.vertices.map(p=>point(m,p)),b=box(ps),w=b[2]-b[0],h=b[3]-b[1];if(w>50&&h>50&&w/h>1.1&&w/h<1.8&&ps.every(p=>[b[0],b[2]].some(x=>Math.abs(x-p.x)<.01)&&[b[1],b[3]].some(y=>Math.abs(y-p.y)<.01)))rects.push({id,layout:lay,bounds:b,area:w*h});}
   if(!withinSymbol&&e.type==='LINE'&&e.vertices?.length===2)segments.push({id,layer,layout:lay,a:point(m,e.vertices[0]),b:point(m,e.vertices[1])});
   if(!withinSymbol&&e.type==='CIRCLE'&&Math.abs(Math.hypot(m[0],m[1])-Math.hypot(m[2],m[3]))<1e-6)circles.push({id,layer,layout:lay,center:point(m,e.center),radius:e.radius*Math.hypot(m[0],m[1])});
  }
 }
 walk(d.entities,identity);
 // Outer and inner borders describe the same sheet. Keep the outer frame; never partition by fixed drawing coordinates.
 const frames=rects.filter(r=>!rects.some(b=>b!==r&&b.layout===r.layout&&b.area>r.area&&b.area/r.area<1.5&&inside({x:r.bounds[0],y:r.bounds[1]},b.bounds)&&inside({x:r.bounds[2],y:r.bounds[3]},b.bounds)));
 const views=frames.map(f=>{const ts=texts.filter(t=>t.layout===f.layout&&inside(t.position,f.bounds)),cs=symbols.filter(c=>c.layout===f.layout&&inside(c.position,f.bounds));return enrichConnections({...f,title:ts.filter(t=>/工艺流程图/.test(t.text)).map(t=>t.text).join(' / '),components:cs,attributeCandidates:attributeCandidates.filter(c=>c.layout===f.layout&&inside(c.position,f.bounds)),annotations:ts,segments:segments.filter(l=>l.layout===f.layout&&inside(l.a,f.bounds)&&inside(l.b,f.bounds)),circles:circles.filter(c=>c.layout===f.layout&&inside(c.center,f.bounds))});}).filter(v=>v.title&&!(v.title==='逐段管路与客户接口工艺流程图明细'&&!v.components.length));
 if(!views.length)throw Error('未找到带工艺流程图标题的图框，不能可靠划定算量范围；请提供带图框的DXF/DWG');
 const covered=new Set(views.flatMap(v=>v.components.map(c=>c.id)));const unassigned=symbols.filter(c=>!covered.has(c.id)&&c.tags.length);
 return {sha256:fingerprint(bytes),views:views.map((v,i)=>({...v,id:'view-'+(i+1),frameRef:v.id})),warnings:[...new Set(warnings),...(unassigned.length?[`另有${unassigned.length}个位号实体未分配到流程图框（可能为图例或其他图），未计入各视图；需要核对来源范围。`]:[])],unassigned:unassigned.map(({id,tags,layout})=>({id,tags,layout})),stats:{rootEntities:d.entities.length,placedSymbols:symbols.length,frames:frames.length}};
}
export function countSources(view,sourceIds){
 if(!Array.isArray(sourceIds)||new Set(sourceIds).size!==sourceIds.length)throw Error('来源编号重复或无效');const components=sourceIds.map(id=>{const c=view.components.find(c=>c.id===id);if(!c)throw Error('位号来源不属于本视图');return c;});const tags=components.flatMap(c=>c.tags),duplicates=[...new Set(tags.filter((t,i)=>tags.indexOf(t)!==i))];
 return {quantity:components.reduce((n,c)=>n+(c.tags.length||1),0),tags,handles:components.map(c=>c.id),untagged:components.filter(c=>c.untagged).map(c=>c.id),duplicates,rangeInvalid:components.some(c=>c.rangeInvalid),customerOwned:tags.some(t=>t[1]==='0'),mixedOwnership:tags.some(t=>t[1]==='0')&&tags.some(t=>t[1]!=='0')};
}
