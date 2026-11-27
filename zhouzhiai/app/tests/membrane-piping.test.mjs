import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import ExcelJS from 'exceljs';import JSZip from 'jszip';
import {normalizePiping,derivePiping,wallLookup,pipeLinks} from '../shared/membrane-piping.mjs';
import {buildProjectEquipment,assertGraphEquipment} from '../server/membrane-project-equipment.mjs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';import {readProjectPackage} from '../server/membrane-ledger-package.mjs';import {analyzeStepOneFile} from '../server/membrane-step-one-files.mjs';
import {readFlowSources} from '../server/membrane-flow-plan.mjs';import {readScaleEvidence,readDrawingEvidence} from '../server/membrane-bom-evidence.mjs';import {buildReferenceGraph,validateReferenceDecision} from '../server/membrane-flow-reference.mjs';import {createReferenceDxf,verifyReferenceReadback} from '../server/membrane-flow-reference-cad.mjs';import {verifyBomMapping} from '../server/membrane-bom-audit.mjs';
import {partSpecification} from '../server/membrane-actual-bom.mjs';
test('阀门明确PN标注按相邻管段核对，不从型号或系统最高压力猜等级',()=>{
 const pipe={id:'P-pn',linkInfo:{from:'v',to:'out'},size:'2"',pressure:'PN16',material:'316L',source:'合成已确认管段',owner:'我方'},part={id:'v',type:'VP'};
 const check=(model,p=pipe,type='VP')=>partSpecification({...part,type},{model},null,{pipes:[p]},{F14:'40'});
 assert.match(check('额定PN10').specIssues.join(),/PN10低于.*PN16/);
 for(const model of ['PN16','PN25','V40','Class150','PN1.6','型号XPN10','PN100']){const r=check(model);assert.equal(r.specIssues.length,0,model);assert.equal(r.engineeringSelected,false);assert.equal(r.material,'316L');assert.match(r.model,/承压要求PN16/);}
 assert.match(check('PN10/PN25').specIssues.join(),/多个PN等级/);
 assert.equal(check('PN10',{...pipe,pressure:''}).specIssues.length,0);
 assert.equal(check('PN10',{...pipe,owner:'待确认'}).specIssues.length,0);
 assert.match(check('PN25',pipe,'VC').specIssues.join(),/实际通径.*清洗/);
});
const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-project-equipment.json',import.meta.url))),node=draft.processRoutes.nodes[0];
const data={pipes:[{id:'P001',link:'membrane-in',size:'DN100',pressure:'PN40',material:'316L',length:'12.5',flanges:'8',clampRule:'shells-x4',source:'合成验收条件rev1，非客户工程参数',owner:'我方'},{id:'P002',link:'product-out',size:'2"',pressure:'PN16',material:'316L',length:'7.2',flanges:'4',clamps:'0',source:'合成验收边界rev1',owner:'我方'},{id:'P003',link:'feed-in',size:'DN50',pressure:'PN90',material:'316L',source:'接口缺图，待确认',owner:'待确认'}],interfaces:[{id:'IF001',endpoint:'product-out',equipment:'合成客户成品罐',customerTag:'客户TK01',pipeId:'P002',direction:'出设备',connectionType:'法兰',owner:'客户',source:'合成验收接口表rev1'}]};node.review.values.pipeDetails=JSON.stringify(normalizePiping(data));
node.review.sections||={};node.review.sections.pipeDetails=true;
const ledger=buildProjectEquipment(draft,node),templates=Object.fromEntries(['proposal','scale'].map(k=>[k,fs.readFileSync(new URL('../server/templates/membrane-step-one/'+k+'.xlsx',import.meta.url))])),files={};for(const k of ['proposal','scale'])files[k]=(await fillStepOneTemplate(templates[k],draft,k,{originalSheetsOnly:true})).bytes;
const e=await readFlowSources(files.proposal,files.scale),d={application:'industrial-material',mode:'batch-one-loop',cipPump:'shared-feed',tankRole:'cip',sourceIds:e.facts.filter(f=>f.document==='scale'&&f.usable).map(f=>f.id),ruleIds:['SCOPE','MODES','GUARD','CIPFILTER','BACKFLOW','TAGS','VERSIONS'],questions:[]},g=assertGraphEquipment(buildReferenceGraph(validateReferenceDecision(e,d),e),ledger),cad=createReferenceDxf(g,e),scale=await readScaleEvidence(files.scale),view=readDrawingEvidence(cad.bytes).views[0];
const answer=()=>({viewId:view.id,rows:scale.rows.map(r=>({rowId:r.id,sourceIds:view.components.filter(c=>c.ledgerId===ledger.id&&r.partIds.includes(c.equipmentId)).map(c=>c.id),certainty:r.configuration==='design'?'direct':'missing',reason:'实际INSERT属性回读'})),issues:[]});
test('管段与客户接口仅作内部计量，不增加可见明细附页；主图接口标记与完整属性仍保留',()=>{assert(!cad.manifest.pages.some(p=>/管路.*明细|接口.*明细/.test(p.title)));assert(!cad.manifest.texts.some(t=>/管段依据页|长度 12.5m|法兰 8片|逐段管路与客户接口明细/.test(t.text)));assert(cad.manifest.texts.some(t=>t.text.includes('IF001')&&t.text.includes('客户TK01')));assert.equal(cad.manifest.inserts.find(i=>i.attrs.PART_ID==='piping-PP-P001').attrs.MEASURE,'12.5');assert.equal(cad.manifest.inserts.find(i=>i.attrs.PART_ID==='piping-PP-P001').attrs.WALL,'3');assert.equal(cad.manifest.inserts.find(i=>i.attrs.PART_ID==='piping-IF-IF001').attrs.OWNER,'客户');assert(verifyReferenceReadback(cad.bytes,cad.manifest).passed);});
test('原表精确查壁厚，不将DN50等同2英寸、不跨压力等级套用',()=>{assert.equal(wallLookup('2"','PN16').thickness,1.5);assert.equal(wallLookup('DN50','PN40').thickness,3);assert.notEqual(wallLookup('DN50','PN40').outerDiameter,wallLookup('2"','PN16').outerDiameter);assert.equal(wallLookup('2"','PN40'),null);assert.equal(wallLookup('DN100','PN999'),null);});
test('未知长度和边界不猜；每壳×4只应用一个明确单组；法兰旧错误引用不采用',()=>{const x=derivePiping(data,node.review.values);assert.equal(x.pipes[0].quantity,12.5);assert.equal(x.pipes[0].clampQuantity,24);assert.equal(x.pipes[2].quantity,null);assert.equal(x.pipes[2].flangeQuantity,null);assert.equal(x.interfaces[0].quantity,1);assert.equal(derivePiping(data,{...node.review.values,loopGroups:'2'}).pipes[0].clampQuantity,null);const bad=structuredClone(data);bad.pipes[1].clampRule='shells-x4';assert.throws(()=>normalizePiping(bad),/重复计数/);for(const v of ['-1','1.23','Infinity']){const q=structuredClone(data);q.pipes[0].length=v;assert.throws(()=>normalizePiping(q));}const mismatch=structuredClone(data);mismatch.interfaces[0].pipeId='P001';assert.equal(derivePiping(mismatch,node.review.values).interfaces[0].quantity,null);});
test('真实XLSX同一工作簿往返，保留原五页/材质/壁厚字节，旧示例数量清除并保留失效公式证据',async()=>{const w=new ExcelJS.Workbook();await w.xlsx.load(files.scale);assert.deepEqual(w.worksheets.map(s=>s.name),['规模计算表','成本核算表','电气功率表','运行成本分析','标准壁厚表']);assert.equal((await analyzeStepOneFile(files.scale,'scale')).records.find(r=>r.key==='pipeDetails').value,node.review.values.pipeDetails);assert.equal(w.worksheets.length,5);for(const sheet of w.worksheets)sheet.eachRow(row=>row.eachCell(c=>{if(!c.isMerged||c.master.address===c.address)assert(!/本项目逐段管路|客户接口明细|P001/.test(c.text||''),'不得展示新增明细');}));const main=w.getWorksheet('规模计算表');for(const [at,value] of Object.entries({M97:'PN40',I100:'DN100',J100:'316L',L100:12.5,M100:8}))assert.equal(main.getCell(at).value,value,at);assert.equal(main.getCell('N100').formula,'IF(AND(ISNUMBER($J$97),$J$97=6),$J$97*4,"待确认")');assert.match(main.getCell('K100').formula,/\$Y\$/);const packageLedger=await readProjectPackage(await JSZip.loadAsync(files.scale));const actualPipe=packageLedger.entries.find(e=>e.key==='piping-set-6');assert.equal(w.getWorksheet('成本核算表').getCell('C'+actualPipe.row).value,'316L');const z=await JSZip.loadAsync(files.scale),a=await JSZip.loadAsync(templates.scale);assert.deepEqual(await z.file('xl/worksheets/sheet5.xml').async('nodebuffer'),await a.file('xl/worksheets/sheet5.xml').async('nodebuffer'));assert.equal((await readProjectPackage(z)).id,ledger.id);const xml=await z.file('xl/worksheets/sheet1.xml').async('string');z.file('xl/worksheets/sheet1.xml',xml.replace(/(<c\b[^>]*r="J38"[^>]*>[\s\S]*?<v>)6(<\/v>)/,'$17$2'));await assert.rejects(()=>readProjectPackage(z),/版本不一致/);});
test('CAD真实管线块和接口回读，米数/连接件分别按MEASURE而非块数核对；篡改壁厚/计量/边界拒绝',()=>{assert(verifyReferenceReadback(cad.bytes,cad.manifest).passed);const result=verifyBomMapping(scale,view,answer());for(const[id,q]of [['piping-set-6',1],['piping-set-8',1],['piping-set-2',1]])assert.equal(result.rows.find(r=>r.id===id).quantity,q,id);assert(!result.rows.some(r=>/^piping-(PP|FL|CP|IF)-/.test(r.id)));assert.equal(result.unmapped.length,0);for(const fault of ['measure','wall','owner','duplicate']){const v=structuredClone(view),c=v.components.find(c=>c.equipmentId==='piping-PP-P001');if(fault==='measure')c.measure=99;if(fault==='wall')c.metadata.WALL='1';if(fault==='owner')c.metadata.OWNER='客户';if(fault==='duplicate')v.components.push({...c,id:c.id+'-dup'});assert.equal(verifyBomMapping(scale,v,answer()).rows.find(r=>r.id==='piping-set-6').status,'pending');}assert.throws(()=>verifyReferenceReadback(Buffer.from(cad.bytes.toString().replace('12.5','99.5')),cad.manifest),/回读失败/);});

test('逐段选择覆盖现有图的每条工艺管线，未配置的支路不得猜数量',()=>{for(const edge of g.connections.filter(e=>!e.measurement))assert(pipeLinks.some(l=>l.from===edge.from&&l.to===edge.to),edge.from+'→'+edge.to);const x=structuredClone(draft);x.processRoutes.nodes[0].review.values.pipeDetails=JSON.stringify(normalizePiping({pipes:[{id:'P004',link:'feedHeader__shell11',size:'DN100',pressure:'PN40',material:'316L',length:'3',flanges:'2',clamps:'0',source:'合成验收条件，但该壳未配置',owner:'我方'}],interfaces:[]}));assert.equal(buildProjectEquipment(x,x.processRoutes.nodes[0]).entries.find(e=>e.key==='piping-set-6').quantity,1);assert.equal(buildProjectEquipment(x,x.processRoutes.nodes[0]).piping.pipes[0].quantity,null);});

test('管路按模块计套，米数和连接件只作绘图依据；未知长度不推算套数',()=>{
 const entries=ledger.entries.filter(e=>e.piping);assert.equal(entries.length,8);assert.deepEqual(entries.map(e=>e.moduleCode).sort(),['1','2','3','4','5','6','7','8']);assert(entries.every(e=>e.name==='管路'&&e.unit==='套'&&e.quantityMode==='module-device-count'));
 assert.equal(entries.find(e=>e.moduleCode==='6').quantity,1);assert.equal(ledger.piping.pipes[0].quantity,12.5);assert.equal(ledger.parts.find(p=>p.id==='piping-CP-P001').measure,24);
 const d=structuredClone(draft),input=structuredClone(data);Object.assign(input.pipes[0],{length:'',flanges:'',clampRule:'',clamps:''});d.processRoutes.nodes[0].review.values.pipeDetails=JSON.stringify(normalizePiping(input));const l=buildProjectEquipment(d,d.processRoutes.nodes[0]);
 assert.equal(l.entries.find(e=>e.key==='piping-set-6').quantity,1);assert.equal(l.parts.find(p=>p.id==='piping-PP-P001').measure,null);assert(!l.parts.some(p=>p.id==='piping-FL-P001'));assert.equal(l.piping.pipes[0].quantity,null);
 const more=structuredClone(data);more.pipes.push({id:'P004',link:'feedHeader__shell0',size:'DN50',pressure:'PN40',material:'316L',length:'3',flanges:'2',clamps:'0',source:'合成验收支管依据rev1',owner:'我方'});d.processRoutes.nodes[0].review.values.pipeDetails=JSON.stringify(normalizePiping(more));const multiple=buildProjectEquipment(d,d.processRoutes.nodes[0]),set=multiple.entries.find(e=>e.key==='piping-set-6');assert.equal(set.quantity,1);assert.equal(set.drawingBasis.pipeIds.length,2);assert.equal(multiple.parts.find(p=>p.id==='piping-PP-P004').measure,3);
 const customer=structuredClone(data);customer.pipes[0].owner='客户';d.processRoutes.nodes[0].review.values.pipeDetails=JSON.stringify(normalizePiping(customer));assert(!buildProjectEquipment(d,d.processRoutes.nodes[0]).entries.some(e=>e.key==='piping-set-6'));
});

test('客户接口以设备为基准核对方向，旧表缓存的一处接口不能放行相反方向',async()=>{
 const {auditEngineering}=await import('../server/membrane-flow-engineering.mjs');
 const ports=['feed-in','customer-return','product-out','drain-out','retDischarge__retOutlet'];
 for(const endpoint of ports){
  const working=endpoint==='feed-in'?'入设备':'出设备';
  const inputs={pipes:[{...data.pipes[1],link:endpoint}],interfaces:[{...data.interfaces[0],endpoint,direction:working}]};
  assert.equal(derivePiping(inputs).interfaces[0].quantity,1);
  inputs.interfaces[0].direction=working==='入设备'?'出设备':'入设备';
  const i=derivePiping(inputs).interfaces[0];assert.equal(i.quantity,null);assert.match(i.pending.join(''),/介质方向/);
  const historical=structuredClone(e);historical.projectEquipment.piping.interfaces=[{...i,quantity:1,pending:[]}];
  const a=auditEngineering(historical);
  assert.equal(a.checks.find(c=>c.id==='boundary-direction-'+i.id).status,'fail');
  assert.equal(historical.projectEquipment.piping.interfaces[0].quantity,1);
  inputs.interfaces[0].direction='';assert.equal(derivePiping(inputs).interfaces[0].quantity,null);
 }
});
test('来料与排放接口块落在客户端点，两组说明文字分开，完成原格式回读',()=>{
 const project=structuredClone(draft),node=project.processRoutes.nodes[0];
 const pipes=['feed-in','drain-out'].map((link,i)=>({...data.pipes[1],link,id:'P'+i}));
 const interfaces=pipes.map((p,i)=>({...data.interfaces[0],id:'IF'+i,pipeId:p.id,endpoint:p.link,customerTag:'客户'+i,direction:i?'出设备':'入设备'}));
 node.review.values.pipeDetails=JSON.stringify({pipes,interfaces});
 const equipment=buildProjectEquipment(project,node),graph=structuredClone(g);graph.projectEquipment=equipment;
 const {manifest,bytes}=createReferenceDxf(graph,e);
 const labelBoxes=[];
 for(const [index,item] of interfaces.entries()){
  const pipe=pipeLinks.find(p=>p.key===item.endpoint),edge=graph.connections.find(p=>p.from===pipe.from&&p.to===pipe.to);
  const insert=manifest.inserts.find(i=>i.attrs.PART_ID==='piping-IF-'+item.id);
  assert.deepEqual([insert.x,insert.y],index?edge.points.at(-1):edge.points[0]);
  const text=manifest.texts.find(t=>t.text===item.id+' · '+item.customerTag);
  const detail=manifest.texts.find(t=>t.x===text.x&&t.y===text.y-7&&t.text.includes('客户接口'));assert(detail);
  labelBoxes.push([text.x,detail.y-1,text.x+Math.max(text.text.length,detail.text.length)*text.h,text.y+text.h]);
 }
 const [a,b]=labelBoxes;assert(a[2]<b[0]||b[2]<a[0]||a[3]<b[1]||b[3]<a[1]);
 assert(verifyReferenceReadback(bytes,manifest).passed);
});
