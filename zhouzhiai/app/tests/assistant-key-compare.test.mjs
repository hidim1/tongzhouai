import test from 'node:test';import assert from 'node:assert/strict';
import * as compare from '../server/assistant-table-compare.mjs';
import {createAssistantTools} from '../server/assistant-tools.mjs';
import {publicTaskActivity} from '../server/assistant-activity.mjs';
const opts={leftKeyColumn:'A',rightKeyColumn:'A',leftStartRow:2,rightStartRow:2,leftEndRow:0,rightEndRow:0,offset:0,limit:100};
const sheet=(name,keys)=>({name,rows:[{A1:'编号'},...keys.map((v,i)=>({['A'+(i+2)]:v,['C'+(i+2)]:i===0?null:i}))]});
test('只核对键时四个编号全对应，缺价与零价不改变对应状态，也不产生金额差额',()=>{
 assert.equal(typeof compare.compareTableKeys,'function');const a=sheet('需求',['001','002','003','004']),b=sheet('价目',['003','001','004','002']);const r=compare.compareTableKeys(a,b,opts);
 assert.deepEqual(r.counts,{matched:4,leftOnly:0,rightOnly:0,duplicate:0});assert.equal(r.oneToOne,true);assert.equal(r.totalKeys,4);assert.equal(r.comparableTotals,undefined);assert.equal(r.comparableDecimals,undefined);assert.equal(r.items.some(x=>'difference' in x||'differenceDecimal' in x||'value' in x),false);assert.match(r.note,/不证明.*名称/);
});
test('前导零、真实零、空键、重复与单侧键分开，分页汇总覆盖全范围',()=>{
 const a=sheet('左',['001','001','002','003',0,'','01']),b=sheet('右',['001','002','002','004',0,'1',null]);
 const first=compare.compareTableKeys(a,b,{...opts,limit:2}),last=compare.compareTableKeys(a,b,{...opts,offset:first.nextOffset,limit:100});
 assert.deepEqual(first.counts,{matched:1,leftOnly:2,rightOnly:2,duplicate:2});assert.equal(first.leftMissingKeys,1);assert.equal(first.rightMissingKeys,1);assert.equal(first.oneToOne,false);assert.deepEqual(last.counts,first.counts);assert.equal(last.nextOffset,null);assert.equal(first.totalKeys,7);assert.equal(new Set([...first.items,...last.items].map(x=>x.key)).size,7);
 assert.deepEqual(first.items.find(x=>x.key==='001').leftRows,[2,3]);assert.equal(last.items.find(x=>x.key==='0').status,'matched');assert.equal(last.items.find(x=>x.key==='01').status,'leftOnly');assert.equal(last.items.find(x=>x.key==='1').status,'rightOnly');
});
test('空表不伪称对应、行范围排除小计，长重复列表显示明确截断，疑点拒绝自动核对',()=>{
 const empty=compare.compareTableKeys(sheet('左',[]),sheet('右',[]),opts);assert.equal(empty.oneToOne,false);assert.equal(empty.totalKeys,0);
 const r=compare.compareTableKeys(sheet('左',['001','合计']),sheet('右',['001','其他']),{...opts,leftEndRow:2,rightEndRow:2});assert.equal(r.oneToOne,true);assert.equal(r.totalKeys,1);
 const dup=compare.compareTableKeys(sheet('左',Array(45).fill('001')),sheet('右',['001']),opts).items[0];assert.equal(dup.leftOccurrences,45);assert.equal(dup.leftRows.length,40);assert.equal(dup.rowReferencesComplete,false);
 assert.throws(()=>compare.compareTableKeys({...sheet('左',['001']),requiresConfirmation:true},sheet('右',['001']),opts),/疑点/);assert.throws(()=>compare.compareTableKeys(sheet('左',['001']),sheet('右',['001']),{...opts,leftKeyColumn:'A1'}),/范围/);assert.throws(()=>compare.compareTableKeys(sheet('左',['001']),sheet('右',['001']),{...opts,offset:-1}),/分页/);
});
test('只在单侧出现的重复编号同时报告缺项与重复，不能被重复状态掩盖',()=>{
 const r=compare.compareTableKeys(sheet('左',['001','001','003']),sheet('右',['002','002','003']),opts);
 assert.deepEqual(r.counts,{matched:1,leftOnly:1,rightOnly:1,duplicate:2});assert.equal(r.exceptionKeys,2);assert.equal(r.oneToOne,false);assert.equal(r.items.find(x=>x.key==='001').presence,'leftOnly');assert.equal(r.items.find(x=>x.key==='002').presence,'rightOnly');assert.match(r.note,/可重叠/);
});
test('键核对工具只读当前获准资料，不登记全文覆盖、不开放给空对话，进度只显示业务名称',async()=>{
 const file=(id,name,keys)=>({id,name,text:'合成来源',cellMetadataVersion:3,sheets:[sheet('资料',keys)]}),session={files:[file('a','a.xlsx',['001','002']),file('b','b.xlsx',['002','001']),file('foreign','foreign.xlsx',['099'])],messages:[]},job={id:'keys',status:'running',message:'核对编号，不制作文件',fileIds:['a','b'],files:[],checkpoint:{}},tools=createAssistantTools({session,job,save(){}});
 const args={leftId:'a',rightId:'b',leftSheet:'资料',rightSheet:'资料',...opts};assert.ok(tools.definitions.some(t=>t.name==='zhouzhi_compare_keys'));
 const r=await tools.execute('zhouzhi_compare_keys',args,'keys');assert.equal(r.success,true);assert.equal(JSON.parse(r.contentItems[0].text).oneToOne,true);assert.deepEqual(job.files,[]);assert.equal(job.checkpoint.readCoverage?.a,undefined);assert.equal(job.checkpoint.readCoverage?.b,undefined);assert.equal(publicTaskActivity(job).at(-1).label,'正在整理和核对表格');assert.equal((await tools.execute('zhouzhi_compare_keys',{...args,rightId:'foreign'},'denied')).success,false);
 const numeric=await tools.execute('zhouzhi_compare_tables',{...args,leftValueColumn:'C',rightValueColumn:'C'},'numeric');assert.equal(numeric.success,true);assert.equal(JSON.parse(numeric.contentItems[0].text).counts.nonNumeric,2);assert.ok(JSON.parse(numeric.contentItems[0].text).comparableTotals);
 assert.equal((await tools.execute('zhouzhi_compare_keys',{...args,leftValueColumn:'C'},'numeric-extra')).success,false);
 const none=createAssistantTools({session:{files:[],messages:[]},job:{id:'chat',status:'running',fileIds:[],files:[],checkpoint:{}},save(){}});assert.equal(none.definitions.some(t=>t.name==='zhouzhi_compare_keys'),false);
});
