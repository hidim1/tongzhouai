import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {unusedBalanceInput} from '../shared/membrane-step-one.mjs';
import {cacheDesignResults} from '../server/membrane-quantity-cache.mjs';
import {worksheetCells} from '../server/membrane-ledger-package.mjs';

test('only the unused coil balance can be empty',()=>{
 for(const type of ['卷式纳滤','卷式反渗透']){
  for(const [designBasis,optional,required] of [['回收率','concentrationFactor','C12'],['浓缩倍率','C12','concentrationFactor']]){
   const n={type,review:{values:{designBasis}}};
   assert.equal(unusedBalanceInput(n,optional),true);
   for(const k of [required,'C10','C11','F7'])assert.equal(unusedBalanceInput(n,k),false);
   assert.equal(unusedBalanceInput({...n,type:'陶瓷超滤'},optional),false);
  }
 }
});
test('recompute numeric previews from the current cells, preserving formulas and genuine zero',async()=>{
 const z=new JSZip(),paths=new Map([['规模计算表','main']]);
 const input='<c r="A1"><v>96</v></c><c r="B1"><f>A1*75/100</f></c><c r="C1" s="2"><f>A1-B1</f></c><c r="D1"><f>A1-A1</f></c><c r="E1"><f>A1/G1</f></c>';
 z.file('main',input);
 for(let i=0;i<2;i++)await cacheDesignResults(z,paths);
 const xml=await z.file('main').async('string'),cells=worksheetCells(xml);
 assert.equal(cells.get('B1').body,'<f>A1*75/100</f><v>72</v>');
 assert.equal(cells.get('C1').body,'<f>A1-B1</f><v>24</v>');
 assert.equal(cells.get('D1').body,'<f>A1-A1</f><v>0</v>');
 assert.equal(cells.get('E1').body,'<f>A1/G1</f>');
});
test('cache linked material as escaped text, including unquoted cross-sheet links',async()=>{
 const z=new JSZip(),paths=new Map([['规模计算表','s'],['运行成本分析','t']]);
 z.file('s','<c r="A1" t="inlineStr"><is><t>316L &amp; PTFE</t></is></c>');
 z.file('t','<c r="A2"><f>规模计算表!A1</f></c>');
 await cacheDesignResults(z,paths);
 assert.equal(await z.file('t').async('string'),'<c r="A2" t="str"><f>规模计算表!A1</f><v>316L &amp; PTFE</v></c>');
});
