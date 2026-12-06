import test from 'node:test';
import assert from 'node:assert/strict';
import {auditEngineering} from '../server/membrane-flow-engineering.mjs';
const base={Model:'CDMF65-2-1',Flow:60,Head:30,Power:11,Source:'项目选型单',Connection:'法兰'};
function check(patch={},inputs={},i=0){
 const facts=Object.entries({...base,...patch}).filter(([,v])=>v!==null).map(([k,v])=>({document:'scale',key:'pump'+i+k,value:String(v),source:'合成测试',usable:true}));
 const a=auditEngineering({primary:'scale',facts},inputs);
 return id=>a.checks.find(c=>c.id==='pump-'+i+'-'+(id||'duty-power'));
}
test('exact motor comparison is traceable and cannot approve the duty',()=>{
 const c=check()();assert.equal(c.status,'reference');assert.equal(c.duty.standard.ratedKw,11);assert.match(c.duty.standard.sourcePage,/PDF16/);assert.equal(c.duty.standard.sha256.length,64);
 for(const Power of [7.5,15]){
  const x=check({Power})();assert.equal(x.status,'pending');assert.equal(x.value,Power);assert.equal(x.gap.category,'verification-required');assert.equal(x.gap.missing.length,0);assert.match(x.reason,/特殊配置/);
 }
});
test('missing values remain absent, no model requirement for independent project power',()=>{
 const c=check({Power:null,Source:'待确认',Head:null})();assert.equal(c.value,null);assert.deepEqual(c.gap.missing.map(x=>x.key),['pump0Head','pump0Power','pump0Source']);assert.ok(c.gap.available.some(x=>x.value===11));
 assert.equal(check({Model:null})().status,'reference');
 assert.deepEqual(check({Model:null,Flow:null})().gap.missing.map(x=>x.key),['pump0Flow']);
});
test('no neighbouring suffix, forbidden family or mismatched connection',()=>{
 for(const Model of ['CDM125-6','CDMF65-2-1-X','HS65','65-2-1'])assert.equal(check({Model})().duty.standard,null);
 assert.equal(check({Model:'CDMF125-6'})().duty.standard.ratedKw,75);
 assert.equal(check({Model:'CDMF65-2-2'})().duty.standard.ratedKw,7.5);
 assert.equal(check({Connection:'管螺纹'})().duty.standard,null);
});
test('physical lower bound, curve and pressure checks still independent',()=>{
 assert.equal(check({Power:0})().status,'fail');assert.equal(check({Power:1},{density:'1000'})().status,'fail');
 assert.equal(check({Head:42})('curve').status,'fail');assert.equal(check({CasingPressure:50})('pressure').status,'fail');
});
test('optional pump has a real pressure key and no phantom input',()=>{
 const x=check({Count:1},{},5)('pressure');assert.ok(x.gap.missing.some(k=>k.key==='pump5CasingPressure'));assert.ok(x.gap.missing.every(k=>k.key));
});
