import test from 'node:test';
import assert from 'node:assert/strict';
import {createTenderService,validateResponses} from '../server/tender-agent.mjs';

test('同版附件只解读一次，更新期间的旧结果不能用于新版编制',async()=>{
 const db={jobs:[]},requests=[];
 const service=createTenderService({db,save(){},run:(id,task,schema,images,progress,effort,options)=>new Promise(resolve=>requests.push({resolve,options}))});
 const files=[{id:'a',name:'招标资料',text:'供货包括一套膜装置。'}],project={id:'p',files};
 const first=service.start(project),consumer=service.forCompilation(project);
 assert.equal(service.start(project),first);
 await new Promise(setImmediate);assert.equal(requests.length,1);
 const clause={fileId:'a',category:'供货范围',requirement:'一套膜装置',quote:files[0].text};
 assert.throws(()=>requests[0].options.agentValidate({clauses:[{...clause,quote:'三套装置'}],clarifications:[]}),/原文/);
 files.push({id:'b',name:'扫描附件.pdf',text:''});
 const second=service.start(project);assert.notEqual(second.id,first.id);
 requests[0].resolve({clauses:[clause],clarifications:[]});
 await assert.rejects(consumer,/更新/);
 await new Promise(setImmediate);requests[1].resolve({clauses:[clause],clarifications:[]});
 const latest=await service.forCompilation(project);assert.equal(latest.clauses[0].id,'T1');assert.match(latest.clarifications.join(''),/扫描附件/);
 assert.equal((await service.forCompilation(project)).clauses[0].fileName,'招标资料');assert.equal(requests.length,2);
});
test('缺附件、无正文都给出缺料说明，其他项目不能复用解读',async()=>{
 const service=createTenderService({db:{jobs:[]},save(){},run:async()=>assert.fail('无正文不调用模型')});
 assert.match((await service.forCompilation({id:'a',files:[]})).clarifications[0],/尚未上传/);
 const p={id:'b',files:[{id:'img',name:'附图',text:''}]};assert.match((await service.forCompilation(p)).clarifications[0],/附图/);
 assert.equal(service.describe({...p,id:'another'}),null);
});
test('每份响应必须覆盖全部条款且没有重复或未知编号',()=>{
 const clauses=[{id:'T1'},{id:'T2'}],one={clauseId:'T1',status:'待澄清',response:'待确认'},two={...one,clauseId:'T2'};
 validateResponses([two,one],clauses);
 for(const rows of [[one],[one,one],[one,{...two,clauseId:'外部'}],[one,{...two,response:''}]])assert.throws(()=>validateResponses(rows,clauses));
});

test('工程核验按清单实值判定材质、数量、通径、耐压；缺值和跨部件引用不能通过',async()=>{
 const {checkTenderClause}=await import('../server/tender-engineering.mjs');
 const rows=[{id:'v',name:'自动阀门',material:'304',spec:'DN50，PN25',quantity:2,unit:'台'},{id:'p',name:'泵',material:'316L',quantity:1}];
 const result=quote=>checkTenderClause({quote},rows);
 assert.equal(result('自动阀门材质应为316L').status,'存在偏差');
 assert.match(result('自动阀门材质应为316L').refs[0],/自动阀门.*304/);
 for(const q of ['阀门材质为304','阀门口径DN50','阀门承压不低于PN16','自动阀门数量2台'])assert.equal(result(q).status,'有依据响应',q);
 assert.equal(result('阀门口径DN80').status,'存在偏差');assert.equal(result('自动阀门数量3套').status,'待澄清');
 rows[0].material='';assert.equal(result('自动阀门材质应为316L').status,'待澄清');
 assert.throws(()=>validateResponses([{clauseId:'1',response:'满足',status:'有依据响应'}],[{id:'1'}]));
 const c={inputs:[{key:'F14',label:'设计最高压力',value:'40',unit:'bar'}],moduleType:'卷式纳滤'};
 assert.equal(checkTenderClause({quote:'设计最高压力不低于25bar'},[],c).status,'有依据响应');
});
test('扫描 PDF 逐页绑定引用，识别失败或有疑点时保留原文件名和页码',async()=>{
 const {tenderPages}=await import('../server/tender-pages.mjs');
 const file={id:'f',name:'混合招标.pdf',text:'第1页\n供货要求\n第2页\n\n第3页\n',scanPages:[2,3],pageCount:3};
 const visited=[];
 const result=await tenderPages(file,{cancelled:()=>false,recognize:async(f,{startPage})=>{
  visited.push(startPage);if(startPage===3)throw Error('读不清');
  return {pages:[{page:2,text:'阀门材质316L',tables:[],uncertain:[]}]};
 }});
 assert.deepEqual(visited,[2,3]);assert.equal(result.pages[1].text,'阀门材质316L');assert.match(result.warnings[0],/混合招标.pdf 第3页/);
});

test('recheck complete clauses on the adopted revision, never promote a partial or conditional match',async()=>{
 const {checkTenderClause}=await import('../server/tender-engineering.mjs');
 const context={moduleType:'卷式纳滤',designBasis:'回收率',inputs:Object.entries({C10:'96',C11:'8',C15:'0',F12:'25',F13:'20–30',F14:'16',C12:'75',C20:'工控机全自动',loopGroups:'1'}).map(([key,value])=>({key,label:key,value}))};
 const rows=[{name:'膜壳',quantity:4,unit:'支',material:'FRP'}];
 const check=quote=>checkTenderClause({quote},rows,context);
 for(const q of ['每批进料96 m³，净运行8 h，期间不加水。','进料25 ℃，控温范围20至30 ℃，最高设计压力16 bar。','采用一组内循环、工控机全自动控制。','按体积回收率75%设计','膜壳数量4支'])assert.equal(check(q).status,'有依据响应',q);
 assert.equal(check('每批进料96 m³，净运行7 h').status,'存在偏差');
 assert.equal(check('膜壳数量4支，密封相容性待核').status,'待澄清');
 assert.equal(check('膜壳数量4支，保修五年').status,'待澄清');
 rows[0].quantity=5;
 assert.equal(check('膜壳数量4支').status,'存在偏差');
 rows[0].action='删除';
 assert.equal(check('膜壳数量4支').status,'待澄清');
});
