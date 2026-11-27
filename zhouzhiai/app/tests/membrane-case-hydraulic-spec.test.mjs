import test from 'node:test';
import assert from 'node:assert/strict';
import {coilChannelDuty,coilDesignSpec} from '../shared/membrane-coil-selection.mjs';
import {productionHeadChecks,pressurePointDuties} from '../shared/membrane-pressure-duty.mjs';
import {coilCaseDesign} from '../shared/membrane-case-design.mjs';
const values={F10:'8040（厂家型号待确认）',F11:'32',F7:'25',C10:'168',C12:'75',C11:'12'};
const review={designBasis:'回收率',groupsA:'1',groupsB:'0',shellsA:'4',shells:'4',cores:'4',pump3Flow:'56'};
test('水力候选保留重叠区间，只突出推荐值精确匹配，且不替代已确认型号',()=>{
 const duty=coilChannelDuty(values,review,true);
 assert.equal(duty.flow,14);assert.deepEqual(duty.exact.map(c=>[c.channel,c.geometry]),[['V3/E3','8040F']]);
 assert(duty.candidates.length>1);assert.match(coilDesignSpec(values,review,duty),/8040.*32 m².*候选.*46 mil.*47 mil.*待确认/);
 const product={F10:'DS99K-8040CT-V3',F11:'32'};
 const selected={...review,sel_product:product.F10,sel_manufacturerVersion:'v1',sel_basis:'试验',sel_materialConditions:'确认'};
 assert.equal(coilDesignSpec(product,selected,coilChannelDuty(product,selected,true)),product.F10);
 assert.equal(coilCaseDesign(values,review).requiredAverageFlux,20.5078125);
});
test('流量冲突、分组不明、其他用途不采用单组高错流筛选',()=>{
 for(const patch of [{loopFlowA:'16'},{groupsB:'1'},{selectionApplication:'水处理'},{sel_operationProfile:'批次停机清洗无内循环'}]){
  const r={...review,...patch},d=coilChannelDuty(values,r,true);
  assert.equal(d.exact.length,0);
  assert.doesNotMatch(coilDesignSpec(values,r,d),/水力候选/);
 }
});
test('分段生产扬程合计与有依据的测点表压分开，低于已知工况的管段等级报冲突',()=>{
 const v={...values,F14:'25',C8:'批次式',C9:'停机 CIP',C20:'触摸屏全自动'};
 const r={...review,pump0Head:'32',pump1Head:'160',pump3Head:'25'};
 const graph={decision:{mode:'batch-one-loop'}};
 const pipe=[{link:'membrane-in',pressure:'PN16'}];
 const get=x=>productionHeadChecks(graph,x,pressurePointDuties(v,x),pipe);
 assert.equal(get(r).find(p=>p.link==='booster__loopMix').pumpHead,192);
 assert(get(r).every(p=>p.workingBar===null));
 const p=get({...r,density:'1000',pressureDutySuction:'0.4',pressureDutyHydraulicSource:'同工况联测',pressureDuty_memInPI_Correction:'5'}).find(p=>p.link==='membrane-in');
 assert(p.workingBar>20);assert.equal(p.status,'conflict');
});

test('单模块实验的批次通量和唯一2倍点进入原表，其他模块与模拟折扣不被借用',async()=>{
 const {projectFluxBasis}=await import('../shared/membrane-case-design.mjs');
 const d={values:{F5:'1',labFiltrate:'80',labHours:'2',labArea:'1',labCount:'2'},points:[['2','33',''],['3','18','']],processRoutes:{nodes:[{id:'n1',values:{F7:'15'}}]}},node=d.processRoutes.nodes[0];
 assert.deepEqual(projectFluxBasis(d,node),{average:20,calculated:20,measured:null,discount:.75,twofold:33,ambiguousTwofold:false});
 d.points.push(['2','30','']);assert.equal(projectFluxBasis(d,node).twofold,null);
 d.values.F5='2';d.processRoutes.nodes.push({...node,id:'n2'});assert.deepEqual(projectFluxBasis(d,node),{});
});
