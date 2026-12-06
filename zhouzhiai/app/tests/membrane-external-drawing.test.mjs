import test from 'node:test';
import assert from 'node:assert/strict';
import {isExternalDrawing} from '../server/membrane-external-drawing.mjs';
import {verifyBomMapping,auditWithAI} from '../server/membrane-bom-audit.mjs';
const part=(id,...tags)=>({id,tags,untagged:!tags.length});
const row=(id,tag,name=id,quantityMode='count-parts')=>({id,tags:[tag],name,section:'本机',quantityMode,configuration:'design',partIds:['shell']});
function data(rows,components){
 const projectEquipment={profile:'industrial-coil-batch-one-loop',tagContext:{prefix:'S1'},moduleDeviceCount:2,parts:[{id:'shell',cores:4}],entries:rows.map(r=>({...r,key:r.id,quantity:2,quantitySource:{key:'deviceCount',value:2}}))};
 const scale={externalDrawing:true,projectEquipment,rows,caseSource:{review:{cores:4}},warnings:[]};
 const view={id:'view-1',title:'2支4芯8040膜壳',components};
 const check=(...ids)=>verifyBomMapping(scale,view,{rows:rows.map((r,i)=>({rowId:r.id,sourceIds:ids[i]||[],certainty:ids[i]?.length?'direct':'missing'}))}).rows;
 return {scale,view,check};
}
test('only unmarked external sheets qualify, including checks outside selected frame',()=>{
 const {scale,view}=data([],[]),d={views:[view]},ok=raw=>isExternalDrawing(scale,d,Buffer.from(raw));
 assert.ok(ok('DWG'));assert.ok(!ok('PROJECT_LEDGER'));assert.ok(!ok('PART_ID'));
 d.unassigned=[{internalId:'other'}];assert.ok(!ok(''));delete d.unassigned;
 view.components.push({equipmentId:'foreign'});assert.ok(!ok(''));
 view.components=[];scale.projectEquipment.profile='source-reconstructed-pressure-membrane';assert.ok(!ok(''));
});
test('external sensor family count uses this equipment and stage only, flags difference',()=>{
 const {check}=data([row('a','S1PIT6101')],[part('a','S1PT6001'),part('b','S0PT6002'),part('c','S2PT6002'),part('d','S1PT7001')]);
 const [r]=check(['a']);assert.equal(r.quantity,1);assert.equal(r.status,'difference');assert.deepEqual(r.tags,['S1PT6001']);
 for(const id of ['b','c','d'])assert.equal(check([id])[0].quantity,null);
 assert.throws(()=>check(['foreign']),/本视图/);
});
test('reject duplicate, partial, invalid ranges, mixed ownership, ambiguous uses',()=>{
 const r=row('a','S1VP7101'),a=part('a','S1VP7001'),b=part('b','S1VP7002');
 for(const [rows,parts,ids] of [[[r],[a,b],['a']],[[r],[a,{...a,id:'b'}],['a','b']],[[r],[{...a,rangeInvalid:true}],['a']],[[r],[{...a,metadata:{OWNER:'客户'}}],['a']],[[r],[part('a','S1VP7001','S0VP7002')],['a']],[[r,row('b','S1VP7102')],[a,b],['a','b']]]){
  assert.equal(data(rows,parts).check(ids)[0].quantity,null);
 }
});
test('FM ranges shared only for shell and design cores, conflict leaves cores blank',()=>{
 const {view,check}=data([row('a','S1FM6101','膜壳'),row('b','S1FM6101','膜元件','sum-cores')],[part('a','S1FM6001','S1FM6002')]);
 const result=()=>check(['a'],['a']);assert.deepEqual(result().map(r=>r.quantity),[2,8]);assert.equal(result()[1].actualInstallationConfirmed,false);
 view.title='2支6芯';assert.deepEqual(result().map(r=>r.quantity),[2,null]);view.title='';view.components[0].cores=5;assert.equal(result()[1].quantity,null);
});
test('untagged drive requires unique actual pump linkage and matched parent',()=>{
 const {check}=data([row('a','S1PK6101'),row('b','S1FC6101')],[part('p','S1PK6001'),{...part('f'),connectionProof:{kind:'frequency-control',pumpId:'p',pumpTags:['S1PK6001'],sourceRefs:['p','f']}}]);
 assert.deepEqual(check(['p'],['f']).map(r=>r.quantity),[1,1]);assert.equal(check([],['f'])[1].quantity,null);
});
test('module set count requires confirmed device count even without drawing IDs',()=>{
 const {scale,check}=data([row('a','','框架','module-device-count')],[]);
 assert.equal(check()[0].quantity,2);scale.projectEquipment.moduleDeviceCount=3;assert.equal(check()[0].quantity,null);
});

function framed(){
 const rows=[{...row('a','S1FM6101','膜壳'),referenceQuantity:2,spec:'8040-4-600psi'},{...row('b','S1FM6101','膜元件','sum-cores'),referenceQuantity:8,spec:'8040'}];
 const d=data(rows,[part('p','S1PI3001')]);d.view.title='2支4芯8040膜壳-立式泵-40bar工业型卷式膜设备 主机工艺流程图';d.view.frameRef='frame';return d;
}
test('unique explicit main frame and matching design support design quantities without invented FM tags',()=>{
 const {scale,view,check}=framed();const rows=check();
 assert.deepEqual(rows.map(r=>r.quantity),[2,8]);assert.ok(rows.every(r=>r.designQuantity&&!r.actualInstallationConfirmed&&!r.sourceIds.length&&!r.tags.length&&r.frameDesign.frameRef==='frame'));
 scale.repeatedFrameTitles=[view.title];assert.deepEqual(check().map(r=>r.quantity),[null,null]);
 delete scale.repeatedFrameTitles;scale.caseSource.review.cores=6;assert.deepEqual(check().map(r=>r.quantity),[null,null]);
});
test('conditional full FM range can be confirmed against explicit frame, never override invalid range or count conflict',()=>{
 const {scale,view}=framed();view.components.push(part('f','S1FM6001','S1FM6002'));
 const verify=()=>verifyBomMapping(scale,view,{rows:scale.rows.map(r=>({rowId:r.id,sourceIds:['f'],certainty:'conditional'}))});
 assert.deepEqual(verify().rows.map(r=>r.quantity),[2,8]);assert.equal(verify().mappingRepairs.length,2);
 view.components[1].rangeInvalid=true;assert.deepEqual(verify().rows.map(r=>r.quantity),[null,null]);
 view.components[1].rangeInvalid=false;view.title=view.title.replace('2支','3支');assert.deepEqual(verify().rows.map(r=>r.quantity),[null,null]);
});
