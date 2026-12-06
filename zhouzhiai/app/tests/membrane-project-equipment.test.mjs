import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import JSZip from'jszip';import ExcelJS from'exceljs';
import{buildProjectEquipment,assertGraphEquipment,storeProjectPrices}from'../server/membrane-project-equipment.mjs';
import{fillStepOneTemplate}from'../server/membrane-step-one-template.mjs';import{readProjectPackage}from'../server/membrane-ledger-package.mjs';
import{readFlowSources}from'../server/membrane-flow-plan.mjs';import{readScaleEvidence,readDrawingEvidence}from'../server/membrane-bom-evidence.mjs';import{validateReferenceDecision,buildReferenceGraph}from'../server/membrane-flow-reference.mjs';import{createReferenceDxf,verifyReferenceReadback}from'../server/membrane-flow-reference-cad.mjs';import{verifyBomMapping}from'../server/membrane-bom-audit.mjs';import{flowFormulaValue}from'../server/membrane-flow-formula.mjs';
const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-project-equipment.json',import.meta.url))),node=draft.processRoutes.nodes[0],master=buildProjectEquipment(draft,node),templates=Object.fromEntries(['proposal','scale'].map(k=>[k,fs.readFileSync(new URL('../server/templates/membrane-step-one/'+k+'.xlsx',import.meta.url))])),outputs={};
for(const kind of['proposal','scale'])outputs[kind]=(await fillStepOneTemplate(templates[kind],draft,kind,{originalSheetsOnly:true})).bytes;
const evidence=await readFlowSources(outputs.proposal,outputs.scale),decision={application:'industrial-material',mode:'batch-one-loop',cipPump:'shared-feed',tankRole:'cip',sourceIds:evidence.facts.filter(f=>f.document==='scale'&&f.usable).map(f=>f.id),ruleIds:['SCOPE','MODES','GUARD','CIPFILTER','BACKFLOW','TAGS','VERSIONS'],questions:[]},graph=assertGraphEquipment(buildReferenceGraph(validateReferenceDecision(evidence,decision),evidence),master),cad=createReferenceDxf(graph,evidence),scale=await readScaleEvidence(outputs.scale),drawing=readDrawingEvidence(cad.bytes),view=drawing.views.find(v=>v.components.some(c=>c.ledgerId===master.id));
const answer=()=>({summary:'项目数量独立回读',issues:[],rows:scale.rows.map(r=>({rowId:r.id,sourceIds:r.partIds.map(id=>view.components.find(c=>c.equipmentId===id&&c.ledgerId===master.id)?.id).filter(Boolean),certainty:r.configuration==='design'||r.configuration==='excluded'?'direct':'missing',reason:r.quantityBasis}))});
test('新工况同一明细：六壳二十四芯、三工艺泵、CIP保护，不引用例表48芯',()=>{assert.equal(master.entries.find(r=>r.key==='cost-30').quantity,6);assert.equal(master.entries.find(r=>r.key==='cost-29').quantity,24);assert.equal(master.entries.find(r=>r.key==='extra-cipY').quantity,1);assert.equal(master.parts.filter(p=>p.type==='PK').length,3);for(const key of ['cost-20','cost-35','cost-7'])assert(!master.entries.some(r=>r.key===key),key+'未采用的模板物料不得带出');assert.equal(master.entries.find(r=>r.key==='cost-15').quantity,1);assert.equal(master.entries.find(r=>r.key==='cost-33').quantity,2);assert(!master.entries.some(r=>r.key==='cost-32'));});
test('原表导出不新增表，保留样式与材质；旧数量、功率、罐名、项目备注清除',async()=>{for(const kind of['proposal','scale']){const a=await JSZip.loadAsync(templates[kind]),b=await JSZip.loadAsync(outputs[kind]),sheets=async z=>[...(await z.file('xl/workbook.xml').async('string')).matchAll(/<sheet\b[^>]*name="([^"]+)"/g)].map(x=>x[1]);assert.deepEqual(await sheets(a),await sheets(b));const oldStyles=await a.file('xl/styles.xml').async('string'),newStyles=await b.file('xl/styles.xml').async('string');if(kind==='proposal')assert.equal(newStyles,oldStyles);else{const all=x=>[...x.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].matchAll(/<xf\b[^>]*(?:\/>|>[\s\S]*?<\/xf>)/g)].map(m=>m[0]);assert.deepEqual(all(newStyles).slice(0,all(oldStyles).length),all(oldStyles));assert.equal(all(newStyles).length,all(oldStyles).length+3);}const l=await readProjectPackage(b);assert.equal(l.id,master.id);const w=new ExcelJS.Workbook();await w.xlsx.load(outputs[kind]);const main=w.worksheets[0];assert.equal(main.getCell('B36').value,'CIP清洗罐容积/数量');assert.equal(flowFormulaValue(main,'F44'),800);assert(!JSON.stringify(main.model).includes('按照以往'));assert(!JSON.stringify(main.model).includes('9小时1次'));assert.equal(flowFormulaValue(main,'F37'),null);if(kind==='scale')for(const at of ['S34','T34','X35','X36','Z31','Z33'])assert.equal(main.getCell(at).value,null,at);if(kind==='scale'){for(const at of ['R34','U34','V34','R35','T35','U35','V35','R36','U36','V36'])assert.equal(flowFormulaValue(main,at),null,at);for(let i=0;i<9;i++)assert.equal(main.getCell('P'+(54+i)).value,null);const c=w.getWorksheet('成本核算表');for(const entry of l.entries){assert.equal(c.getCell('A'+entry.row).value,entry.name);assert.equal(flowFormulaValue(c,'D'+entry.row),entry.quantity,entry.key);assert.equal(c.getCell('C'+entry.row).value,entry.material||null,entry.key);}assert.equal(c.getCell('B'+l.entries.find(e=>e.key==='cost-3').row).value,'Q=110m³/h，H=35m');assert(!JSON.stringify(c.model).includes('本项目新增部件'));assert(!JSON.stringify(c.model).includes('本项目成本核对'));const wall=w.getWorksheet('标准壁厚表');assert(wall);assert.deepEqual(await a.file('xl/worksheets/sheet5.xml').async('nodebuffer'),await b.file('xl/worksheets/sheet5.xml').async('nodebuffer'));assert.equal(flowFormulaValue(w.getWorksheet('电气功率表'),'F7'),null);const op=w.getWorksheet('运行成本分析');for(const at of ['D11','D16','D23','D24','D30','D33','D36','D38','D40'])assert.equal(op.getCell(at).value,null,at);for(const at of ['D13','D15','D18','D19','D28','D29','D35','D41','D54','D55','D56'])assert.equal(flowFormulaValue(op,at),null,at);}}});
test('表内修改、跨版本两表与低配膜壳不沿用旧明细',async()=>{const z=await JSZip.loadAsync(outputs.scale);const xml=await z.file('xl/worksheets/sheet1.xml').async('string');z.file('xl/worksheets/sheet1.xml',xml.replace(/(<c\b[^>]*r="J38"[^>]*>[\s\S]*?<v>)6(<\/v>)/,'$17$2'));await assert.rejects(readProjectPackage(z),/版本不一致/);const other=structuredClone(draft);other.processRoutes.nodes[0].values.C10='600';const b=(await fillStepOneTemplate(templates.scale,other,'scale',{originalSheetsOnly:true})).bytes;await assert.rejects(readFlowSources(outputs.proposal,b),/同一设备明细版本/);});
test('CAD数量实际回读：膜芯由六个真实壳的CORES得24；缺件、重复、改装芯或混版本不能通过',()=>{assert(verifyReferenceReadback(cad.bytes,cad.manifest).passed);const result=verifyBomMapping(scale,view,answer());assert.equal(result.rows.find(r=>r.id==='cost-29').quantity,24);assert.equal(result.rows.find(r=>r.id==='cost-30').quantity,6);assert(!result.rows.some(r=>r.id==='cost-20'));assert.equal(result.rows.find(r=>r.id==='extra-cipY').quantity,1);assert.deepEqual(result.unmapped.map(c=>[c.equipmentId,c.tags]),[]);for(const fault of['missing','duplicate','cores','version']){const v=structuredClone(view),shell=v.components.find(c=>c.equipmentId==='shell0'&&c.ledgerId);if(fault==='missing')v.components=v.components.filter(c=>c!==shell);if(fault==='duplicate')v.components.push({...shell,id:shell.id+'-duplicate'});if(fault==='cores')shell.cores=5;if(fault==='version')shell.ledgerId='old';const a=answer();if(fault==='missing')a.rows.forEach(r=>r.sourceIds=r.sourceIds.filter(id=>id!==shell.id));const x=verifyBomMapping(scale,v,a);assert.equal(x.rows.find(r=>r.id==='cost-29').status,'pending');}});
test('同一设计明细价格联动；配置变化不沿用旧核价，缺价不算零',async()=>{const pricing={designId:master.id,lines:[{key:'cost-30',unitPrice:120,source:'合成测试单价，不是实际报价',reviewed:true},{key:'cost-11',unitPrice:200,source:'合成测试单价，不是实际报价',reviewed:true}]},l=buildProjectEquipment(draft,node,pricing);assert.equal(l.id,master.id);assert.equal(l.entries.find(r=>r.key==='cost-30').amount,720);assert.equal(l.entries.find(r=>r.key==='cost-11').amount,1200);assert.equal(l.entries.find(r=>r.key==='cost-3').amount,null);const file=(await fillStepOneTemplate(templates.scale,draft,'scale',{originalSheetsOnly:true,projectEquipmentPricing:pricing})).bytes,w=new ExcelJS.Workbook();await w.xlsx.load(file);const c=w.getWorksheet('成本核算表');const packaged=await readProjectPackage(await JSZip.loadAsync(file));assert.equal(packaged.entries.filter(e=>e.amount!==null).reduce((a,e)=>a+e.amount,0),1920);assert(!JSON.stringify(c.model).includes('本项目成本核对'));assert(packaged.entries.every(e=>c.getCell('A'+e.row).value===e.name));const changed=structuredClone(draft);changed.processRoutes.nodes[0].review.values.shells='8';changed.processRoutes.nodes[0].review.values.shellsA='8';changed.processRoutes.nodes[0].review.values.pump3Flow='128';assert.equal(buildProjectEquipment(changed,changed.processRoutes.nodes[0],pricing).entries.find(r=>r.key==='cost-30').amount,null);assert.throws(()=>storeProjectPrices({stepOne:{draft:changed}},{bomAudit:{projectEquipment:master}},{lines:[]}),/配置已变化/);});

test('实际PIT不能冒充PI压力表；数量一致也必须核对图元类型',()=>{const good=verifyBomMapping(scale,view,answer());assert.equal(good.rows.find(r=>r.id==='cost-33').quantity,2);assert(good.rows.find(r=>r.id==='cost-33').tags.every(t=>t.includes('PIT')));const bad=structuredClone(scale);bad.projectEquipment.entries.find(r=>r.key==='cost-33').name='压力表';assert.equal(verifyBomMapping(bad,view,answer()).rows.find(r=>r.id==='cost-33').status,'pending');});

test('用户确认的台数规则使框架、管路和控制系统数量可核对，不再列数量待确认',async()=>{
 const result=verifyBomMapping(scale,view,answer());assert.equal(result.pendingReview.total,0);for(const name of ['框架','管路','控制系统'])for(const row of result.rows.filter(r=>r.name===name)){assert.equal(row.quantity,1);assert.equal(row.status,'identified');assert.equal(row.quantitySource.key,'deviceCount');assert.deepEqual(row.sourceIds,[]);assert.equal(row.actualInstallationConfirmed,false);}
 assert(!result.rows.some(r=>r.id==='cost-66'),'没有备件配置不得凭模板增加备件行');const facts=scale.engineering;assert(facts.some(x=>x.role==='experiment'&&x.label.includes('膜元件型号')));assert(facts.some(x=>x.role==='design'&&x.label.includes('膜元件型号')&&x.value));const {pendingChecklist}=await import('../server/membrane-bom-gap-review.mjs');assert.match(pendingChecklist({views:[result]},result.viewId),/待确认 0/);assert.throws(()=>pendingChecklist({views:[result]},'wrong'),/视图/);
});
test('AI映射漏选或错选可由唯一同版真实实体纠正，保留原答复；不虚构未配置条目',()=>{
 const a=answer(),pit=a.rows.find(r=>r.rowId==='cost-33');pit.sourceIds=[];pit.certainty='missing';pit.reason='上游漏选了两只PIT';const r=verifyBomMapping(scale,view,a);assert.equal(r.rows.find(x=>x.id==='cost-33').quantity,2);assert.equal(r.mappingRepairs.length,1);assert.deepEqual(r.mappingRepairs[0].original.sourceIds,[]);assert.equal(r.mappingRepairs[0].verified.quantity,2);assert(!r.rows.some(x=>x.id==='cost-32'));
 for(const fault of ['missing','duplicate','version']){const v=structuredClone(view),c=v.components.find(c=>c.equipmentId==='memInPI');assert(c);if(fault==='missing')v.components=v.components.filter(x=>x!==c);if(fault==='duplicate')v.components.push({...c,id:c.id+'copy'});if(fault==='version')c.ledgerId='previous';const bad=verifyBomMapping(scale,v,a);assert.equal(bad.rows.find(x=>x.id==='cost-33').status,'pending');assert(!bad.mappingRepairs.some(x=>x.rowId==='cost-33'));}
});
test('未映射的明确填写数量/依据往返保留但不冒充CAD确认；改动表内数据后不沿用旧声明',async()=>{
 const {analyzeStepOneFile}=await import('../server/membrane-step-one-files.mjs');const d=structuredClone(draft),rv=d.processRoutes.nodes[0].review.values;Object.assign(rv,{bom61State:'配置',bom61Count:'2',bom61Source:'合成测试操作站清单 v1，非真实项目',bom61Model:'待厂家确认'});
 const bytes=(await fillStepOneTemplate(templates.scale,d,'scale',{originalSheetsOnly:true})).bytes,l=await readProjectPackage(await JSZip.loadAsync(bytes));assert.equal(l.entries.find(x=>x.key==='cost-61').inputDeclaration.quantity,2);assert.equal(l.entries.find(x=>x.key==='cost-61').quantity,1);
 const parsed=await analyzeStepOneFile(bytes,'scale');const count=parsed.records.find(x=>x.key==='bom61Count');assert.equal(count.value,'2');assert.equal(count.valid,true);assert.match(count.source,/待图纸核对/);assert.equal(parsed.records.find(x=>x.key==='bom61Source').value,rv.bom61Source);
 const z=await JSZip.loadAsync(bytes),xml=await z.file('xl/worksheets/sheet1.xml').async('string');z.file('xl/worksheets/sheet1.xml',xml.replace(/(<c\b[^>]*r="J38"[^>]*>[\s\S]*?<v>)6(<\/v>)/,'$17$2'));const edited=await z.generateAsync({type:'nodebuffer'});const current=await analyzeStepOneFile(edited,'scale');assert(current.warnings.some(x=>x.includes('旧设备明细')));assert(!current.records.some(x=>x.key==='bom61Count'&&x.value==='2'));await assert.rejects(readProjectPackage(z),e=>e.code==='PROJECT_PROJECTION_CHANGED');
});
test('原两页建议书也恢复已明确的工艺部件声明，缺图数量仍待确认；原表改动即弃用旧声明',async()=>{
 const{analyzeStepOneFile}=await import('../server/membrane-step-one-files.mjs'),d=structuredClone(draft),r=d.processRoutes.nodes[0].review.values,decl={State:'配置',Count:'1',Source:'合成温度计明确需求rev1',Model:'0–100℃；接口待确认',Material:'316L',Brand:'合成仪表品牌'};for(const[k,v]of Object.entries(decl))r['bom9'+k]=v;
 const bytes=(await fillStepOneTemplate(templates.proposal,d,'proposal',{originalSheetsOnly:true})).bytes,z=await JSZip.loadAsync(bytes),l=await readProjectPackage(z),entry=l.entries.find(e=>e.legacyRow===9);assert.equal(entry.quantity,null);assert.equal(entry.inputDeclaration.quantity,1);const w=new ExcelJS.Workbook();await w.xlsx.load(bytes);assert.equal(w.worksheets.length,2);const a=await analyzeStepOneFile(bytes,'proposal');for(const[k,v]of Object.entries(decl)){const f=a.records.find(r=>r.key==='bom9'+k);assert(f?.valid);assert.equal(f.value,v);assert.match(f.source,/待图纸核对/);}
 const xml=await z.file('xl/worksheets/sheet1.xml').async('string'),changed=xml.replace(/(<c\b[^>]*r="C39"[^>]*>[\s\S]*?<v>)[^<]*(<\/v>)/,(_all,prefix,suffix)=>prefix+'9999'+suffix);assert.notEqual(xml,changed);z.file('xl/worksheets/sheet1.xml',changed);await assert.rejects(()=>readProjectPackage(z),e=>e.code==='PROJECT_PROJECTION_CHANGED');const edited=await analyzeStepOneFile(await z.generateAsync({type:'nodebuffer'}),'proposal');assert(edited.warnings.some(w=>w.includes('旧设备明细')));assert(!edited.records.some(r=>r.key==='bom9Source'&&r.value===decl.Source));
});


test('WPS发现的建议书样例实验值不外溢，缺输入关系公式留空；明确实验输入正常导出',async()=>{
 const w=new ExcelJS.Workbook();await w.xlsx.load(outputs.proposal);const s=w.worksheets[0];for(const at of ['C21','F21','C23','C24','C26','C27','C28','C29'])assert.equal(flowFormulaValue(s,at),null,at);assert.match(s.getCell('C21').formula,/329\/60/);assert.match(s.getCell('C28').formula,/C27\/C21\/C20\/C19/);
 const d=structuredClone(draft);Object.assign(d.values,{labHours:'5',labFlow:'1.5',labConcentrate:'100',labFeed:'500',labWater:'0',labArea:'37',labCount:'1'});const f=(await fillStepOneTemplate(templates.proposal,d,'proposal',{originalSheetsOnly:true})).bytes,known=new ExcelJS.Workbook();await known.xlsx.load(f);const a=known.worksheets[0];for(const [at,n]of Object.entries({C21:5,F21:1.5,C24:100,C26:0,C27:400,C28:400/5/37,C29:500/37}))assert.equal(flowFormulaValue(a,at),n,at);
});


test('精简核对只传映射事实，仍实际读取计数并拒绝漏行、伪造数量及无回执',async()=>{
 const {compactScaleEvidence,compactViewEvidence,expandCompactMapping}=await import('../server/membrane-bom-compact.mjs');
 const {auditWithAI}=await import('../server/membrane-bom-audit.mjs');
 const a=compactScaleEvidence(scale),b=compactViewEvidence(view);
 assert.deepEqual(a.rows.map(r=>r.id),scale.rows.map(r=>r.id));assert.equal(b.components.length,view.components.length);assert.deepEqual(b.annotations,view.annotations);
 assert(!JSON.stringify(a).includes('gapReview'));assert(Buffer.byteLength(JSON.stringify(a))<Buffer.byteLength(JSON.stringify(scale))*.6);
 const compact=()=>({rows:answer().rows.map(({reason,...r})=>r)}),receipts=[];
 const askAI=async(id,prompt,schema,images,progress,effort,opts)=>{assert.deepEqual(schema.required,['rows']);assert.match(prompt,/不写summary/);const read=await opts.tools.execute('read_scale',{},'scale'),v=await opts.tools.execute('read_view',{},'view');assert.equal(JSON.parse(read.contentItems[0].text).rows.length,scale.rows.length);assert.equal(JSON.parse(v.contentItems[0].text).components.length,view.components.length);assert.deepEqual(opts.tools.definitions.map(t=>t.name),['read_scale','read_view']);await assert.rejects(opts.tools.execute('count_rows',{rows:compact().rows.map(({certainty,...r})=>r)},'model-count-not-authorized'),/未授权/);return compact();};
 const r=await auditWithAI({id:'compact-regression',scale,drawing:{...drawing,views:[view]},askAI,onReceipt:r=>receipts.push(r)});
 assert.equal(r.views[0].rows.filter(r=>r.status==='identified').length,scale.rows.length);assert.deepEqual(r.views[0].rows.filter(r=>r.status==='identified'&&r.name==='管路').map(r=>r.section).sort(),['进料罐与吸入模块','进料模块','保安过滤模块','增压模块','内循环与膜组模块','浓液模块','透析模块','清洗模块'].sort());assert.equal(r.views[0].rows.filter(r=>r.status==='pending').length,0);assert.equal(r.views[0].rows.filter(r=>r.status==='excluded').length,0);assert(receipts.every(r=>r.outputBytes>0));
 assert.throws(()=>expandCompactMapping({rows:[{rowId:'cost-3',sourceIds:[],certainty:'direct',quantity:9}]},scale),/未授权/);
 assert.throws(()=>verifyBomMapping(scale,view,expandCompactMapping({rows:compact().rows.slice(1)},scale)),/完整/);
 await assert.rejects(auditWithAI({id:'no-receipt',scale,drawing:{...drawing,views:[view]},askAI:async()=>compact()}),/回执/);
});


test('规格与选用材质不冒充模板；没有实际选用依据不携带模板材质',async()=>{
 const {presentBomResult}=await import('../server/membrane-bom-audit.mjs');const r=presentBomResult({views:[verifyBomMapping(scale,view,answer())]});
 const pump=r.views[0].rows.find(x=>x.id==='cost-3'),valve=r.views[0].rows.find(x=>x.id==='cost-5');assert.equal(pump.material,'316L');assert.equal(pump.spec,'Q=110m³/h，H=35m');assert.equal(valve.material,'316L');assert.equal(valve.materialReference,null);
 const raw=new ExcelJS.Workbook();await raw.xlsx.load(outputs.scale);const ledger=await readProjectPackage(await JSZip.loadAsync(outputs.scale));assert.equal(raw.getWorksheet('成本核算表').getCell('C'+ledger.entries.find(e=>e.key==='cost-5').row).value,'316L');assert.equal(scale.rows.find(x=>x.id==='cost-5').materialReference,null);
});


test('AI已读但漏计数时，由工作流真实计数最终候选并留回执；缺读、伪造或漏行仍拦截',async()=>{
 const {auditWithAI}=await import('../server/membrane-bom-audit.mjs'),receipts=[];
 const ask=async(_a,_b,_c,_d,_e,_f,opts)=>{await opts.tools.execute('read_scale',{},'scale');await opts.tools.execute('read_view',{},'view');return {rows:answer().rows.map(({reason,...r})=>r)};};
 const result=await auditWithAI({id:'forced-final-count',scale,drawing:{...drawing,views:[view]},askAI:ask,onReceipt:r=>receipts.push(r)});
 assert.equal(result.views[0].rows.find(r=>r.id==='cost-29').quantity,24);const count=receipts.find(r=>r.callId==='workflow-required-final-count');assert(count);assert.equal(count.operation,'count_rows');assert.equal(count.input.initiator,'workflow');assert.equal(count.input.rows.length,scale.rows.length);assert(count.outputBytes>0);assert.equal(receipts.filter(r=>r.operation==='count_rows').length,1,'one real workflow recount, no duplicate model count round-trip');assert(receipts.some(r=>r.operation==='mapping_candidates'&&r.input.candidates.length===scale.rows.length));
});

test('同版真实图元已修正AI错编号后，强制计数使用修正编号；跨版本证据仍拦截',async()=>{
 const{auditWithAI}=await import('../server/membrane-bom-audit.mjs'),receipts=[],bad=answer().rows.map(({reason,...r})=>r);bad.find(r=>r.rowId==='cost-11').sourceIds=['E1','FC','117','132','14D'];let calls=0;
 const ask=async(_a,_b,_c,_d,_e,_f,opts)=>{calls++;await opts.tools.execute('read_scale',{},'scale');await opts.tools.execute('read_view',{},'view');return{rows:structuredClone(bad)};};
 const out=await auditWithAI({id:'verified-source-recount',scale,drawing:{...drawing,views:[view]},askAI:ask,onReceipt:r=>receipts.push(r)}),row=out.views[0].rows.find(r=>r.id==='cost-11'),count=receipts.find(r=>r.callId==='workflow-required-final-count'),raw=receipts.find(r=>r.operation==='mapping_candidates');
 assert.equal(calls,1);assert.equal(row.status,'identified');assert.equal(row.quantity,scale.projectEquipment.entries.find(e=>e.key==='cost-11').quantity);assert.deepEqual(raw.input.candidates.find(r=>r.rowId==='cost-11').sourceIds,['E1','FC','117','132','14D']);assert(count.input.rows.find(r=>r.rowId==='cost-11').sourceIds.every(id=>view.components.some(c=>c.id===id)));assert(receipts.some(r=>r.operation==='project_mapping_recount'&&r.rowId==='cost-11'&&r.original.sourceIds.includes('E1')));
 const wrong=structuredClone(view),part=scale.projectEquipment.entries.find(e=>e.key==='cost-11').partIds[0];wrong.components.find(c=>c.equipmentId===part).ledgerId='different-project-version';await assert.rejects(()=>auditWithAI({id:'wrong-version-no-repair',scale,drawing:{...drawing,views:[wrong]},askAI:ask}),/来源不属于/);
});

test('三类泵均进入原电气表；备用不计运行负荷，缺功率不算零',async()=>{
 const d=structuredClone(draft),r=d.processRoutes.nodes[0].review.values;
 for(const i of [0,1,3])Object.assign(r,{['pump'+i+'Power']:String(i===3?11:5.5),['pump'+i+'Standby']:'1',['pump'+i+'Hours']:'8',['pump'+i+'Load']:'0.8'});
 r.dailyFeedVolume='180';const bytes=(await fillStepOneTemplate(templates.scale,d,'scale',{originalSheetsOnly:true})).bytes,w=new ExcelJS.Workbook();await w.xlsx.load(bytes);const e=w.getWorksheet('电气功率表');
 assert.deepEqual([5,6,7].map(row=>e.getCell('B'+row).value),['输料泵','增压泵1','循环泵1']);
 assert.equal(flowFormulaValue(e,'D8'),3);assert.equal(flowFormulaValue(e,'F8'),44);assert.equal(flowFormulaValue(e,'G8'),17.6);assert.equal(flowFormulaValue(e,'M8'),140.8);assert.match(w.getWorksheet('运行成本分析').getCell('D9').formula,/电气功率表'!F8/);
 const before=await JSZip.loadAsync(templates.scale),after=await JSZip.loadAsync(bytes);assert.equal((await before.file('xl/worksheets/sheet3.xml').async('string')).match(/<cols>[\s\S]*?<\/cols>/)[0],(await after.file('xl/worksheets/sheet3.xml').async('string')).match(/<cols>[\s\S]*?<\/cols>/)[0]);
 const unknown=new ExcelJS.Workbook();await unknown.xlsx.load(outputs.scale);const u=unknown.getWorksheet('电气功率表');assert.equal(u.getCell('B7').value,'循环泵1');assert.equal(flowFormulaValue(u,'C7'),null);assert.equal(flowFormulaValue(u,'F8'),null);
});

test('建议书失效点位引用按实验输入恢复；空白不留#REF，保留有效公式',async()=>{
 const empty=new ExcelJS.Workbook();await empty.xlsx.load(outputs.proposal);assert(!JSON.stringify(empty.model).includes('#REF!'));
 const d=structuredClone(draft);d.points=[['1','45','12'],['2','30','18'],['3','20','25'],['4','10','30'],['5','8','32']];const bytes=(await fillStepOneTemplate(templates.proposal,d,'proposal',{originalSheetsOnly:true})).bytes,w=new ExcelJS.Workbook();await w.xlsx.load(bytes);const s=w.worksheets[0];
 for(let i=0;i<5;i++)for(let j=0;j<3;j++)assert.equal(flowFormulaValue(s,['E','F','G'][j]+(24+i)),Number(d.points[i][j]));assert.match(s.getCell('C28').formula,/C27\/C21\/C20\/C19/);assert(!JSON.stringify(w.model).includes('#REF!'));
});

test('配置状态误写certainty只校正一次格式，保留来源并强制计数；上游失败不重试',async()=>{
 const {auditWithAI}=await import('../server/membrane-bom-audit.mjs');const compact=answer().rows.map(({reason,...r})=>r),bad=structuredClone(compact);bad.find(r=>r.sourceIds.length===0).certainty='needs-design';let calls=0;const receipts=[];
 const ask=async(id,prompt,schema,images,progress,effort,opts)=>{calls++;if(calls===1){await opts.tools.execute('read_scale',{},'s');await opts.tools.execute('read_view',{},'v');opts.onResultText(JSON.stringify({rows:bad}));opts.onConversation({threadId:'synthetic-format-recovery'});throw Object.assign(Error('schema'),{code:'AI_RESULT_FORMAT'});}assert.equal(opts.tools,null);assert.equal(opts.timeoutMs,60000);assert.equal(opts.allowWebSearch,false);return {rows:structuredClone(compact)};};
 const out=await auditWithAI({id:'format-repro',scale,drawing:{...drawing,views:[view]},askAI:ask,onReceipt:r=>receipts.push(r)});assert.equal(calls,2);assert.equal(out.views[0].rows.find(r=>r.id==='cost-29').quantity,24);assert.equal(receipts.filter(r=>r.operation==='read_scale').length,1);assert(receipts.some(r=>r.operation==='mapping_format_failure'));assert(receipts.some(r=>r.operation==='mapping_format_repaired'));assert(receipts.some(r=>r.callId==='workflow-required-final-count'));
 let failures=0;await assert.rejects(auditWithAI({id:'upstream-no-retry',scale,drawing:{...drawing,views:[view]},askAI:async()=>{failures++;throw Object.assign(Error('offline'),{code:'AI_UNAVAILABLE'});}}),/offline/);assert.equal(failures,1);
 calls=0;await assert.rejects(auditWithAI({id:'tampered-repair',scale,drawing:{...drawing,views:[view]},askAI:async(...args)=>{const r=await ask(...args);r.rows[0].sourceIds=[];return r;}}),/改变了来源映射/);
});

test('回填后的清单仍按原设计图元核对，人工数量与图纸不符时保留差异', () => {
 const confirmed = structuredClone(scale);
 confirmed.drawingLedgerId = master.id;
 confirmed.projectEquipment.id = 'confirmed-cost-revision';
 const audit = () => verifyBomMapping(confirmed, view, answer());
 const row = result => result.rows.find(r => r.id === 'cost-30');
 const same = audit();
 assert.equal(row(same).quantity, 6);
 assert.equal(same.projectEquipment.id, 'confirmed-cost-revision');
 confirmed.projectEquipment.entries.find(e => e.key === 'cost-30').quantity = 7;
 assert.equal(row(audit()).status, 'pending');
 confirmed.projectEquipment.entries.find(e => e.key === 'cost-30').quantity = 6;
 confirmed.drawingLedgerId = 'unrelated-design';
 assert.equal(row(audit()).status, 'pending');
});

test('单视图瞬时失败可重新读取；旧回执、取消和无效规格不能触发假核对',async()=>{
 const {auditWithAI}=await import('../server/membrane-bom-audit.mjs');
 const input={id:'same-view',scale,drawing:{...drawing,views:[view]}};
 const compact=()=>({rows:answer().rows.map(({reason,...r})=>r)});
 for (const cause of ['AI_TASK_TIMEOUT','AI_PROVIDER_FAILED','partial']) {
  const ids=[],logs=[];
  const response=await auditWithAI({...input,onReceipt:r=>logs.push(r.operation),askAI:async(id,prompt,schema,files,progress,effort,o)=>{
   ids.push(id);
   if(ids.length===1){if(cause!=='partial')throw Object.assign(Error('temporary'),{code:cause});await o.tools.execute('read_scale',{},'old');return compact();}
   await o.tools.execute('read_scale',{},'new-scale');await o.tools.execute('read_view',{},'new-view');return compact();
  }});
  assert.equal(ids.length,2);assert.notEqual(ids[0],ids[1]);
  assert.equal(response.views.length,1);assert.equal(logs.filter(s=>s==='bom_view_retry').length,1);
 }
 let attempts=0;
 await assert.rejects(auditWithAI({...input,askAI:async(id,prompt,schema,files,progress,effort,o)=>{
  await o.tools.execute(++attempts===1?'read_scale':'read_view',{},'partial');return compact();
 }}),e=>e.code==='BOM_READ_INCOMPLETE');
 assert.equal(attempts,2);
 let stopped=false;
 await assert.rejects(auditWithAI({...input,cancelled:()=>stopped,askAI:async()=>{stopped=true;throw Object.assign(Error('stopped'),{code:'AI_TASK_TIMEOUT'});}}),/stopped/);
});

test('仅同项目生成的单图精简证据，全部条目和图元仍可追溯，回读计数不变',async()=>{
 const {auditWithAI}=await import('../server/membrane-bom-audit.mjs');
 const calls=[];
 const askAI=async(_id,prompt,_schema,_images,_progress,_effort,o)=>{
  calls.push(o.evidenceScope);
  const read=async name=>JSON.parse((await o.tools.execute(name,{},name)).contentItems[0].text);
  const s=await read('read_scale'),v=await read('read_view');
  assert.deepEqual(s.rows.map(r=>r.id),scale.rows.map(r=>r.id));
  assert.deepEqual(v.components.map(c=>c.id),view.components.map(c=>c.id));
  if(o.evidenceScope){
   assert.match(prompt,/顶层ledgerId/);assert.equal(v.ledgerId,master.id);
   assert(!v.annotations&&!s.engineering);assert(v.components.some(c=>c.cores===4));
  }else assert.deepEqual(v.annotations,view.annotations);
  return {rows:answer().rows.map(({reason,...r})=>r)};
 };
 const audit=generated=>auditWithAI({id:'native-report',generated,scale,drawing:{...drawing,views:[view]},askAI});
 const plain=await audit(false),native=await audit(true);
 assert.deepEqual(calls,[undefined,'native-quantity']);
 assert.deepEqual(native.views,plain.views);
 assert.equal(native.views[0].rows.find(r=>r.id==='cost-29').quantity,24);
});
test('来源重建、异版、无归属图元、重复编号或多余实体保留原证据通道',async()=>{
 const {nativeQuantityEvidence:project}=await import('../server/membrane-native-quantity.mjs');
 for(const extra of [{externalDrawing:true},{drawingLedgerId:'other'},{projectEquipment:{...master,sourceBackfill:{}}},{projectEquipment:{...master,confirmedList:true}}])
  assert.equal(project({...scale,...extra},view,true),null);
 const part=view.components.find(c=>c.equipmentId&&c.tags?.[0]?.startsWith('S1'));
 for(const extra of [{...part,ledgerId:'other',id:'foreign'},{...part,equipmentId:'unknown',id:'unknown'},part,{id:'unmapped',block:'unknown'}])
  assert.equal(project(scale,{...view,components:[...view.components,extra]},true),null);
});
test('同图精简不免除读取、完整性或版本校验',async()=>{
 const {auditWithAI}=await import('../server/membrane-bom-audit.mjs');
 const run=mutate=>auditWithAI({id:'native-negative',generated:true,scale,drawing:{...drawing,views:[view]},askAI:async(_id,_p,_s,_i,_f,_e,o)=>{
  assert.equal(o.evidenceScope,'native-quantity');
  await o.tools.execute('read_scale',{},'s');
  if(mutate)await o.tools.execute('read_view',{},'v');
  const rows=answer().rows.map(({reason,...r})=>r);
  if(mutate)rows.pop();
  return {rows};
 }});
 await assert.rejects(run(false),/回执/);await assert.rejects(run(true),/完整/);
});
