import {DxfWriter,point3d,Units,Attrib,SeqEnd} from '../../server/vendor/dxf-writer-2.10.1/index.mjs';
import fs from 'node:fs';
import JSZip from 'jszip';
import {fillStepOneTemplate} from '../../server/membrane-step-one-template.mjs';
import {normalizeStepOne} from '../../shared/membrane-step-one.mjs';
const pair=(k,v)=>k+'\n'+v+'\n';
export function sourceDraft(pressure='63'){
 const d=JSON.parse(fs.readFileSync(new URL('../fixtures/auto-pipe-120m3.json',import.meta.url))),n=d.processRoutes.nodes[0];
 d.values.B4='高压回填验证'+pressure;d.values.B31='';d.values.labProcess='工业物料；批次式、停机清洗，1组内循环。软件测试填写，非客户工程选型。';n.values.processRequirement='软件功能验证输入，非客户工程：工业物料，批次式、停机CIP、一组内循环。客户供生产料罐；我方常压清洗罐1个、3m³。图示2支膜壳，每壳6芯；进料泵和增压泵各1台、流量60m³/h；循环泵1台、32m³/h。进料泵扬程明确40m；其余泵扬程、厂家型号、功率和联锁缺资料，待确认。';n.values.F14=pressure;n.values.deviceCount='1';n.review={values:{}};n.values.designCapacity='';n.values.C12='75';
 n.values.C10='120';n.values.C11='8';n.values.F7='30';n.values.F10='DS99K-8040CT-V3';n.values.F11='37';n.values.C15='12';n.values.concentrationFactor='5';for(const k of ['F23','F24','F25'])n.values[k]='316L';
 return normalizeStepOne(d);
}
export async function plainProposal(pressure='63'){
 const d=sourceDraft(pressure),template=fs.readFileSync(new URL('../../server/templates/membrane-step-one/proposal.xlsx',import.meta.url)),out=await fillStepOneTemplate(template,d,'proposal',{originalSheetsOnly:true}),zip=await JSZip.loadAsync(out.bytes);
 zip.remove('customXml/zhouzhi-project-equipment.xml');zip.file('_rels/.rels',(await zip.file('_rels/.rels').async('string')).replace(/<Relationship\b[^>]*\bId="rIdZhouzhiProjectEquipment"[^>]*\/?\s*>/g,''));
 return{draft:d,bytes:await zip.generateAsync({type:'nodebuffer'})};
}
export function plainDrawing({pressure='63',duplicate=false,missingCores=false,missingCondition=false,multiple=false,conflict=false,extraEquipment=false}={}){
 const d=new DxfWriter();d.setUnits(Units.Millimeters);for(const layer of ['FRAME','TEXT','EQUIPMENT'])d.addLayer(layer,7,'CONTINUOUS');
 for(const name of ['泵','自动阀','压力表','膜壳','过滤器','罐','管段'])d.addBlock(name).addCircle(point3d(0,0),2,{layerName:'0'});
 const note=(value,x,y)=>d.addText(point3d(x,y),3,value,{layerName:'TEXT'});
 const put=(name,tag,x,y,attributes={})=>{const insert=d.addInsert(name,point3d(x,y),{layerName:'EQUIPMENT'});insert.attributesFollowFlag=1;for(const [key,value]of Object.entries({...tag?{TAG:tag}:{},...attributes}))d.modelSpace.addEntity(new Attrib(point3d(x,y),1,key,String(value),{visible:false,layerName:'TEXT'}));d.modelSpace.addEntity(new SeqEnd()).ownerBlockRecord=insert.handle;};
 for(let view=0;view<(multiple?2:1);view++){
  const dx=view*600;d.addLWPolyline([[dx,0],[dx+420,0],[dx+420,297],[dx,297]].map(([x,y])=>({point:{x,y}})),{layerName:'FRAME',flags:1});
  note('工业卷式膜工艺流程图（软件输入验证）',dx+190,20);note('项目名称=高压回填验证'+pressure,dx+10,280);note('设计最高压力='+(conflict?String(Number(pressure)+1):pressure)+'bar',dx+10,270);note('回收率='+(conflict?'85':'75')+'%',dx+10,260);note('设计依据=回收率',dx+10,250);note('设计处理量=15',dx+10,240);note('应用类型=工业物料',dx+10,230);if(!missingCondition)note('进料质量一般或污染重=否',dx+10,220);
  const steel={MATERIAL:'316L'},low={...steel,SPEC:'DN50 / PN25'},high={...steel,SPEC:'DN100 / PN'+pressure};
  put('自动阀','S1VP2001',dx+40,170,low);put('泵','S1PK3001',dx+90,170,{...low,FLOW:'60',HEAD:'40'});put('过滤器','S1FB4001',dx+140,170,low);put('泵','S1PK5001',dx+190,170,{...high,FLOW:'60'});put('泵','S1PK6001',dx+240,170,{...high,FLOW:'32'});
  put('膜壳','S1FM6001',dx+300,170,{MATERIAL:'FRP',PN:pressure,...!missingCores?{CORES:'6'}:{}});put('膜壳','S1FM6002',dx+350,170,{MATERIAL:'FRP',PN:pressure,...!missingCores?{CORES:'6'}:{}});
  put('自动阀','S1VC7101',dx+300,120,high);put('自动阀','S1VP8101',dx+350,120,low);put('罐','S1TK1001',dx+90,90,{...steel,SPEC:'3m³'});put('自动阀','S1VP1001',dx+140,90,low);put('压力表','S1PI5001',dx+190,190,{...steel,PN:pressure});put('罐','S0TK2001',dx+35,90,{SPEC:'客户自有罐'});
  put('管段',null,dx+270,120,{...steel,DN:'DN100',PN:'PN'+pressure,FROM_TAG:'S1PK6001',TO_TAG:'S1VC7101'});
  if(extraEquipment){put('泵','S1ST1001',dx+160,75,{MATERIAL:'316L'});put('压力表','S1CIT8101',dx+355,105,{MATERIAL:'316L',PN:'25'});}if(duplicate)put('自动阀','S1VP8101',dx+365,120,low);
 }
 return Buffer.from(d.stringify());
}
