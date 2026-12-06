import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {cacheProjectQuantities,countFormula} from '../server/membrane-quantity-cache.mjs';
import {worksheetCells} from '../server/membrane-ledger-package.mjs';
test('quantity links recalculate from live numeric inputs, preserve formulas and manual edits, ignore stale caches',async()=>{
 const paths=new Map([['规模计算表','s'],['成本核算表','c']]);
 for(const valid of [true,false]){
  const z=new JSZip();
  z.file('s','<c r="F34"><v>2</v></c><c r="J36"><v>3</v></c><c r="J38"'+(valid?'':' t="s"')+'><v>4</v></c><c r="J39"><f>IF(COUNT(J38,J36)=2,J38*J36,&quot;&quot;)</f><v>999</v></c>');
  z.file('c',[countFormula,"'规模计算表'!J38","'规模计算表'!J39"].map((f,i)=>'<c r="D'+(i+1)+'"><f>'+f.replaceAll('>','&gt;')+'</f><v>999</v></c>').join('')+'<c r="D4"><v>7</v></c>');
  for(let i=0;i<2;i++)await cacheProjectQuantities(z,paths);
  const s=await z.file('s').async('string'),c=await z.file('c').async('string');
  assert.doesNotMatch(s+c,/999/);
  assert.equal(worksheetCells(s).get('J39').body.includes('<v>12</v>'),valid);
  assert.deepEqual([...c.matchAll(/<v>(\d+)<\/v>/g)].map(m=>m[1]),valid?['2','4','12','7']:['2','7']);
  assert.equal(c.match(/<f>/g).length,3);
 }
});

import {actualCostSheet} from '../server/membrane-actual-cost-sheet.mjs';
test('confirmed manual membrane and housing counts survive workbook recalculation',()=>{
 const template='<sheetData>'+[1,2,3].map(i=>'<row r="'+i+'"><c r="D'+i+'"/></row>').join('')+'</sheetData>';
 const entries=['cost-29','cost-30'].map((key,i)=>({key,name:key,section:'膜组',quantity:7+i,quantityMode:'confirmed-list',configuration:'design'}));
 const sheet=actualCostSheet(template,{entries});
 assert.doesNotMatch(sheet,/<f>/);
 assert.match(sheet,/<v>7<\/v>/);
 assert.match(sheet,/<v>8<\/v>/);
});
