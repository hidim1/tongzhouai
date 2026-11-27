import test from 'node:test';
import assert from 'node:assert/strict';
import {accessoryCostSpec as spec} from '../server/membrane-accessory-cost-spec.mjs';
test('原成本表格式按项目口径与等级填写，保留英制、螺纹和设计等级',()=>{
 assert.equal(spec({type:'VB',size:'DN80',pressure:'PN16'}),'DN80，PN16');
 assert.equal(spec({type:'VC',pressure:'PN25',reference:true}),'按设计，PN25');
 assert.equal(spec({type:'VS',declared:'G1/4"'}),'G1/4"');
 assert.equal(spec({type:'VE'}),'按设计（待确认）');
 assert.equal(spec({type:'FIT',pressure:'PN16'}),'按设计，PN16');
 assert.equal(spec({type:'VR',declared:'DN40',size:'DN50',conflict:true}),'DN40，DN50，接口或等级待核');
});
test('仪表量程按本测点填写，参考等级或计算压力不能充当测量范围',()=>{
 assert.equal(spec({type:'PIT',pressure:'PN25'}),'量程待确认，管段耐压PN25');
 assert.equal(spec({type:'PIT',declared:'0–1.6 MPa'}),'0-1.6MPa');
 assert.equal(spec({type:'PI',candidate:'0–2.5 MPa'}),'0-2.5MPa（候选）');
 assert.equal(spec({type:'PIT',declared:'PN25'}),'PN25，量程待确认');
 assert.equal(spec({type:'PI',declared:'耐压0-4MPa'}),'耐压0-4MPa，量程待确认');
 assert.equal(spec({type:'PI',range:'0-100℃'}),'量程待确认');
 assert.equal(spec({type:'TIT',range:'-20–80 °C'}),'-20-80℃');
 assert.equal(spec({type:'LIT',declared:'LT-X',range:'0-2 m'}),'LT-X，0-2m');
 assert.equal(spec({type:'PK'}),undefined);
});

test('已上传图纸的量程属性、英制连接和额定压力也使用同一格式',async()=>{
 const {sourceComponentSpec}=await import('../server/membrane-source-backfill-ledger.mjs');
 function render(tag,attributes){
  const part={id:'s1',tags:[tag],technicalAttributes:Object.entries(attributes).map(([key,value])=>({key,value}))};
  return sourceComponentSpec(part,{bounds:[0,0,100,100],components:[part]},{}).costSpec;
 }
 assert.equal(render('S1PI3001',{RANGE:'0–1.6 MPa',PN:'25'}),'0-1.6MPa，图示耐压PN25');
 assert.equal(render('S1PI3001',{PN:'25'}),'量程待确认，图示耐压PN25');
 assert.equal(render('S1VR8101',{DN:'50',PN:'16'}),'DN50，PN16');
});

test('回罐阀的图纸标注区分计算出的管径和缺失的承压依据',async()=>{
 const {partSpecification}=await import('../server/membrane-actual-bom.mjs');
 const part={id:'perCip',type:'VP'};
 const graph={controlMode:'触摸屏全自动',nodes:[{...part,kind:'valve'}],connections:[]};
 const pipe={column:'Q',status:'reference',candidate:{size:'DN25',innerDiameter:26}};
 const render=rows=>partSpecification(part,{model:'',material:''},graph,{pipes:[]},{},null,rows);
 const selected=render([pipe]);
 assert.match(selected.model,/DN25/);
 assert.match(selected.model,/承压待确认/);
 assert.doesNotMatch(selected.model,/管径[^；]*待确认/);
 assert.deepEqual(selected.specIssues.filter(s=>s.includes('该支路')),['缺少该支路的承压依据']);
 const unknown=render([{column:'Q',status:'pending'}]);
 assert.match(unknown.model,/管径\/承压待确认/);
 assert.doesNotMatch(unknown.model,/DN25/);
});

test('调节阀的选型压力和结构说明保留计算书口径，已填接口规格优先',async()=>{
 const {partSpecification}=await import('../server/membrane-actual-bom.mjs');
 const part={id:'retCV',type:'VC'};
 const graph={controlMode:'触摸屏全自动',nodes:[{...part,kind:'valve'}],connections:[]};
 const rows=[
  {column:'O',status:'reference',flow:57.5,candidate:{size:'DN100',innerDiameter:100,sourceRef:'规模计算表!J81'}},
  {column:'R',status:'reference',candidate:{size:'DN65',innerDiameter:65,sourceRef:'规模计算表!J79'}}
 ];
 const input='本阀选型压力25bar；单级比例调节阀';
 const render=model=>partSpecification(part,{name:'电动比例调节阀',model},graph,{pipes:[]},{},null,rows);
 const derived=render(input);
 assert.match(derived.costSpec,/DN100/);
 assert.match(derived.model,/实际通径待确认/);
 assert.ok(derived.specSources.some(item=>item.source==='规模计算表!J81'));
 for(const connection of ['DN80','G1/2"']){
  const entered=render(input+'；'+connection);
  assert.ok(entered.costSpec.includes(connection));
  assert.doesNotMatch(entered.costSpec,/DN100/);
 }
});

test('保安过滤器的排气阀仅继承本过滤器压区，不继承主管口径', async()=>{
 const {partSpecification}=await import('../server/membrane-actual-bom.mjs');
 const part={id:'bag0Vent',type:'VE'}, graph={nodes:[{...part,kind:'valve'}],connections:[
  {from:'guardIn',to:'bag0'},{from:'bag0',to:'guardOut'},{from:'bag0',to:part.id}]};
 const lines=[['feed-pump','feedPump','guardIn'],['booster-in','guardOut','booster']].map(([link,from,to])=>({
  link,linkInfo:{from,to},size:'DN100',pressure:'PN25',owner:'我方',source:'设计管段表',graphPresent:true}));
 const render=pipes=>partSpecification(part,{model:''},graph,{pipes}).costSpec;
 assert.equal(render(lines),'按设计，PN25');
 assert.doesNotMatch(render([lines[0]]),/PN25/);
 assert.doesNotMatch(render([lines[0],{...lines[1],pressure:'PN16'}]),/PN25/);
});

test('已核实的量程、管段等级和额定等级冲突同时显示',()=>{
 assert.equal(spec({type:'PI',range:'0–1 MPa',pressure:'PN25'}),'0-1MPa，管段耐压PN25');
 assert.equal(spec({type:'PIT',candidate:'0–1.6 MPa',pressure:'PN25'}),'0-1.6MPa（候选），管段耐压PN25');
 assert.equal(spec({type:'PIT',declared:'额定PN16',pressure:'PN25',conflict:true}),'额定PN16，量程待确认，管段耐压PN25，接口或等级待核');
});
