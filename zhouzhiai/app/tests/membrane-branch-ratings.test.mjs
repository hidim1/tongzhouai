import test from 'node:test';
import assert from 'node:assert/strict';
import {branchRatings,retentateRatingText} from '../server/membrane-branch-ratings.mjs';
import {pipeLinks} from '../shared/membrane-piping.mjs';
const graph={nodes:[{id:'cipSelect'}],connections:pipeLinks.map(({from,to})=>({from,to}))};
const line=(link,pressure)=>({link,pressure,id:link,linkInfo:pipeLinks.find(l=>l.key===link),source:'项目管线表 rev2',graphPresent:true});
test('分别读取阀前、阀后总管及客户接口，不把边界等级传播到回洗支路',()=>{
 const pipes=[line('loop-return','PN25'),line('customer-return','PN16')];
 assert.equal(retentateRatingText(branchRatings(graph,{pipes})),'阀前PN25，阀后总管待确认，客户回流接口PN16');
 pipes.push(line('retCV__retSelector','PN10'),line('product-out','PN6'),line('perCip__cipTank','PN10'),line('retCip__cipTank','PN16'));
 const result=branchRatings(graph,{pipes},{pipeCleaningPN:'16'});
 assert.equal(result.retAfter.grade,'PN10');assert.equal(result.product.grade,'PN6');
 assert.equal(result.perReturn.grade,'PN10');assert.equal(result.retReturn.grade,'PN16');assert.equal(result.cleaning.grade,'PN16');
});
test('支路不同等级、无图纸对应、清洗选径参考均不能确认为额定等级',()=>{
 const pipes=[line('cip-in','PN10'),line('perCip__cipTank','PN6'),line('perSelector__perCip','PN16'),
 {...line('product-out','PN16'),graphPresent:false},{...line('retCip__cipTank','PN40'),source:'CIP工况参考选径；连接与实际承压待确认'}];
 const result=branchRatings(graph,{pipes},{pipeCleaningPN:'16'});
 assert.equal(result.cleaning.conflict,true);assert.equal(result.perReturn.conflict,true);
 assert.equal(result.product,undefined);assert.equal(result.retReturn,undefined);
});
