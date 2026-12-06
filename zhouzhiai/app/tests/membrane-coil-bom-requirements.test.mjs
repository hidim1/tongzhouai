import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildProjectEquipment} from '../server/membrane-project-equipment.mjs';

import {partSpecification} from '../server/membrane-actual-bom.mjs';
import {pipingLedger} from '../server/membrane-piping.mjs';
import {addCoilRequirements} from '../server/membrane-coil-bom-requirements.mjs';

test('透析侧保留水力选径，壁厚试算等级不写成止回阀或 CAD 的确定耐压，明确分段等级正常保留',()=>{
 const link='perHeader__perCheck';
 const graph={nodes:[],connections:[{from:'perHeader',to:'perCheck'}]};
 for(const [source,pressure,known] of [['自动参考选径；模块设计上限','PN63',false],['本模块案例选径；试算','PN40',false],['项目管线表 rev2','PN16',true]]){
  const pipe={id:'P1',link,size:'DN100',pressure,material:'316L',source,owner:'我方'};
  const {detail,parts}=pipingLedger({pipeDetails:JSON.stringify({version:1,pipes:[pipe],interfaces:[]})},graph);
  const meta=parts.find(p=>p.type==='PP').metadata;
  assert.equal(meta.DN,'DN100');
  assert.equal(meta.PN,known?pressure:'');
  assert.equal(Boolean(meta.WALL),known);
  assert.equal(detail.pipes[0].pressure,pressure);
  if(!known)assert.ok(meta.BASIS.includes(pressure));
  const valve=partSpecification({id:'perCheck',type:'VR'},{name:'止回阀',model:''},graph,detail);
  const fallback={key:'cost-47',model:'',quantity:null};
  addCoilRequirements([fallback],{C9:'停机 CIP'},{},detail);
  for(const row of [valve,fallback]){
   assert.match(row.costSpec,/DN100/);
   assert.equal(row.costSpec.includes(pressure),known);
   assert.equal(row.costSpec.includes('承压待确认'),!known);
  }
 }
});

import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {normalizeStepOne} from '../shared/membrane-step-one.mjs';
import {projectDocumentFingerprint} from '../server/membrane-project-document-version.mjs';
import {projectDocumentIsCurrent,currentScaleDocument} from '../server/membrane-project-drawing.mjs';

test('透析分区更新只保留当前采用的同一对文件，参数变化、未采用和原件损坏均不能复用',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zone-pair-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const hash=b=>createHash('sha256').update(b).digest('hex');
 const raw=JSON.parse(fs.readFileSync(fixture));
 raw.processRoutes.nodes[0].review.values.pipeDetails=JSON.stringify({version:1,pipes:[
  {id:'P1',link:'perHeader__perCheck',size:'DN50',pressure:'PN40',material:'316L',source:'本模块案例选径；按流速试算',owner:'我方'}
 ],interfaces:[]});
 const draft=normalizeStepOne(raw),node=draft.processRoutes.nodes[0],compat={};
 const ledger=buildProjectEquipment(draft,node,null,null,compat);
 assert.ok(compat.previousId&&compat.previousId!==ledger.id);
 const templateHash=hash(fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url)));
 const fingerprint=projectDocumentFingerprint({kind:'scale',draft,templateHash,nodeId:node.id,ledger:{...ledger,id:compat.previousId}});
 const doc=id=>{const file=path.join(dir,id);fs.writeFileSync(file,id);return {id,path:file,sha256:hash(id),kind:'scale',nodeId:node.id,fingerprint};};
 const root=doc('root'),accepted=doc('accepted'),other=doc('other');
 accepted.costWriteback={listHash:'confirmed',rootScaleSha256:root.sha256};
 const p={stepOne:{draft,revision:3},stepOneFiles:{exports:[root,accepted,other],activeScaleDocumentId:accepted.id}};
 assert.equal(currentScaleDocument(p)?.id,accepted.id);
 assert.equal(projectDocumentIsCurrent(p,root),true);
 assert.equal(projectDocumentIsCurrent(p,other),false);
 const changed=structuredClone(p);changed.stepOne.draft.processRoutes.nodes[0].values.F14='39';
 assert.equal(projectDocumentIsCurrent(changed,accepted),false);
 p.stepOneFiles.activeScaleDocumentId=root.id;
 assert.equal(projectDocumentIsCurrent(p,root),false);
 p.stepOneFiles.activeScaleDocumentId=accepted.id;
 fs.appendFileSync(root.path,'changed');
 assert.equal(projectDocumentIsCurrent(p,accepted),false);
});

const fixture=new URL('./fixtures/membrane-project-equipment.json',import.meta.url);
function project(update=()=>{}){
 const draft=JSON.parse(fs.readFileSync(fixture));
 const node=draft.processRoutes.nodes[0];
 node.values.processRequirement='常规';
 update(node,draft);
 return buildProjectEquipment(draft,node);
}
test('无图时独立清洗泵和第二排列按项目列项，运行与备用分开，零台不列为供货',()=>{
 const ledger=project(node=>{
  node.values.C24='需要';
  Object.assign(node.review.values,{groupsA:'0',groupsB:'2',pump3Power:'7.5',pump4Power:'11',pump4Standby:'1',
   pump5Count:'1',pump5Flow:'60',pump5Head:'30',pump5Power:'',pump5Material:'316L',pump5Brand:'测试品牌',
   pump6Count:'0',pump7Count:'1',pump7Name:'酸计量泵',pump7Flow:'2',pump7Material:'PVC'});
 });
 const pump=i=>ledger.entries.find(e=>e.pumpIndex===i);
 assert(!ledger.entries.some(e=>e.legacyRow===27));
 assert.equal(pump(4).quantity,3);assert.equal(pump(4).section,'内循环与膜组模块');
 assert.equal(pump(5).section,'清洗模块');assert.equal(pump(5).quantity,1);
 assert.equal(pump(5).material,'316L');assert.equal(pump(5).brand,'测试品牌');
 assert.equal(pump(5).pumpDuty.head,30);assert.equal(pump(5).power,null);
 assert.deepEqual(pump(5).tags,[]);assert.equal(pump(6),undefined);
 assert.equal(pump(7).section,'加药模块');assert.equal(pump(7).pumpDuty.flowUnit,'L/h');
});
test('独立清洗泵缺数量或与选择冲突时不猜台数，不把共用泵重复计列',()=>{
 for(const [option,count,expected] of [['需要','',null],['需要','0',null],['不需要','1',null],['不需要','0',undefined]]){
  const ledger=project(node=>{node.values.C24=option;node.review.values.pump5Count=count;});
  assert.equal(ledger.entries.find(e=>e.pumpIndex===5)?.quantity,expected);
 }
});

test('按实际独立清洗泵回写原五表，成本含明确备用，电气区分运行和备用，不把模板材质当选定',async()=>{
 const {fillStepOneTemplate}=await import('../server/membrane-step-one-template.mjs');
 const {analyzeStepOneFile}=await import('../server/membrane-step-one-files.mjs');
 const {default:ExcelJS}=await import('exceljs');
 const raw=JSON.parse(fs.readFileSync(fixture)),node=raw.processRoutes.nodes[0];
 node.values.processRequirement='常规';node.values.C24='需要';
 Object.assign(node.review.values,{pump5Count:'1',pump5Standby:'1',pump5Flow:'60',pump5Head:'30',pump5Power:'5.5',pump5Material:'316L',pump5Brand:'测试品牌',pump6Count:'0',pump7Count:'0',pump8Count:'0'});
 const template=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url));
 const {bytes}=await fillStepOneTemplate(template,raw,'scale',{originalSheetsOnly:true});
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes);
 assert.equal(wb.worksheets.length,5);
 const scale=wb.getWorksheet('规模计算表');
 assert.equal(scale.getCell('N59').text,'316L');assert.equal(scale.getCell('N60').text,'304');
 const matches=(sheet,col,name)=>{const rows=[];wb.getWorksheet(sheet).eachRow(r=>{if(r.getCell(col).text===name)rows.push(r)});assert.equal(rows.length,1,name);return rows[0]};
 const cost=matches('成本核算表',1,'清洗泵');
 assert.match(cost.getCell(2).text,/5\.5\s*kW/);assert.equal(cost.getCell(3).text,'316L');assert.equal(cost.getCell(4).text,'2');
 const electric=matches('电气功率表',2,'清洗泵');
 assert.deepEqual([3,4,5].map(c=>electric.getCell(c).text),['5.5','1','1']);
 assert.ok(electric.getCell(6).formula.includes('E'+electric.number));
 const readback=await analyzeStepOneFile(bytes,'scale');
 assert(readback.records.some(x=>x.valid&&x.key==='pump5Material'&&x.value==='316L'));
 assert(!readback.records.some(x=>x.valid&&/^pump[6-8]Material$/.test(x.key)));
});


test('明确选用与模板相同的辅泵材质仍保留，外部表和人工改写的单元格按实读取',async()=>{
 const {fillStepOneTemplate}=await import('../server/membrane-step-one-template.mjs');
 const {analyzeStepOneFile}=await import('../server/membrane-step-one-files.mjs');
 const {default:JSZip}=await import('jszip');
 const raw=JSON.parse(fs.readFileSync(fixture)),node=raw.processRoutes.nodes[0];
 node.values.processRequirement='常规';node.values.C24='需要';
 Object.assign(node.review.values,{pump5Count:'1',pump5Material:'304',pump7Material:'PVC'});
 const template=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url));
 const {bytes}=await fillStepOneTemplate(template,raw,'scale',{originalSheetsOnly:true});
 const material=async b=>Object.fromEntries((await analyzeStepOneFile(b,'scale')).records.filter(r=>r.valid&&/^pump[5-8]Material$/.test(r.key)).map(r=>[r.key,r.value]));
 assert.deepEqual(await material(bytes),{pump5Material:'304',pump7Material:'PVC'});
 const z=await JSZip.loadAsync(bytes),path='xl/worksheets/sheet1.xml';
 const xml=await z.file(path).async('string');
 const changed=xml.replace(/<c\b(?=[^>]*\br="N60")[^>]*>[\s\S]*?<\/c>/,'<c r="N60" t="inlineStr"><is><t>316L</t></is></c>');
 assert.notEqual(changed,xml);z.file(path,changed);
 assert.equal((await material(await z.generateAsync({type:'nodebuffer'}))).pump6Material,'316L');
 const external=await material(template);assert.equal(external.pump5Material,'304');assert.equal(external.pump8Material,'PVC');
});

const find=(ledger,key)=>ledger.entries.find(e=>e.key===key);

test('高压泵前止回保护独立列入增压模块，不从泵数、透析止回或整机压力推定规格和数量',()=>{
 for(const [pressure,choice,type] of [['40','是','卷式纳滤'],['','否','卷式反渗透'],['40.1','否','卷式纳滤'],['63','是','卷式反渗透'],['120','','卷式纳滤']]){
  const ledger=project(node=>{
   node.type=type;node.values.F14=pressure;node.values.C9='停机 CIP';
   Object.assign(node.review.values,{sel_highPressureCheck:choice,pump1Count:'2'});
  });
  const valves=ledger.entries.filter(e=>e.name==='高压泵前止回阀');
  assert.equal(valves.length,Number(Number(pressure)>40));
  if(!valves.length)continue;
  const [valve]=valves;
  assert.equal(valve.section,'增压模块');
  assert.equal(valve.costSpec,'按设计');
  assert.equal(valve.material,'');
  assert.equal(valve.quantity,null);
  assert.deepEqual(valve.tags,[]);
  assert.equal(valve.model.includes('冲突'),choice==='否');
  assert.match(valve.gapReview.reason,/第37页第13条/);
  assert.match(find(ledger,'cost-47').name,/透析总管止回阀/);
 }
});

test('工艺要求在没有已确认流程图时保留，独立数量及位号待确认，模块管路不重复',()=>{
 const ledger=project();
 assert.equal(ledger.profile,'unconfirmed');
 for(const key of ['cost-11','cost-47','cost-48','extra-cipY']){
  const row=find(ledger,key);
  assert.ok(row.requirementBasis,key);
  assert.equal(row.quantity,null,key);
  assert.deepEqual(row.tags,[],key);
  assert.equal(row.gapReview.reason,row.requirementBasis);
 }
 assert.match(find(ledger,'cost-47').name,/透析总管止回阀/);
 assert.equal(find(ledger,'cost-47').material,'UPVC');
 assert.equal(find(ledger,'extra-cipY').material,'');
 const pipes=ledger.entries.filter(e=>e.name==='管路');
 assert.equal(pipes.length,new Set(pipes.map(e=>e.moduleCode)).size);
 assert.ok(pipes.some(e=>e.moduleCode==='8'));
});

test('保留原始人工声明；有图的真实图元不会叠加一份设计占位',()=>{
 const ledger=project(node=>Object.assign(node.review.values,{bom11State:'配置',bom11Count:'2',bom11Model:'多袋式',bom11Material:'316L'}));
 const row=find(ledger,'cost-11');
 assert.match(row.model,/多袋式/);
 assert.equal(row.inputDeclaration.quantity,2);
 assert.equal(row.quantity,null);
 const original=JSON.parse(fs.readFileSync(fixture)),withDrawing=buildProjectEquipment(original,original.processRoutes.nodes[0]);
 assert.notEqual(withDrawing.profile,'unconfirmed');
 for(const key of ['cost-47','cost-48','extra-cipY']){
  const rows=withDrawing.entries.filter(e=>e.key===key);
  assert.equal(rows.length,1);
  assert.equal(rows[0].quantity,rows[0].partIds.length);
  assert.equal(rows[0].requirementBasis,undefined);
 }
});

test('在线清洗按各组出口核对；有来源的低电导信息仅用于排除不合适仪表',()=>{
 const ledger=project((node,draft)=>{
  node.values.C9='不停机 CIP';
  Object.assign(node.review.values,{permeateConductivity:'2',permeateConductivitySource:'实测记录'});
 });
 assert.match(find(ledger,'cost-47').name,/各组透析出口/);
 assert.match(find(ledger,'cost-47').model,/无弹簧/);
 assert.match(find(ledger,'cost-48').model,/排除电磁型/);
 assert.equal(find(ledger,'cost-48').quantity,null);
});

test('有图清单保留已选且无图元的内循环隔断阀，位号和数量待确认',()=>{
 const draft=JSON.parse(fs.readFileSync(fixture));
 draft.values.F40='需要';
 const ledger=buildProjectEquipment(draft,draft.processRoutes.nodes[0]);
 assert.notEqual(ledger.profile,'unconfirmed');
 const valves=ledger.entries.filter(e=>e.name==='内循环隔断阀');
 assert.equal(valves.length,1);
 assert.deepEqual(valves[0].tags,[]);
 assert.equal(valves[0].quantity,null);
 assert.equal(valves[0].quantityMode,'declared-design');
});

test('低电导透析排除条件随实际测点进入图纸规格与成本表，读回否定表述不当作选用',()=>{
 for(const [value,basis,choice,forbidden,status] of [
  ['4.9','透析测量记录','',true,'recommendation'],['4.9','透析测量记录','排除电磁型',true,'recommendation'],
  ['4.9','透析测量记录','电磁流量计',true,'conflict'],['4.9','透析测量记录','不采用电磁型；另选电磁式',true,'conflict'],
  ['5','透析测量记录','电磁流量计',false,'pass'],['4.9','','',false,'pending']]){
  const b=project(n=>Object.assign(n.review.values,{permeateConductivity:value,permeateConductivitySource:basis,bom48Model:choice}));
  const rule=b.selectionReview.checks.find(c=>c.id==='flowmeter-type'),m=b.entries.find(c=>c.key==='cost-48');
  assert.equal(rule.status,status,choice);
  assert.equal(/排除电磁型|禁用电磁型/.test(m.costSpec),forbidden,choice);
  assert.equal(/排除电磁型|禁用电磁型/.test(m.model),forbidden,choice);
  if(status==='conflict')assert(m.costSpec.includes('冲突'));
 }
});
