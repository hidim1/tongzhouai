import test from 'node:test';import assert from 'node:assert/strict';
import {expandSharedFormulas,translateSharedFormula} from '../server/membrane-shared-formulas.mjs';
test('共享主公式替换前展开子公式，保留相对、绝对引用及文字',()=>{
 assert.equal(translateSharedFormula('SUM(A1,$B2,C$3,$D$4,"A1",\'A1\'!E5)','A1','C3'),'SUM(C3,$B4,E$3,$D$4,"A1",\'A1\'!G7)');
 const xml='<sheetData><row><c r="R100"><f t="shared" ref="R100:R101" si="23">P100*Q100</f><v>0</v></c><c r="R101"><f t="shared" si="23"/><v>0</v></c></row></sheetData>';
 const next=expandSharedFormulas(xml);assert(!next.includes('t="shared"'));assert(next.includes('<f>P101*Q101</f>'));assert.throws(()=>expandSharedFormulas(xml.replace('P100*Q100','')),/缺少主/);
});
