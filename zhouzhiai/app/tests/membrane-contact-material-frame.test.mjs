import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {buildProjectEquipment} from '../server/membrane-project-equipment.mjs';
import {partSpecification} from '../server/membrane-actual-bom.mjs';
import {fillStepOneTemplate} from '../server/membrane-step-one-template.mjs';
import {readProjectPackage} from '../server/membrane-ledger-package.mjs';
import {flowFormulaValue} from '../server/membrane-flow-formula.mjs';
import JSZip from 'jszip';import ExcelJS from 'exceljs';
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/auto-pipe-120m3.json',import.meta.url)));
const build=d=>buildProjectEquipment(d,d.processRoutes.nodes[0]);
const byPart=(ledger,id)=>ledger.entries.find(e=>e.partIds.includes(id));
test('透析回清洗罐按本支路清洗流量选径，清洗供液与排放分别按实际依据填规格和接液材质',async()=>{
 const draft=structuredClone(fixture),node=draft.processRoutes.nodes[0],review=node.review.values;
 let ledger=build(draft);
 assert.match(byPart(ledger,'perCip').model,/气动开关阀.*管径\/承压待确认/);
 assert.doesNotMatch(byPart(ledger,'perCip').model,/DN\d/);
 Object.assign(review,{cipFlow:'70',cipPermeateFlow:'40',sel_cipPipeMaterial:'2205'});
 ledger=build(draft);
 assert(!ledger.piping.pipes.some(p=>p.link==='perSelector__perCip'));
 assert(!ledger.piping.pipes.some(p=>p.link==='retSelector__retCip'));
 assert.match(byPart(ledger,'perCip').model,/承压待确认/);
 assert.match(byPart(ledger,'perCip').model,/DN65/);
 assert.doesNotMatch(byPart(ledger,'perCip').model,/管径[^；]*待确认/);
 const rated=(id,link,pressure)=>({id,link,pressure,material:'316L',owner:'我方',source:'本支路设计压力等级已确认'});
 review.pipeDetails=JSON.stringify({pipes:[
  rated('P-per','perSelector__perCip','PN25'),rated('P-ret','retSelector__retCip','PN40'),
 ],interfaces:[]});
 ledger=build(draft);
 const per=ledger.piping.pipes.find(p=>p.id==='P-per'),ret=ledger.piping.pipes.find(p=>p.id==='P-ret');
 assert.equal(per.dutyReview.cip.category,'Q');
 assert.equal(per.dutyReview.cip.flow,40);
 assert.equal(per.dutyReview.cip.status,'reference');
 assert.equal(per.dutyReview.production.status,'inactive');
 assert.equal(ret.dutyReview.cip.category,'R');
 assert.equal(ret.dutyReview.cip.flow,30);
 assert.equal(ret.dutyReview.cip.status,'reference');
 assert.equal(ret.dutyReview.production.status,'inactive');
 assert.notEqual(per.size,ledger.piping.pipes.find(p=>p.link==='perSelector__perProduct')?.size);
 assert(byPart(ledger,'perCip').model.includes(per.size+'；承压要求PN25'));
 assert(byPart(ledger,'retCip').model.includes(ret.size+'；承压要求PN40'));
 assert(ledger.piping.inputs.pipes.filter(p=>p.id==='P-per'||p.id==='P-ret').every(p=>!p.size));
 assert.equal(ledger.piping.pipes.find(p=>p.id==='P-ret').quantity,null);
 assert(!ledger.piping.pipes.some(p=>p.link==='cip-in'),'缺本清洗供液段承压，且2205无对应壁厚依据');
 for(const id of ['cipSelect','cipDrain','cipY'])assert.equal(byPart(ledger,id).material,'2205',id);
 for(const id of ['cipTank','cipLevel'])assert.equal(byPart(ledger,id).material,'',id);

 // Separate drain piping can specify a different material and pressure.
 review.pipeDetails=JSON.stringify({pipes:[{id:'P-drain',link:'drain-out',size:'DN40',pressure:'PN16',material:'316L',owner:'我方',source:'项目确认排放接口图'}],interfaces:[]});
 ledger=build(draft);
 assert.equal(byPart(ledger,'cipDrain').material,'316L');
 assert.match(byPart(ledger,'cipDrain').model,/DN40.*PN16.*非对夹式/);
 assert.equal(byPart(ledger,'cipSelect').material,'2205');
 const bytes=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url));
 const output=await fillStepOneTemplate(bytes,draft,'scale',{originalSheetsOnly:true});
 const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(output.bytes);
 assert.equal(workbook.worksheets.length,5);
 const exported=await readProjectPackage(await JSZip.loadAsync(output.bytes));
 assert.equal(byPart(exported,'cipDrain').material,'316L');
 assert.match(byPart(exported,'cipDrain').model,/DN40.*PN16.*非对夹式/);
});
test('selected module pipe materials reach valves, wetted instruments and filters even without detailed adjacent pipe records',()=>{
 const d=structuredClone(fixture),l=build(d);
 for(const id of ['feedSelect','feedPI','filterPI','bag0','bag0Vent','memInPI','memOutPI','memTT','retCV','retFeed','retCip','retDischarge','perCheck','perProduct','perCip','perFIT']){
  const e=l.entries.find(e=>e.partIds.includes(id));assert(e,id);assert.equal(e.material,'316L',id);assert.match(e.materialScope,/接液/);assert.ok(e.specSources.some(s=>s.scope==='接液材质要求'),id);
 }
 for(const id of ['cipY','cipSelect']){
  const entry=byPart(l,id);
  assert.equal(entry.material,'316L',id);
  assert.match(entry.model,/清洗介质相容性待确认/);
  assert(entry.specSources.some(s=>s.reference&&s.link==='feed-pump'));
 }
 for(const id of ['cipDrain','cipLevel'])assert.equal(byPart(l,id).material,'',id);
 assert.equal(l.entries.find(e=>e.name==='膜壳').material,'FRP');assert.equal(l.entries.find(e=>e.name==='变频器').material,'');
});
test('supply, high pressure and permeate material selections remain independent per process node',()=>{
 const d=structuredClone(fixture),n=d.processRoutes.nodes[0];Object.assign(n.values,{F23:'304',F24:'316L',F25:'其他'});n.notes={...n.notes,F25:'2205'};
 const l=build(d),mat=id=>l.entries.find(e=>e.partIds.includes(id)).material;
 assert.equal(mat('feedPI'),'304');assert.equal(mat('memInPI'),'316L');assert.equal(mat('perFIT'),'2205');assert.equal(mat('retCV'),'');assert.ok(l.entries.find(e=>e.partIds.includes('retCV')).specIssues.some(i=>/分区要求不同/.test(i)));
 const otherDraft=structuredClone(d),other=otherDraft.processRoutes.nodes[0];other.values={...n.values,F23:'316'};assert.equal(buildProjectEquipment(otherDraft,other).entries.find(e=>e.partIds.includes('feedPI')).material,'316');assert.equal(build(d).entries.find(e=>e.partIds.includes('feedPI')).material,'304');
});
test('unknown, URS and ambiguous duplex material requests stay pending without inheriting the template',()=>{
 for(const F23 of ['','按URS材质要求','根据水质确定材质','双相钢','2205/2507']){const d=structuredClone(fixture);d.processRoutes.nodes[0].values.F23=F23;const e=build(d).entries.find(e=>e.partIds.includes('feedPI'));assert.equal(e.material,'',F23);assert.ok(e.materialIssues.some(i=>/接液材质/.test(i)));}
});
test('explicit component material is preserved and conflicts with pipe requirement are recorded',()=>{
 const part={id:'pi',type:'PIT'},graph={nodes:[{...part,kind:'instrument'}],connections:[{from:'v',to:'pi',measurement:true}]},pipe={id:'P',source:'本项目明确管路输入',owner:'我方',material:'316L',size:'DN100',pressure:'PN25',linkInfo:{from:'v',to:'out'}};
 const e=partSpecification(part,{material:'304'},graph,{pipes:[pipe]});assert.equal(e.material,'304');assert.ok(e.specIssues.some(i=>/材质.*不同/.test(i)));assert(!e.model.includes('DN100'));
 const inherited=partSpecification(part,{},graph,{pipes:[pipe]});assert.equal(inherited.material,'316L');assert.match(inherited.materialScope,/不包含仪表外壳/);
 const conflict=partSpecification(part,{},graph,{pipes:[pipe,{...pipe,id:'P2',material:'2205'}]});assert.equal(conflict.material,'');assert.ok(conflict.specIssues.some(i=>/分区要求不同/.test(i)));
});
test('structural frame follows the module device count with no fabricated tag or material',()=>{
 const d=structuredClone(fixture),l=build(d),frames=l.entries.filter(e=>e.name==='框架');assert.equal(frames.length,1);const frame=frames[0];assert.equal(frame.section,'内循环与膜组模块');assert.equal(frame.unit,'套');assert.equal(frame.material,'');assert.equal(frame.quantity,1);assert.deepEqual(frame.partIds,[]);assert.deepEqual(frame.tags,[]);assert.equal(frame.referenceMaterial,null);assert.equal(frame.quantitySource.key,'deviceCount');assert(!l.parts.some(p=>/frame/i.test(p.id)));
 const n=d.processRoutes.nodes[0];Object.assign(n.review.values,{bom37State:'配置',bom37Count:'2',bom37Material:'304',bom37Model:'按确认结构图rev2',bom37Source:'结构拆分图rev2'});const specified=build(d).entries.find(e=>e.name==='框架');assert.equal(specified.material,'304');assert.equal(specified.model,'按确认结构图rev2');assert.equal(specified.inputDeclaration.quantity,2);assert.equal(specified.quantity,1);
 Object.assign(n.review.values,{bom37State:'不配置',bom37Source:'本项目共用既有机架，供货范围rev3'});assert(!build(d).entries.some(e=>e.name==='框架'));
});
test('piping, frame and control system follow this module deviceCount exactly once, including original cost-sheet formulas',async()=>{
 for(const count of ['1','3']){const d=structuredClone(fixture),node=d.processRoutes.nodes[0];node.values.deviceCount=count;const ledger=build(d);assert.equal(ledger.moduleDeviceCount,Number(count));for(const name of ['管路','框架','控制系统']){const entries=ledger.entries.filter(e=>e.name===name);assert(entries.length,name);for(const e of entries){assert.equal(e.quantity,Number(count),name);assert.equal(e.quantityMode,'module-device-count');assert.equal(e.quantitySource.key,'deviceCount');assert.equal(e.configuration,'design');}}
 const source=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url)),out=await fillStepOneTemplate(source,d,'scale',{originalSheetsOnly:true}),z=await JSZip.loadAsync(out.bytes),stored=await readProjectPackage(z),wb=new ExcelJS.Workbook();await wb.xlsx.load(out.bytes);assert.equal(wb.worksheets.length,5);for(const e of stored.entries.filter(e=>e.quantityMode==='module-device-count')){const cell='D'+e.row;assert.match(wb.getWorksheet('成本核算表').getCell(cell).formula,/规模计算表.*F34/);assert.equal(flowFormulaValue(wb.getWorksheet('成本核算表'),cell),Number(count));}}
 const d=structuredClone(fixture);for(const count of ['','0','1.5']){d.processRoutes.nodes[0].values.deviceCount=count;const l=build(d);for(const e of l.entries.filter(e=>e.quantityMode==='module-device-count'))assert.equal(e.quantity,null);}
});
