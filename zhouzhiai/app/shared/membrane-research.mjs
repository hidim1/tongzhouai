// 同舟 CT98A V2212、CT98SS V2509，第 2 页有效面积，第 3 页结构及温压限制。
const areas = {
  8040: [34,32.5,26,20,18], 8038: [34,32.5,26,20,18],
  8338: [37.5,36,31,24,20], 6338: [20,null,15.9,13.8,10.8],
  4040: [8.4,null,6.7,5,3.9], '4040X': [8.9,null,7.1,5.3,4.1],
  3838: [7.3,null,5.6,3.9,3.7], 2540: [2.5,null,1.8,1.5,1.2],
  1812: [0.4,null,0.3,null,null]
};
const channels = {V1:0,V2:1,V3:2,E3:2,Y4:3,Y5:4};
const limits = {B:[35,35],N:[40,40],T:[55,50]};
const hotPressure = new Map([[5,50],[10,50],[15,50],[20,50],[25,50],[30,50],[35,45],[40,40],[45,35],[50,32],[55,30]]);
export function productData(model) {
  const code = String(model||'').normalize('NFKC').trim().toUpperCase();
  const match = /^(CT98A|CT98SS)[ _-]+(\d{4}X?)[ _-]*([FC][BNT])?[ _-]+(V[123]|E3|Y[45])$/.exec(code);
  if (!match) return null;
  const [,film,size,structure,channel] = match;
  const area = areas[size]?.[channels[channel]] ?? null;
  return {film,size,structure,channel,area,source:film+(film==='CT98A'?' V2212':' V2509')+' 第2–3页'};
}

// Keep provenance separate from the editable cell. An independent manual area always wins.
export function syncProductArea(node) {
  if (node.type!=='卷式纳滤') return;
  node.review??={};
  const {values,review}=node;
  const linked=review.productArea;
  const area=productData(values.F10)?.area;
  if (linked && values.F11===linked) delete values.F11;
  delete review.productArea;
  if (!String(values.F11||'').trim() && area) {
    values.F11=String(area);
    review.productArea=values.F11;
  }
}
export function productCheck(values) {
  const data=productData(values.F10);
  if (!data) return null;
  const messages=[],conflicts=[];
  if (!data.area) messages.push('该尺寸与流道组合的面积待确认');
  else if (values.F11 && Number(values.F11)!==data.area) conflicts.push('所填面积与产品表 '+data.area+' m²/支不同，请核对版本');
  if (!data.structure) messages.push('缺结构代码，温压限制待确认');
  else {
    const [maxTemp,maxBar]=limits[data.structure[1]];
    const span=/^\s*(\d+(?:\.\d+)?)(?:\s*(?:-|~|～|–|—|至)\s*(\d+(?:\.\d+)?))?\s*(?:℃|°C)?\s*$/i.exec(String(values.F13||''));
    const temp=span?Number(span[2]||span[1]):null;
    const pressure=Number(values.F14);
    if (temp>maxTemp) conflicts.push('控温上限超过结构上限 '+maxTemp+' ℃');
    if (pressure>maxBar) conflicts.push('设计最高压力超过结构上限 '+maxBar+' bar');
    if (temp===maxTemp && pressure===maxBar) conflicts.push('最高温度和最高压力不能同时使用');
    if (data.structure[1]==='T') {
      const bar=hotPressure.get(temp);
      if (bar) {
        messages.push(temp+' ℃ 对应操作压力上限 '+bar+' bar');
        if (pressure>bar) conflicts.push('若最高温压同时出现将超限，请核对分工况压力');
      } else messages.push('温压组合待确认');
    }
  }
  return {...data,messages,conflicts};
}

// TZ-RS-13 V1.0 正文第8、11页。流量顺序为设计、推荐、最低，逐堆显示。
const pumpFlows={
  ed:{120:[12,5.8,4.6],200:[12,9.6,7.6],600:[30,29,23]},
  bmed:{320:[[22,18,14],[18,14,10]],480:[[35,32,22],[26,22,16]]}
};
// TZ-RS-13 §六. Each pump can feed a different number of parallel stacks.
// The auxiliary rows include two-path notation and cannot be treated as scalar flows.
export const parallelCircuits={
  ed:[['dilute','淡水','淡/浓水泵'],['concentrate','浓水','淡/浓水泵']],
  bmed:[['salt','盐水','盐水泵'],['acid','酸液','酸/碱泵'],['base','碱液','酸/碱泵']]
};
function parallelDuty(kind,values,flows){
  const stacks=Number(values.pub_stacks),perPump=[],warnings=[];
  for(const [key,medium,group] of parallelCircuits[kind]){
    const raw=String(values['pub_parallel_'+key]??'').trim();
    if(!raw)continue;
    const count=Number(raw);
    if(!Number.isSafeInteger(count)||count<1){warnings.push(medium+'单泵并联堆数须为正整数。');continue;}
    if(!Number.isSafeInteger(stacks)||stacks<1){warnings.push('请核实同时运行膜堆数后再计算单泵流量。');continue;}
    if(count>stacks){warnings.push(medium+'单泵并联堆数超过同时运行膜堆数，请核实。');continue;}
    if(!flows)continue;
    const [design,recommended,minimum]=flows[group].map(q=>Number((q*count).toFixed(6)));
    perPump.push({medium,count,design,recommended,minimum});
  }
  return {scope:'单堆流量。仅同一台泵向多堆并联供液时，按该回路所供堆数折算。'+
    (kind==='ed'?'一次通过脱盐不设淡、浓水循环泵。':'极水、隔水保留原表分路数值。'),
    unit:'m³/h',perPump,warnings:[...new Set(warnings)]};
}
export function electricDesign(kind,values) {
  if (!['ed','bmed'].includes(kind)) return null;
  const pairs=Number(values.pub_pairs);
  if (!Number.isSafeInteger(pairs)||pairs<1) return null;
  const voltage=pairs*(kind==='ed'?1:2)+20;
  const row=pumpFlows[kind][pairs];
  let flows=null;
  if (row) flows=kind==='ed'
    ? {'淡/浓水泵':row,'极水/隔水泵':[6,3.2,3]}
    : {'盐水泵':row[0],'酸/碱泵':row[1],'极水/隔水泵':[6,'2.2×2','2×2']};
  return {pairs,voltage,flows,hydraulics:parallelDuty(kind,values,flows),source:'TZ-RS-13 V1.0 正文第8–11页'};
}
