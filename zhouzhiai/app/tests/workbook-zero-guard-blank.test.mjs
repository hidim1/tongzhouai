import test from 'node:test';import assert from 'node:assert/strict';
import {formulaProvesBlank} from '../server/office-formula-blank.mjs';
const f='IF(OR(D5="",E5="",E5=0),"",ROUNDUP(D5/E5,0))';
test('真实整箱预算中的空白或零装数保护可严格证明空串并沿金额链传递',()=>{
 for(const value of [null,undefined,0]){const p=new Map([['D5',240],['E5',value],['F5',{formula:f}],['G5',360],['H5',{formula:'IF(OR(F5="",G5=""),"",F5*G5)'}],['I5',0]]);assert.equal(formulaProvesBlank(f,p),true);assert.equal(formulaProvesBlank('IF(OR(F5="",G5=""),"",F5*G5)',p),true);assert.equal(formulaProvesBlank('IF(H5="","",H5+I5)',p),true);}
 for(const value of [24,20,1])assert.equal(formulaProvesBlank(f,new Map([['D5',240],['E5',value]])),false);
});
test('零比较不能把未知引用、文本、公式结果、错误或循环当作无害条件',()=>{
 for(const value of ['0','',NaN,Infinity,{formula:'1/0'},{formula:'IF(E5="","",1)'}])assert.equal(formulaProvesBlank(f,new Map([['D5',240],['E5',value]])),false,String(value));
 const p=new Map([['D5',240],['E5',null]]);for(const bad of ['IF(OR(E5="",Z5=0),"",1)','IF(OR(E5=0,UNKNOWN(D5)),"",1)','IF(OR(E5=0,Z5=""),"",1)'])assert.equal(formulaProvesBlank(bad,p),false,bad);
 assert.equal(formulaProvesBlank('IF(E5=0,"",1)',p),false,'single numeric conditions remain outside this bounded extension');
});
