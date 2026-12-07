// Read the RS research form independently of the project proposal. Labels guard
// against shifted rows. Only accept literal inputs; derived cells are recomputed.
export function readResearchForm(sheet,{put,warnings}){
 const text=a=>{
  const v=sheet.getCell(a).value;
  return (typeof v==='number'||typeof v==='string'?String(v):v?.richText?.map(t=>t.text).join('')||'').trim();
 };
 const at=(a,re)=>re.test(text(a).replace(/\s/g,''));
 if(!at('B38',/单套进料总量/ )||!at('E47',/选定膜壳数量/)||!at('B47',/设计膜通量/)||!at('B4',/^SW8040-/))
  throw Error('研发需求表版式或设备系列未匹配，请核实标准号和设计参数区。');
 const read=(scope,key,a,label,re,convert=x=>x)=>{
  if(!text(a))return;
  if(!at(label,re)){warnings.push(label+' 表头不匹配，未导入 '+a);return}
  const value=convert(text(a));if(value)put(scope,key,a,value);
 };
 for(const [k,a,l,re] of [
  ['B4','B4','A4',/标准号/],['B5','B5','A5',/设备名称/],['F2','F3','E3',/编制人/],
  ['B6','B31','A31',/共用/],['labDensity','C11','B11',/密度/],['labViscosity','C12','B12',/粘度/],['labChloride','F11','E11',/氯离子/],
  ['C20','C54','B54',/自控/],['C21','C55','B55',/触屏/],['C22','C56','B56',/正版/],['C23','C57','B57',/电气柜/],
  ['C19','C58','B58',/防爆/],['C25','C59','B59',/配置CIP罐/],['F19','C60','B60',/泵材质/],['F20','C61','B61',/电机/],['F21','C62','B62',/膜壳材质/],
  ['F24','C65','B65',/高压管路/],['F25','C66','B66',/透析管路/],['C40','F54','E54',/卫生型传感器/],['C35','F55','E55',/热水消毒/],
  ['C41','F56','E56',/电导率/],['C42','F57','E57',/pH/],['F39','F58','E58',/保温/],['F35','F59','E59',/清洗加药/],['F37','F60','E60',/pH加药/],['F38','F61','E61',/阻垢剂/],['F36','F62','E62',/杀菌剂/]
 ])read('global',k,a,l,re);
 for(const [k,a,l,re] of [
  ['deviceCount','F30','E30',/套数/],['C10','C38','B38',/进料总量/],['C11','C40','B40',/设计工作时间/],
  ['concentrationFactor','C42','B42',/浓缩倍数/],['C15','C45','B45',/加水体积/],['F7','C47','B47',/设计膜通量/],
  ['F10','F38','E38',/膜元件型号/],['F11','F39','E39',/膜元件面积/],['F13','F41','E41',/控温/],['F14','F42','E42',/设计工作压力/]
 ])read('node',k,a,l,re);
 read('node','B17','B52','A52',/设备等级/,v=>({A:'食品级',B:'卫生级',C:'工业级'})[v]);
 read('node','F12','F40','E40',/来料温度/,v=>/^\d+(\.\d+)?$/.test(v)?v:'');
 const mode=text('B32'),legend=/^[ABCDE]$/.test(mode)?text('E'+(32+'ABCDE'.indexOf(mode))):'';
 if(legend.startsWith(mode)&&/批次式|连续式/.test(legend)&&/停机清洗|在线清洗/.test(legend)){
  put('global','C8','B32',legend.includes('批次式')?'批次式':'连续式');
  put('global','C9','B32',legend.includes('在线')?'不停机 CIP':'停机 CIP');
 }
 const tank=at('B59',/配置CIP罐/)&&text('C59')==='需要'?text('D59'):'';
 const vol=tank.match(/^(\d+(?:\.\d+)?)\s*m[³3](?:[，,\s]|$)/i);
 if(vol)put('global','C7','D59',vol[1]);
 if(at('B42',/浓缩倍数/)&&+text('C42')>1)put('review','designBasis','C42','浓缩倍率');
 read('review','cores','F45','E45',/单膜壳装膜数/);
 read('review','shells','F47','E47',/选定膜壳数量/);
 const parallel=text('C50').match(/^内循环(\d+)支膜壳并联$/);
 if(parallel&&parallel[1]===text('F47')&&mode==='B'&&legend.includes('有内循环')&&at('B50',/排列布局/)){
  for(const [k,v] of Object.entries({loopGroups:'1',groupsA:'1',shellsA:parallel[1],groupsB:'0',shellsB:'0'}))put('review',k,'C50',v);
  read('review','loopFlowA','F49','E49',/要求膜壳流量/);
 }
 const notes=['研发标准号 '+text('B4'),text('B6'),legend,text('C50'),
  at('B12',/粘度/)&&text('C12')?'粘度 '+text('C12')+' '+text('D12'):'',
  at('E11',/氯离子/)&&text('F11')?'氯离子 '+text('F11')+' '+text('G11'):'',
  at('E40',/来料温度/)&&text('F40')?'提资来料温度 '+text('F40')+' ℃':'',
  at('B41',/设计清洗时间/)&&text('C41')?'设计清洗时间 '+text('C41')+' h':'',
  tank&&'CIP罐 '+tank,at('B64',/低压管路/)&&text('C64')?'低压管路材质 '+text('C64'):'',
  at('E66',/密封/)&&text('F66')?'密封件 '+text('F66'):'',text('B69')].filter(Boolean).join('\n');
 put('node','processRequirement','B6',notes,'B4、B6、B32、C50、温度、清洗及 B69 特殊要求');
 warnings.push('研发需求按选定卷式模块导入。标准号暂作项目名，客户、实际来料温度和供货条件请按项目核实。限值保留在工艺说明。');
}

// Cross-check the matching revision of the four side-entry research packages.
// The materials lists identify one exchanger in the internal loop, and one CIP
// tank per skid. The customer's two circulation tanks are outside that scope.
export const researchSeries={
  5:{checkDN:'DN40',bags:2,tank:1,area:4,conflict:''},
  8:{checkDN:'DN65',bags:3,tank:2,area:6,conflict:'需求表为 6 m²，材料清单和图纸为 5 m²'},
  12:{checkDN:'DN80',bags:4,tank:2,area:8,conflict:'需求及清单规格为 8 m²，清单备注要求 15 m²'},
  18:{checkDN:'DN100',bags:6,tank:3,area:10,conflict:'需求及清单规格为 10 m²，清单备注要求 15 m²'}
};
export function matchedSchedule(v,r){
 const id=String(v.processRequirement||'').match(/^研发标准号 (SW8040-8N40N1-V1H4\((5|8|12|18)\))-侧进并联-立式多级泵\s*$/m);
 if(!id||+r.shells!==+id[2]||+r.cores!==4||+r.groupsA!==1||+r.shellsA!==+r.shells||+r.loopGroups!==1||+r.loopFlowA!==12)return null;
 const match=compareStandard(v,r);
 return match&&match.name===id[1]&&v.C9==='停机 CIP'&&v.B17==='工业级'&&v.F21==='FRP'&&v.F19==='316L'&&v.F24==='316L'&&(match.eligible||match.shells===18&&match.capacityShortfall&&match.required===19)?{...researchSeries[match.shells],match}:null;
}
import {compareStandard} from '../shared/membrane-standard-design.mjs';

// Work on the export copy only. A changed pressure invalidates the paired
// 40 bar schedule, but never deletes a project edit from the saved draft.
export function detachPressureSchedule(node){
 const r=node.review?.values;
 if(!r||!(+node.values.F14>0)||+node.values.F14===40)return false;
 let changed=false;
 for(const i of [11,35,47]){
  const prefix='bom'+i,source=r[prefix+'Source']||'';
  const id=source.match(/^SW8040-8N40N1-V1H4\((5|8|12|18)\) 同标准号工艺材料清单/);
  if(!id)continue;
  const s=researchSeries[id[1]];
  const defaults={State:'配置',Count:String(i===11?s.bags:1),Source:source};
  if(i===35)Object.assign(defaults,{Material:'316L',Model:s.conflict?'面积待确认':s.area+' m²'});
  if(Object.entries(defaults).some(([k,v])=>r[prefix+k]&&r[prefix+k]!==v))
   throw Error('压力已变化，'+({11:'过滤器',35:'换热器',47:'止回阀'})[i]+'有人工修改，请先核对并更新本项目来源。');
  for(const k of Object.keys(defaults))delete r[prefix+k];
  changed=true;
 }
 return changed;
}
