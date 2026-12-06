import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {normalizeStepOne,engineeringKey} from '../shared/membrane-step-one.mjs';
import {layout} from '../shared/membrane-network.mjs';
import {planProject} from '../server/membrane-network-plan.mjs';
import {networkBook,moveFormula} from '../server/membrane-network-book.mjs';
import {networkCad} from '../server/membrane-network-cad.mjs';
import JSZip from 'jszip';
const fixture=()=>{
 const nodes=['中空超滤','陶瓷超滤'].map(type=>({id:'route-'+randomUUID(),type,values:{deviceCount:'2'}}));
 const network={groups:nodes.map((n,i)=>({id:n.id,route:'路线'+i,running:'1'})),assets:[{name:'控制系统',qty:'1',unit:'套',members:nodes.map(n=>n.id)}],links:[{from:nodes[0].id,to:nodes[1].id,stream:'产水'}]};
 return normalizeStepOne({values:{F5:'2'},processRoutes:{nodes,network}});
};
test('分线、运行备用与共用范围进入设计版本，旧项目不增加空字段',()=>{
 const d=fixture(),key=engineeringKey(d);assert.deepEqual(normalizeStepOne(d),d);
 d.processRoutes.network.groups[0].route='新线';assert.notEqual(engineeringKey(d),key);
 d.processRoutes.network.groups[0].running='3';assert.throws(()=>layout(d),/运行台数/);
 delete d.processRoutes.network;assert(!engineeringKey(d).includes('"network"'));
});
test('多模块合计只列一次共用项，明确零和未知不混用，断开的连接不得猜测',()=>{
 const d=fixture(),p=planProject(d);assert.deepEqual(p.rows.map(r=>r.qty),[2,2,1]);assert.equal(p.links[0].flow,null);
 assert.equal(planProject(d,{G01:{qty:0}}).rows.at(-1).qty,0);
 d.processRoutes.network.links[0].to='missing';assert.throws(()=>planProject(d),/起点/);
});
test('项目专用设备按整机列项，不套卷式明细，支持分流合流及回流',()=>{
 const d=fixture(),n=d.processRoutes.nodes[0];n.type='';Object.assign(d.processRoutes.network.groups[0],{custom:'混床',count:'2'});
 const e=d.processRoutes.network.links[0];d.processRoutes.network.links.push({from:e.to,to:e.from,stream:'回流',flow:'0'});
 const p=planProject(d);assert.equal(p.rows[0].name,'混床');assert.equal(p.links[1].flow,0);
 const cad=networkCad(d,p);assert(cad.verify(cad.bytes).passed);assert.throws(()=>cad.verify(Buffer.from(cad.bytes.toString().replaceAll('M01','X01'))));
});
test('同一本规模表保留原五页，项目物料及人工规格进入成本表',async()=>{
 const d=fixture(),p=planProject(d,{G01:{spec:'共用柜'}}),z=await JSZip.loadAsync(await networkBook(d,p));
 assert.equal(Object.keys(z.files).filter(x=>/^xl\/worksheets\/sheet\d+\.xml$/.test(x)).length,5);
 const xml=await z.file('xl/worksheets/sheet2.xml').async('string');assert.equal(xml.split('共用柜').length,2);assert(!xml.includes('输料泵'));
});
test('跨表公式随模块移动，固定壁厚库与字符串保持原样',()=>{
 assert.equal(moveFormula(`IF(A3="A4",'规模计算表'!$F$34+SUM(B2:C8),'标准壁厚表'!A2)`,{规模计算表:100,电气功率表:20},'电气功率表'),`IF(A23="A4",'规模计算表'!$F$134+SUM(B22:C28),'标准壁厚表'!A2)`);
});
test('卷式模块台数始终引用项目汇总，不能跟随模板区块一起偏移',async()=>{
 const d=fixture();
 for(const [i,n] of d.processRoutes.nodes.entries()){
  n.type='卷式纳滤';n.values={deviceCount:String(2+i),C10:String(80+i*20),C11:'8',F7:'20',F10:'8040',F11:'32'};
 }
 const p=planProject(d),z=await JSZip.loadAsync(await networkBook(d,p));
 const xml=await z.file('xl/worksheets/sheet1.xml').async('string');
 for(const [row,count] of [[3,2],[4,3]])assert.ok(xml.includes('<f>D'+row+'</f><v>'+count+'</v>'));
});
