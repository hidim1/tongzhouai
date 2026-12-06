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

test('混合分隔的仪表规格只带出唯一明确量程，保留人工采用的原文',async()=>{
  const {selectedCostSpec,projectCostSpec}=await import('../server/membrane-selected-cost-spec.mjs');
  assert.equal(selectedCostSpec('充油防震压力表','型号A,0-0.16MPa,G1/2，径向'),'0-0.16MPa');
  assert.equal(selectedCostSpec('温度传感器','型号B,0-100℃,G1/2，插深50mm'),'0-100℃');
  assert.equal(selectedCostSpec('温度计','轴向，-10至80°C,插深50mm'),'-10至80°C');
  assert.equal(selectedCostSpec('压力传感器','0-4MPa,G1/2，24V,4-20mA'),'0-4MPa');
  for(const raw of ['候选,0-4MPa','0-4MPa,待确认','设计压力，0-4MPa','0-4MPa,0-6MPa','PN25,过载0-4MPa'])
    assert.equal(selectedCostSpec('压力传感器',raw),'',raw);
  assert.equal(selectedCostSpec('温度计','清洗温度,0-80℃'),'');
  assert.equal(selectedCostSpec('压力表','0-1MPa，管段耐压待确认'),'0-1MPa');
  const raw='型号B,0-100℃,插深50mm';
  assert.equal(projectCostSpec({name:'温度传感器',costSpec:raw,inputDeclaration:{model:raw}}),'0-100℃');
  assert.equal(projectCostSpec({name:'温度传感器',costSpec:raw,confirmedRowId:'manual'}),raw);
  assert.equal(selectedCostSpec('泵','A,B'),'A,B');
});

test('仪表混排在原五表带出量程，仅刷新受影响的规模草稿，已采用版本须匹配原件',async t=>{
  const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
  const {createHash}=await import('node:crypto');
  const {normalizeStepOne}=await import('../shared/membrane-step-one.mjs');
  const {buildProjectEquipment}=await import('../server/membrane-project-equipment.mjs');
  const {projectDocumentFingerprint}=await import('../server/membrane-project-document-version.mjs');
  const {projectDocumentIsCurrent}=await import('../server/membrane-project-drawing.mjs');
  const {fillStepOneTemplate}=await import('../server/membrane-step-one-template.mjs');
  const {default:ExcelJS}=await import('exceljs');
  const hash=x=>createHash('sha256').update(x).digest('hex');
  const raw=JSON.parse(fs.readFileSync(new URL('./fixtures/auto-pipe-120m3.json',import.meta.url)));
  const template=fs.readFileSync(new URL('../server/templates/membrane-step-one/scale.xlsx',import.meta.url));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'instrument-pair-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const mixed of [false,true]){
    Object.assign(raw.processRoutes.nodes[0].review.values,{
      bom6Model:mixed?'仪表A,0-1MPa,G1/2':'0-1MPa',
      bom43Model:mixed?'仪表B,-10-90℃,插深50mm':'-10-90℃'
    });
    const draft=normalizeStepOne(raw),node=draft.processRoutes.nodes[0],ledger=buildProjectEquipment(draft,node);
    const fp=(kind,priorInstrumentFormat)=>projectDocumentFingerprint({kind,draft,ledger,nodeId:node.id,templateHash:hash(template),priorInstrumentFormat});
    assert.equal(fp('proposal',true),fp('proposal',false));
    assert.equal(fp('scale',true)!==fp('scale',false),mixed);
    const {bytes}=await fillStepOneTemplate(template,draft,'scale',{nodeId:node.id,originalSheetsOnly:true});
    const wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes);assert.equal(wb.worksheets.length,5);
    const rows=[];wb.getWorksheet('成本核算表').eachRow(r=>rows.push([r.getCell(1).text,r.getCell(2).text]));
    assert(rows.some(([n,v])=>n==='压力表'&&v==='0-1MPa'),JSON.stringify(rows.filter(r=>/压力/.test(r[0]))));
    assert(rows.some(([n,v])=>n==='温度传感器'&&v==='-10-90℃'),JSON.stringify(rows.filter(r=>/温度/.test(r[0]))));
    if(!mixed)continue;
    const doc=id=>{const file=path.join(dir,id);fs.writeFileSync(file,id);return {id,path:file,sha256:hash(id),kind:'scale',nodeId:node.id,fingerprint:fp('scale',true)}};
    const root=doc('root'),accepted=doc('accepted'),other=doc('other');
    accepted.costWriteback={listHash:'confirmed',rootScaleSha256:root.sha256};
    const p={stepOne:{draft,revision:3},stepOneFiles:{exports:[root,accepted,other],activeScaleDocumentId:root.id}};
    assert.equal(projectDocumentIsCurrent(p,root),false);
    p.stepOneFiles.activeScaleDocumentId=accepted.id;
    assert.equal(projectDocumentIsCurrent(p,accepted),true);
    assert.equal(projectDocumentIsCurrent(p,root),true);
    assert.equal(projectDocumentIsCurrent(p,other),false);
    const {adoptedScaleForDownload:read}=await import('../server/membrane-step-one-document-routes.mjs');
    const req={kind:'scale',originalSheetsOnly:true,nodeId:node.id,adoptedOnlyId:accepted.id};
    assert.equal(read(p,req),null);
    p.stepOneFiles.activeNodeId=node.id;
    assert.equal(read(p,req),accepted);
    for(const change of [{nodeId:'other'},{kind:'proposal'},{originalSheetsOnly:false},{adoptedOnlyId:other.id}]){
      assert.equal(read(p,{...req,...change}),null);
    }
    fs.appendFileSync(root.path,'changed');
    assert.equal(read(p,req),null);
    assert.equal(projectDocumentIsCurrent(p,accepted),false);
  }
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
