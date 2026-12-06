import test from 'node:test';
import assert from 'node:assert/strict';
import {auditEngineering} from '../server/membrane-flow-engineering.mjs';
const inlet={density:'1000',npshPb:'0.980665',npshStaticHead:'-3',npshSuctionLoss:'2',npshVapourHead:'1.55',npshr:'3'};
function review(inputs){
 const audit=auditEngineering({primary:'scale',facts:[]},inputs);
 const check=id=>audit.checks.find(c=>c.id===id);
 return {audit,check,margin:check('pump-npsh'),lift:check('pump-maximum-lift')};
}
test('两种有效汽蚀余量的显示差合格，仍须分别达到最小余量',()=>{
 for(const x of [{...inlet,npsha:'3.52'},{...inlet,npsha:'3.49',npshVapourHead:'1.48'}]){
  const {margin,check,audit}=review(x);
  assert.equal(check('npsh-consistency').status,'pass');
  assert.equal(margin.status,'fail');assert(margin.value<0.5);assert(audit.hasFailures);
 }
 assert.equal(review({...inlet,npsha:'5',npshStaticHead:'-2'}).margin.status,'fail');
});
test('恰好0.5米通过，真实不足不靠四舍五入通过',()=>{
 const at=review({npsha:'2.3',npshr:'1.8'}).margin;
 assert.equal(at.status,'pass');assert.equal(at.value,0.5);
 assert.equal(review({npsha:'2.29999999',npshr:'1.8'}).margin.status,'fail');
 assert.equal(review({...inlet,npshVapourHead:'1.5'}).margin.status,'pass');
});
test('最大吸程独立于液位，保留负值含义，不补缺失的大气压、密度或厂家值',()=>{
 const {margin,lift}=review({...inlet,npshStaticHead:'',npshr:'7'});
 assert.equal(margin.status,'pending');assert.equal(lift.status,'reference');
 assert(margin.gap.missing.some(x=>x.key==='npshStaticHead'&&x.where.includes('现场工况')));
 assert(margin.gap.available.some(x=>x.label.includes('最大吸程')&&x.value===lift.value));
 assert(Math.abs(lift.value+1.05)<1e-10);assert.match(lift.reason,/正进口水头/);
 for(const key of ['density','npshPb','npshr','npshVapourHead','npshSuctionLoss']){
  const row=review({...inlet,[key]:''});assert.equal(row.lift,undefined);assert.equal(row.margin.status,'pending');
 }
});
test('有效汽蚀余量为负时即使缺厂家数据也拦截，厂家要求仍待确认',()=>{
 const {audit,margin,check}=review({...inlet,npshStaticHead:'-12',npshr:''});
 assert.equal(check('invalid-suction-head').status,'fail');assert(audit.hasFailures);
 assert.equal(margin.status,'pending');assert.equal(margin.suction.required,null);
 assert(audit.gapReview.items.some(x=>x.id==='pump-npsh'&&x.missing.some(m=>m.key==='npshr')));
});
