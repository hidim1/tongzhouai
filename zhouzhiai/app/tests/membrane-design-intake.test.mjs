import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {analyzeStepOneFile,previewImport,applyImport} from '../server/membrane-step-one-files.mjs';
import {normalizeStepOne} from '../shared/membrane-step-one.mjs';
import {planProject} from '../server/membrane-network-plan.mjs';
import {networkCad} from '../server/membrane-network-cad.mjs';
import {routeDesign} from '../server/membrane-route-design.mjs';

async function form(overrides={}){
 const w=new ExcelJS.Workbook(),s=w.addWorksheet('测试提资');
 const cells={C2:'标准装备研发需求表',A4:'标准号',B4:'SW8040-8N40N1-V1H4(5)-侧进并联-立式多级泵',
  B32:'B',E33:'B：批次式运行停机清洗，有内循环',B38:'单套进料总量',C38:110,E30:'套数',F30:1,
  B40:'设计工作时间',C40:10,B42:'浓缩倍数',C42:10,B45:'加水体积',C45:0,B47:'设计膜通量',C47:15,
  E38:'膜元件型号',F38:'8040-V1',E39:'膜元件面积',F39:34,E40:'来料温度',F40:'＜45',E41:'控温',F41:'＜45',
  E42:'设计工作压力',F42:40,E45:'单膜壳装膜数',F45:4,E47:'选定膜壳数量',F47:5,E49:'要求膜壳流量',F49:12,
  B50:'排列布局',C50:'内循环5支膜壳并联',A52:'设备等级',B52:'C',B60:'泵材质',C60:'316L',
  B62:'膜壳材质',C62:'FRP',B65:'高压管路',C65:'316L',B59:'配置CIP罐',C59:'需要',D59:'1m³，配换热盘管',
  B69:'配置4㎡的列管式换热器。客户外围配套的物料循环罐体积≥50m³，数量2个',...overrides};
 for(const [k,v] of Object.entries(cells))s.getCell(k).value=v;
 return analyzeStepOneFile(await w.xlsx.writeBuffer(),'proposal');
}
const config={newType:'卷式纳滤'},empty=normalizeStepOne({});
function adopt(a,omit=''){
 const ids=previewImport(a,empty,config).rows.filter(x=>x.selected&&x.key!==omit).map(x=>x.id);
 return applyImport(a,empty,config,ids,true);
}
test('提资导入按表头及运行图例，匹配清单并回读生产和清洗图',async()=>{
 const d=adopt(await form()),p=planProject(d),m=p.modules[0].routeDesign;
 assert.equal(m.mode,'停机 CIP');assert.equal(m.volume,99);assert.equal(m.loop,60);
 assert.equal(m.filter,2);assert.equal(m.checkValve,true);assert.ok(m.cip&&m.coil&&m.customer);
 const cad=networkCad(d,p);assert.ok(cad.verify(cad.bytes).passed);
 assert.throws(()=>cad.verify(Buffer.from(cad.bytes.toString().replace('M01','X01'))));
 d.processRoutes.nodes[0].values.F14='16';
 const changed=planProject(d);assert.ok(changed.warnings.some(x=>x.includes('停用配套')));
 assert.ok(!changed.rows.some(x=>x.spec==='18.5kW'));assert.equal(d.processRoutes.nodes[0].review.values.bom11Count,'2');
});
test('错版、跨膜型及缺少提资依据不能套用配套清单',async()=>{
 await assert.rejects(form({B38:'其他'}),/版式/);
 const a=await form();assert.throws(()=>adopt(a,'processRequirement'),/提资工况/);
 assert.throws(()=>previewImport(a,empty,{newType:'中空超滤'}),/卷式/);
 const b=await form({C47:{formula:'1+14',result:15}});
 assert.ok(!b.records.some(x=>x.scheduleBasis||x.key==='F7'));
});
test('补水位置按本模块判断，不跨模块沿用项目描述',()=>{
 const d={values:{B31:'输料泵后补水，比例另核'},processRoutes:{nodes:[{},{}]}};
 const design=t=>routeDesign(d,{values:{processRequirement:t}},{},[]);
 assert.equal(design('无需输料泵后补水'),null);
 assert.equal(design('输料泵后补水，比例另核').water,true);
});
test('逐份核对透析总管止回阀，18 壳不沿用 8 壳口径',async()=>{
 for(const [n,feed,area,dn] of [[5,110,34,40],[8,175,34,65],[12,270,34,80],[18,400,32.5,100]]){
  const a=await form({B4:'SW8040-8N40N1-V1H4('+n+')-侧进并联-立式多级泵',C38:feed,F39:area,F47:n,C50:'内循环'+n+'支膜壳并联',C59:'不需要',B69:''});
  const node=adopt(a).processRoutes.nodes[0];
  const check={sourceKey:'cost-47',qty:1,spec:'DN'+dn};
  const design=routeDesign(empty,node,node.review.values,[check]);
  assert.equal(design.checkValve,true);assert.equal(check.spec,'DN'+dn);
  if(n===18)assert.ok(design.warnings.some(w=>w.includes('351')&&w.includes('19 壳')));
 }
});
test('控制方式取项目字段，配套测点只在同工况生效，改压或改控制方式不带入量程',async()=>{
 const d=adopt(await form({B54:'自控',C54:'触摸屏全自动',B61:'电机',C61:'变频电机',B66:'透析管路',C66:'316L'}));
 const plan=planProject(d),study=p=>p.rows.filter(x=>x.sourceKey?.startsWith('study-'));
 assert.equal(study(plan).length,7);
 assert.equal(study(plan).find(x=>x.sourceKey==='study-control').spec,'DN40，PN40');
 assert.equal(study(plan).filter(x=>x.name==='压力表').reduce((a,x)=>a+x.qty,0),6);
 assert.equal(study(plan).filter(x=>x.name==='压力传感器').reduce((a,x)=>a+x.qty,0),4);
 d.values.C20='触摸屏半自动';assert.equal(study(planProject(d)).length,0);
 d.values.C20='触摸屏全自动';d.processRoutes.nodes[0].values.F14='63';
 assert.equal(study(planProject(d)).length,0);
});
