import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import JSZip from'jszip';import ExcelJS from'exceljs';
import{knownPipeDesign,knownCableDesign,knownSelectionChecks,velocityAt,knownRuleBasis}from'../shared/membrane-known-rules.mjs';
import{buildProjectEquipment}from'../server/membrane-project-equipment.mjs';import{fillStepOneTemplate}from'../server/membrane-step-one-template.mjs';import{flowFormulaValue}from'../server/membrane-flow-formula.mjs';
const d=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-project-equipment.json',import.meta.url))),n=d.processRoutes.nodes[0];Object.assign(n.values,{C10:'180',C11:'8',C12:'70',concentrationFactor:'4',C15:'0',F7:'30',F11:'37'});Object.assign(n.review.values,{cores:'4',shells:'4',shellsA:'4',groupsA:'1',shellsB:'0',groupsB:'0',pump0Flow:'71.1',pump1Flow:'71.1',pump3Flow:'64',pump0Standby:'0',pump1Standby:'0',pump3Standby:'0'});
const v={...d.values,...n.values},r=n.review.values,l=buildProjectEquipment(d,n);
test('原表九路限速及18组真实尺寸可追溯；按上限选径不猜压力或套用清洗15LMH',()=>{assert.equal(knownRuleBasis.sizes.length,18);assert.deepEqual(knownRuleBasis.columns.map(x=>x.limit),[3,1.5,4,4,3,3,4,4,4]);const p=knownPipeDesign(v,r);assert.equal(p.rows.find(x=>x.column==='J').candidate.size,'DN100');assert.equal(p.rows.find(x=>x.column==='K').flow,15.75);assert.equal(p.rows.find(x=>x.column==='O').flow,71.1-15.75);assert.equal(p.rows.find(x=>x.column==='L').candidate.size,'DN80');for(const c of['P','Q','R'])assert.equal(p.rows.find(x=>x.column===c).flow,null);for(const c of['M','N'])assert.equal(p.rows.find(x=>x.column===c).candidate,null);assert.equal(velocityAt(null,100),null);assert.equal(velocityAt(71.1,0),null);});
test('两条设计依据独立、负流量不放行、多泵缺并联数不自行累加',()=>{const a=knownPipeDesign(v,{...r,designBasis:'浓缩倍率'}),b=knownPipeDesign(v,{...r,designBasis:'回收率'});assert.equal(a.rows.find(x=>x.column==='K').flow,16.875);assert.equal(b.rows.find(x=>x.column==='K').flow,15.75);const multi=knownPipeDesign(v,{...r,pump0Count:'2'});assert.equal(multi.rows.find(x=>x.column==='J').flow,null);const bad=knownPipeDesign(v,{...r,pump0Flow:'1'});assert.equal(bad.rows.find(x=>x.column==='O').status,'invalid');assert.equal(bad.rows.find(x=>x.column==='O').candidate,null);});
test('电缆按本项目真实设计回路计根，未确认备用/电压/站点不从模板补数',()=>{const c=knownCableDesign(l,r),q=id=>c.rows.find(x=>x.id===id);assert.equal(q('motor-power').quantity,3);assert.equal(q('vfd-control').quantity,6);assert.equal(q('vfd-control').model,'RVVP');assert.equal(q('sensor-24').quantity,null);assert.equal(c.mainFeeder.quantity,null);const unknown=knownCableDesign(l,{...r,pump0Standby:''});assert.equal(unknown.rows.find(x=>x.id==='motor-power').quantity,null);assert.equal(unknown.rows.find(x=>x.id==='vfd-control').quantity,null);});
test('已有准则的适用条件不变成厂家选型批准，未知电导率不放行',()=>{assert.equal(knownSelectionChecks(v,r).find(x=>x.id==='flowmeter-conductivity').status,'pending');assert.equal(knownSelectionChecks({...v,labConductivity:'4'},r).find(x=>x.id==='flowmeter-conductivity').status,'pending');assert.match(knownSelectionChecks(v,{...r,permeateConductivity:'4',permeateConductivitySource:'合成透析液测量记录rev1'}).find(x=>x.id==='flowmeter-conductivity').rule,/不采用/);assert.match(knownSelectionChecks(v,r).find(x=>x.id==='pressure-gauge-mount').rule,/径向/);});
test('原工作簿内流量/速度公式与规则联动，保留原五表和壁厚，清除未确认例值',async()=>{const template=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url)),out=await fillStepOneTemplate(template,d,'scale',{originalSheetsOnly:true}),w=new ExcelJS.Workbook();await w.xlsx.load(out.bytes);assert.equal(w.worksheets.length,5);const main=w.getWorksheet('规模计算表'),e=w.getWorksheet('电气功率表');for(const at of ['J71','K71','L71','O71'])assert.equal(flowFormulaValue(main,at),l.knownRules.pipes.rows.find(x=>x.column===at[0]).flow);assert.equal(main.getCell('J91').value,100);assert.equal(main.getCell('K91').value,65);assert.equal(main.getCell('M91').value,'—');for(const at of ['J93','P71','Q71','R71','J50'])assert.equal(flowFormulaValue(main,at),null,at);assert.equal(flowFormulaValue(main,'J81'),velocityAt(71.1,100));assert.match(main.getCell('J48').formula,/\*2/);assert.equal(flowFormulaValue(main,'J48'),16*37*45/1000*2);const text=JSON.stringify(e.model);assert.match(text,/变频回路控制电缆/);assert.match(text,/RVVP 4×0.75/);const a=await JSZip.loadAsync(template),b=await JSZip.loadAsync(out.bytes);assert((await a.file('xl/worksheets/sheet5.xml').async('nodebuffer')).equals(await b.file('xl/worksheets/sheet5.xml').async('nodebuffer')));});

import {identifyPump,pumpCandidates,pumpManual,interpolatePump} from '../server/membrane-pump-evidence.mjs';
test('泵手册十五系列完整型号与适用边界，后缀/转速/专有型不混用',()=>{
 assert.equal(new Set(pumpManual.models.map(m=>m.family)).size,15);assert.equal(pumpManual.models.length,296);assert.equal(new Set(pumpManual.models.map(m=>m.model)).size,296);
 for(const m of pumpManual.models){assert(m.motorRatedKw>0);assert.equal(m.points[0][0],0);assert(m.points.every(([q,h],i)=>Number.isFinite(h)&&h>0&&(i===0||q>m.points[i-1][0])));assert.equal(interpolatePump(m.points,0),null);assert.equal(interpolatePump(m.points,m.points.at(-1)[0]+.01),null);assert.equal(identifyPump('CDMF'+m.model).entry,m);}
 assert.equal(identifyPump('CDMF5-8').entry.motorRatedKw,1.1);assert.equal(identifyPump('CDMF3-28').entry.points[0][1],210);assert.equal(identifyPump('CDMF15-8').entry.points.at(-1)[1],59);assert.equal(identifyPump('CDMF20-8').entry.points[5][1],98);
 assert.equal(interpolatePump(identifyPump('CDMF32-4').entry.points,32),53);assert.equal(identifyPump('CDM32-8').rating,16);assert.equal(identifyPump('CDM32-9-2').rating,30);assert.equal(identifyPump('CDMF32-1').rating,30);
 assert.equal(identifyPump('CDM42-6-2').rating,16);assert.equal(identifyPump('CDM42-6').rating,25);assert.equal(identifyPump('CDMF42-10-2').rating,30);assert.equal(identifyPump('CDMF1-2').rating,null);assert.equal(identifyPump('CDMF1-2','腰型法兰').rating,16);assert.equal(identifyPump('CDMF1-2','法兰').rating,25);
 assert.equal(identifyPump('CDMF125-6').rating,40);assert.equal(identifyPump('CDM125-6').state,'manual-missing');assert.equal(identifyPump('CDM155-5-2').state,'manual-missing');assert.equal(identifyPump('CDMF185-5-2A-3B').entry.points[6][1],161.5);assert.equal(identifyPump('CDMF185-5-2A-3B').rpm,2980);assert.equal(identifyPump('CDMF215-6-5A-B').state,'recognized');assert.equal(identifyPump('CDMF215-6-5A-X').state,'manual-missing');assert.equal(pumpCandidates(331,10).length,0);
});

test('清洗回罐设计通量仅在规定项目范围使用，实测流量优先',()=>{
 const project={...v,C9:'停机 CIP',C25:'需要',F14:'25',labMaterial:'纯水'};
 const review={...r,selectionApplication:'水处理',cipFlow:'40',shells:'4',cores:'4'};
 const flow=(params,state,type='卷式纳滤')=>knownPipeDesign(params,state,type).rows.find(d=>d.column==='Q').flow;
 const area=4*4*Number(project.F11);
 assert.equal(flow(project,review),5*area/1000);
 assert.equal(flow({...project,F14:'63'},review),15*area/1000);
 assert.equal(flow({...project,labMaterial:'工业清液'},review),null);
 assert.equal(flow(project,{...review,selectionApplication:'工业物料'}),null);
 assert.equal(flow(project,review,'陶瓷超滤'),null);
 assert.equal(flow({...project,F14:'63',C25:'不需要'},review),null);
 assert.equal(flow(project,{...review,cipWaterFlux:'9'}),9*area/1000);
 assert.equal(flow(project,{...review,cipPermeateFlow:'3'}),3);
});
test('真实原表按清洗回罐通量生成两路结果，泵前口径可按厂家接口表回填',async()=>{
 const template=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url));
 for(const [pressure,material,application,expectedFlux] of [['63','工业料液','工业物料',15],['25','中水','水处理',5],['25','工业清液','工业物料',null]]){
  const draft=structuredClone(d),node=draft.processRoutes.nodes[0];
  node.type='卷式纳滤';Object.assign(node.values,{F14:pressure,C25:'需要',C9:'停机 CIP'});
  draft.values.labMaterial=material;
  Object.assign(node.review.values,{cipFlow:'40',pump0Model:'CDMF65-1-1',pump0Connection:'法兰',selectionApplication:application});
  const {bytes,projectEquipment}=await fillStepOneTemplate(template,draft,'scale',{originalSheetsOnly:true});
  const wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes);
  const sheet=wb.getWorksheet('规模计算表');
  assert.equal(wb.worksheets.length,5);assert.equal(sheet.getCell('J93').value,100);
  if(expectedFlux===null){assert.equal(sheet.getCell('Q91').value,'缺清洗分流量');continue;}
  const design=projectEquipment.knownRules.pipes;
  assert.equal(design.returnFlux,expectedFlux);
  const q=flowFormulaValue(sheet,'Q71');assert.equal(q,design.rows.find(r=>r.column==='Q').flow);
  assert.equal(flowFormulaValue(sheet,'R71'),40-q);
  for(const col of ['Q','R'])assert.equal('DN'+sheet.getCell(col+'91').value,design.rows.find(r=>r.column===col).candidate.size);
 }
});

test('规模表J93独列泵前，输料阀口径及压力取同一输料侧；同侧冲突继续待确认',async()=>{
 const {writeHydraulicDesign}=await import('../server/membrane-hydraulic-sheet.mjs');
 const line=(link,size,pressure)=>({link,size,pressure,eligible:true,graphPresent:true,productionClass:'J'});
 const suction=line('suction__feedPump','DN125','PN16'),feed=line('feed-pump','DN100','PN25');
 for(const [pipes,expected] of [
  [[suction,feed],[100,25,125]],
  [[feed],[100,25,'缺泵入口尺寸']],
  [[suction,feed,line('booster-in','DN150','PN40')],['待确认','缺该段耐压',125]]
 ]){
  const cells=new Map(),ledger={piping:{pipes},entries:[],knownRules:{pipes:{rows:[{column:'J',status:'reference',options:[]}]}}};
  await writeHydraulicDesign(ledger,{},async(addr,value)=>cells.set(addr,value));
  assert.deepEqual(['J91','J92','J93'].map(k=>cells.get(k)),expected);
 }
});
