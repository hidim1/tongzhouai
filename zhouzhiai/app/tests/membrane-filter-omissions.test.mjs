import test from 'node:test';
import assert from 'node:assert/strict';
import {readFilterRows} from '../server/membrane-filter-omissions.mjs';
import {verifyBomMapping} from '../server/membrane-bom-audit.mjs';
import {verifyExternal} from '../server/membrane-external-drawing.mjs';

function fixture(){
 const filters=readFilterRows([{ordinal:1,text:'C14 袋式过滤器 | F14 台 | G14 6 | I14 图纸确认 | J14 S1FB4101~S1FB4601 | K14 进料管路'}]);
 const scale={originalDrawingHash:'dwg',pumpProof:{drawingHash:'dwg',revision:'rev',filters},
  rows:[{id:'f',name:'保安过滤器',unit:'台',tags:['S1FB4101']}],
  projectEquipment:{tagContext:{prefix:'S1'},entries:[{key:'f',configuration:'design',quantityMode:'count-parts'}]}};
 const view={title:'主机工艺流程图',components:[1,5,6].map((n,i)=>({id:String(n),tags:['S1FB4'+n+'01'],position:{x:10,y:100-i*40}})),
  annotations:[{id:'note',text:'省略3个',position:{x:12,y:80}}]};
 const answer={rows:[{rowId:'f',certainty:'direct',sourceIds:['1','5','6']}]};
 return {scale,view,answer};
}
const verify=({scale,view,answer})=>verifyExternal(scale,view,answer).rows[0];
test('同版清单与图中省略位置一致时计设计数量，位号仅列实际读到的三个',()=>{
 const r=verify(fixture());
 assert.equal(r.quantity,6);assert.equal(r.filterMatch.noteId,'note');
 assert.equal(r.tags.length,3);assert.equal(r.designQuantity,true);assert.equal(r.actualInstallationConfirmed,false);
});
test('图框、供货、版本、位置、数量或完整性有冲突时禁止推算',()=>{
 for(const change of [
  x=>delete x.scale.pumpProof,
  x=>x.scale.originalDrawingHash='different',
  x=>x.scale.repeatedFrameTitles=[x.view.title],
  x=>x.view.title='其他工艺流程图',
  x=>x.view.components[0].owner='客户',
  x=>x.view.annotations[0].position.x+=90,
  x=>x.view.annotations.push({...x.view.annotations[0],id:'other'}),
  x=>x.scale.pumpProof.filters[0].quantity=7,
  x=>x.scale.pumpProof.filters[0].last='S1FB4701',
  x=>x.answer.rows[0].sourceIds.pop(),
  x=>x.view.components[1].tags=['S1FB4101']
 ]){
  const x=fixture();change(x);assert.equal(verify(x).quantity,null,String(change));
 }
});
test('普通规模计算表也只在同版证据齐全时采用省略数量',()=>{
 const {scale,view,answer}=fixture();delete scale.projectEquipment;
 Object.assign(scale.rows[0],{section:'保安过滤模块',referenceQuantity:6});
 Object.assign(answer.rows[0],{reason:'按图框核对'});
 answer.issues=[];
 assert.equal(verifyBomMapping(scale,view,answer).rows[0].quantity,6);
 delete scale.pumpProof;
 assert.equal(verifyBomMapping(scale,view,answer).rows[0].quantity,null);
});
test('仅有属性的位号留作线索，不计图示数量',()=>{
 const x=fixture();x.view.attributeCandidates=[{tags:['S1FB4201']}];
 const r=verify(x);assert.equal(r.quantity,null);assert.match(r.reason,/S1FB4201/);
});
