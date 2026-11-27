import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {buildProjectEquipment} from '../server/membrane-project-equipment.mjs';
import {partSpecification,actualProjectEntries} from '../server/membrane-actual-bom.mjs';
import {parseEquipmentTag} from '../shared/membrane-process-modules.mjs';
const draft=JSON.parse(fs.readFileSync(new URL('./fixtures/membrane-project-equipment.json',import.meta.url)));
test('实际设备增减决定清单，示例固定行不是物料上限；清洗保护器进入清洗模块',()=>{
 const six=buildProjectEquipment(draft,draft.processRoutes.nodes[0]),d=structuredClone(draft),r=d.processRoutes.nodes[0].review.values;Object.assign(r,{pump0Flow:'80',pump1Flow:'80'});const four=buildProjectEquipment(d,d.processRoutes.nodes[0]);
 assert.equal(six.entries.find(r=>r.key==='cost-11').quantity,6);assert.equal(four.entries.find(r=>r.key==='cost-11').quantity,4);assert(!four.parts.some(p=>p.id==='bag4'));
 assert.equal(six.entries.find(r=>r.key==='extra-cipY').section,'清洗模块');assert.match(six.entries.find(r=>r.key==='extra-cipY').model,/1mm.*滤篮卡口/);
 assert.equal(six.entries.find(r=>r.key==='cost-5').moduleCode,'2');assert.equal(six.entries.find(r=>r.key==='cost-11').moduleCode,'4');assert.equal(six.entries.find(r=>r.key==='cost-39').moduleCode,'7');for(const id of ['perCip','perProduct'])assert.equal(six.entries.find(r=>r.partIds.includes(id)).moduleCode,'8');
 const parts=[{id:'confirmed-extra-filter',type:'FB',tag:'S1FB9101',name:'公用工程保安过滤器'}],rows=actualProjectEntries([],parts,{nodes:parts,connections:[]},{pipes:[]},{},{});assert.equal(rows.length,2);assert.equal(rows.find(r=>!r.piping).moduleCode,'9');assert.equal(rows.find(r=>!r.piping).quantity,1);assert.equal(rows.find(r=>r.piping).moduleCode,'9');assert.deepEqual(actualProjectEntries([],[],{nodes:[],connections:[]},{pipes:[]},{},{}),[]);
});
test('相连同径管段可给阀件DN/承压要求，异径跨区不照抄，仪表支路不继承主管DN',()=>{
 const valve={id:'v',type:'VC'},instrument={id:'pi',type:'PIT'},graph={nodes:[valve,{...instrument,kind:'instrument'}],connections:[{from:'v',to:'pi',measurement:true}]},pipe={id:'P01',size:'DN50',pressure:'PN40',material:'316L',owner:'我方',source:'合成确认输入rev1',link:'test',linkInfo:{from:'up',to:'v'}};
 const v=partSpecification(valve,{model:'',material:''},graph,{pipes:[pipe]});assert.match(v.model,/DN50.*PN40/);assert.match(v.model,/实际通径待确认/);assert.equal(v.material,'316L');assert.equal(v.engineeringSelected,false);
 const conflict=partSpecification(valve,{},graph,{pipes:[pipe,{...pipe,id:'P02',size:'DN25',pressure:'PN16',linkInfo:{from:'v',to:'down'}}]});assert(!conflict.model.includes('DN50'));assert(!conflict.model.includes('PN40'));assert.equal(conflict.specIssues.length,3);
 const pi=partSpecification(instrument,{},graph,{pipes:[pipe]});assert(!pi.model.includes('DN50'));assert.match(pi.model,/PN40/);assert.equal(pi.material,'316L');
});
test('规范位号保留客户工艺段；回清洗罐优先01，客户罐不进供货物料',()=>{
 assert.equal(parseEquipmentTag('S0TK2001').section,'2');assert.equal(parseEquipmentTag('S1VP7101').section,'7');assert.equal(parseEquipmentTag('S1PP9001'),null);
 const l=buildProjectEquipment(draft,draft.processRoutes.nodes[0]);for(const[id,tag]of Object.entries({retCip:'S1VP7101',retFeed:'S1VP7102',perCip:'S1VP8101',perProduct:'S1VP8102',feedSelect:'S1VP2001'}))assert.equal(l.parts.find(p=>p.id===id).tag,tag);assert(!l.parts.some(p=>p.id==='feedTank'));
});
