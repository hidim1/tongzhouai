import test from 'node:test';
import assert from 'node:assert/strict';
import {coilCostSpecs} from '../server/membrane-coil-cost-spec.mjs';

test('historical coil BOM format distinguishes size and design duty from rated class', () => {
  assert.deepEqual(coilCostSpecs({F10:'8040（厂家型号待确认）',F14:25},{cores:4,housingRating:40}), {
    element:'8040', housing:'8040-4-400psi'
  });
  assert.equal(coilCostSpecs({F10:'8040 或 4040'},{}).element,'膜元件规格待确认');
  assert.equal(coilCostSpecs({F10:'8040',F14:40},{cores:4,housingRating:25,housingBasis:'厂家图纸 A'}).housing,
    '8040-4（额定25 bar，低于设计压力）');
});

test('explicit coil model, manual edits and documented housing model survive costing', () => {
  const model='DS99K-8040CT-V3';
  const review={cores:4,sel_product:model,sel_manufacturerVersion:'样本 A',sel_basis:'本项目选型单',sel_materialConditions:'已核对'};
  assert.equal(coilCostSpecs({F10:model},review).element,model);
  assert.deepEqual(coilCostSpecs({F10:model},{...review,bom29Model:'8040',bom30Model:'8040-4-600PSI'}),
    {element:'8040',housing:'8040-4-600PSI'});
});

test('industrial FRP housing records design duty without deriving a PSI class', () => {
  for(const [bar,psi] of [[6.89,100],[6.89475729316836,100],[6.895,200],[20,300],[25,400],[40,600],[63,1000],[100,1500]]){
    const result=coilCostSpecs({F10:'8040',F21:'FRP',F14:bar},{cores:4});
    assert.equal(result.housing,'8040-4-'+psi+'psi');
  }
});

test('a project-confirmed rating or an explicit project model is retained', () => {
  const values={F10:'8040',F21:'FRP',F14:25};
  assert.equal(coilCostSpecs(values,{cores:4,housingRating:40,housingBasis:'膜壳图纸 A'}).housing,'8040-4（额定40 bar）');
  assert.equal(coilCostSpecs(values,{cores:4,bom30Model:'8040-4-600PSI'}).housing,'8040-4-600PSI');
  assert.match(coilCostSpecs({...values,F14:''},{cores:4}).housing,/额定档待确认/);
});

test('the cost-sheet specification column shows selected values and preserves a confirmed edit verbatim', async () => {
  const {selectedCostSpec,projectCostSpec}=await import('../server/membrane-selected-cost-spec.mjs');
  assert.equal(selectedCostSpec('膜壳','8040-4（额定档待确认）'),'8040-4');
  assert.equal(selectedCostSpec('膜壳','8040-4-400psi'),'8040-4-400psi');
  assert.equal(selectedCostSpec('压力表','0-1.6MPa（候选），管段耐压PN25'),'');
  assert.equal(selectedCostSpec('压力表','0-1MPa，管段耐压PN25'),'0-1MPa');
  assert.equal(selectedCostSpec('自动阀门','DN50，承压待确认'),'DN50');
  assert.equal(selectedCostSpec('流量传感器','排除电磁型'),'按设计');
  assert.equal(projectCostSpec({name:'管路',costSpec:'按设计，PN25'}),'按设计，PN25');
  assert.equal(projectCostSpec({confirmedRowId:'row-1',name:'泵',costSpec:'X-2；G1/4'}),'X-2；G1/4');
});

test('拟设液位信号只有确认独立供货才进入成本表',async()=>{
  const {costListIncludes,selectedCostSpec}=await import('../server/membrane-selected-cost-spec.mjs');
  const level=source=>({partIds:['cipLevel'],inputDeclaration:{state:'配置',quantity:1,source}});
  for(const source of ['', '罐体自带', '尚未确认独立供货', '不需要单独供货'])assert.equal(costListIncludes(level(source)),false);
  assert.equal(costListIncludes(level('供货边界表：我方独立供货')),true);
  assert.equal(costListIncludes({levelSupplyScope:'signal-only'}),false);
  assert.equal(costListIncludes({levelSupplyScope:'separate'}),true);
  assert.equal(selectedCostSpec('温度传感器','PN25；30℃；0-1MPa'),'');
  assert.equal(selectedCostSpec('温度传感器','-10-80℃；管段耐压PN25'),'-10-80℃');
  assert.equal(selectedCostSpec('压力传感器','PN25；耐压0-4MPa'),'');
  assert.equal(selectedCostSpec('自动阀门','按设计（待确认）'),'按设计');
});
