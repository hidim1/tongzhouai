// RS2501 侧进并联、立式多级泵。逐项比对研发规模表、规模计算书和工艺材料清单。
// 每个工作点按 m³/h、m、kW 排列。版本不一致的位置留空。
const standards = [
  {shells:5,feed:110,area:34,pumps:[[32,40,5.5],[32,138,18.5],[32,225,30],[60,29,7.5]]},
  {shells:8,feed:175,area:34,pumps:[[50,40,11],[50,163,37],[50,189,45],[100,28.4,11]],warning:'流程图含不同泵配置，试算按规模表与材料清单一致的组合，须核对图纸版本。'},
  {shells:12,feed:270,area:34,pumps:[[80,37.5,11],[80,null,null],[80,null,null],[150,null,null]],
    warning:'增压泵组合及循环泵版本不一致。循环泵分别为 28.2 m / 15 kW 和 35 m / 22 kW，待确认。'},
  {shells:18,feed:400,area:32.5,pumps:[[110,null,15],[110,55,22],[110,281,110],[220,34,30]],
    warning:'原表排列有 14 和 18 两种记录，输料泵扬程有 39.5 和 39.6 m 两个值。18 壳在给定通量下仅能处理 351 m³ 滤液，目标为 360 m³，需重新核算。'}
];
// 20250912 路核算表单，304、316L 两页。仅用于单组标准配置预算。
export function loopAllowance({material,pressure,size,shells,valves}) {
  if(!Number.isSafeInteger(shells)||shells<1||!Number.isSafeInteger(valves)||valves<0)return null;
  if(!['304','316L'].includes(material)||!['PN16','PN25','PN40'].includes(pressure))return null;
  const sizes=[40,50,65,80,100,125,150,200,250,300,350,400,450];
  const index=sizes.findIndex(n=>'DN'+n===size);
  if(index<0||(pressure==='PN40'&&index>7)||(material==='316L'&&pressure!=='PN40'&&index===0))return null;
  const base=pressure==='PN16'&&material==='316L'&&index>1?6:8;
  return {base,flanges:base+2*valves,clamps:4*shells,source:'20250912 路核算表单 '+material+'材质 '+pressure+' '+size+' 单组预算，安装量待核图'};
}

export function seriesDuty(name,shells){
  const row=standards.find(s=>s.shells===shells&&s.shells<=12&&name==='SW8040-8N40N1-V1H4('+shells+')');
  return row?{rated:row.pumps[3][0],required:12*shells}:null;
}
export const standardPumpKeys=Array.from({length:4},(_,i)=>['Flow','Head','Power'].map(k=>'pump'+i+k)).flat();
// 四套研发需求表及规模表 F40、F41 均为严格小于 45 ℃。只判断来料与生产控温。
function productionTemperature(raw) {
  const input=String(raw??'').normalize('NFKC').trim();
  if(/\d\s+\d/.test(input))return 'unknown';
  const text=input
    .replace(/(?<=\d)\s*(?:°\s*C|摄氏度|度)/gi,'').replace(/\s+/g,'')
    .replace(/≤/g,'<=').replace(/−/g,'-');
  const number='([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+))';
  const limit=(upper,strict=false)=>upper<45||(strict&&upper===45)?'ok':'outside';
  let m=text.match(new RegExp('^'+number+'$'));
  if(m)return limit(Number(m[1]));
  m=text.match(new RegExp('^'+number+'±'+number+'$'));
  if(m&&Number(m[2])>=0)return limit(Number(m[1])+Number(m[2]));
  m=text.match(new RegExp('^'+number+'(?:[-–—~至到])'+number+'$'));
  if(m&&Number(m[1])<=Number(m[2]))return limit(Number(m[2]));
  const lowerBound=number+'(<=?)(?:T|温度)';
  const upperOperator='(<=?|低于|小于|不高于|不超过|小于等于)';
  m=text.match(new RegExp('^(?:'+lowerBound+'|(?:T|温度|来料温度|设计控温范围)?)'+upperOperator+number+'$','i'));
  if(m){
    const upper=Number(m[4]),strict=['<','低于','小于'].includes(m[3]);
    if(m[1]!==undefined&&(Number(m[1])>upper||(Number(m[1])===upper&&(strict||m[2]==='<'))))return 'unknown';
    return limit(upper,strict);
  }
  return 'unknown';
}

export function compareStandard(v,r) {
  if (v.C8!=='批次式'||Number(v.F14)!==40||!/^8040[-_ ]V1$/i.test(v.F10?.trim()||'')||
      Number(v.C11)!==10||Number(v.F7)!==15||Number(v.C15)!==0||
      !String(v.C15??'').trim()) return null;
  const correctBasis=r.designBasis==='回收率'?Number(v.C12)===90:r.designBasis==='浓缩倍率'&&Number(v.concentrationFactor)===10;
  if (!correctBasis) return null;
  const row=standards.find(s=>s.feed===Number(v.C10)&&s.area===Number(v.F11));
  if (!row) return null;
  const name='SW8040-8N40N1-V1H4('+row.shells+')';
  const target=row.feed*0.9;
  const required=Math.ceil(target*1000/10/15/row.area/4);
  const limit=String(v.processRequirement||'').match(/^提资来料温度 ([^\n]+) ℃$/m)?.[1];
  const temperatures=[v.F12||limit,v.F13].map(productionTemperature);
  const temperatureIssue=temperatures.includes('outside')?'来料温度和设计控温范围均须低于 45 ℃，当前条件超出标准方案。':
    temperatures.includes('unknown')?'来料温度或设计控温上限待确认，暂不套用标准方案。':'';
  const incompatible=!!temperatureIssue||!!(limit&&productionTemperature(limit)!=='ok')||(v.C9&&v.C9!=='停机 CIP')||/不(?:另)?配(?:置)?第二台增压泵/.test(v.processRequirement||'')||r.selectionHighSolids==='是'||r.selectionHotSanitation==='是'||
    (r.selectionApplication&& !['工业物料','待确认'].includes(r.selectionApplication))||
    (v.B17&&v.B17!=='工业级')||(v.F21&&v.F21!=='FRP')||
    [v.F19,v.F23,v.F24].some(material=>material&&material!=='316L')||
    (r.sel_operationProfile&&/无内循环|连续/.test(r.sel_operationProfile));
  const layout={cores:4,shells:row.shells,loopGroups:1,groupsA:1,shellsA:row.shells,groupsB:0,shellsB:0,loopFlowA:12};
  const conflicts=Object.entries(layout).filter(([key,value])=>r[key]?.trim()&&Number(r[key])!==value);
  const compatible=!incompatible&&!conflicts.length;
  return {...row,name,required,layout,temperatureIssue,eligible:compatible&&required<=row.shells,...(compatible&&required>row.shells?{capacityShortfall:true}:{})};
}
export function standardProposals(v,r,adopted) {
  const match=compareStandard(v,r);
  if (!match?.eligible || adopted!==match.name) return null;
  const values={...match.layout};
  const pending=[];
  for(const [i,pump] of match.pumps.entries()){
    const prefix='pump'+i;
    if (!pump) {pending.push(prefix);continue;}
    if(pump.includes(null))pending.push(prefix);
    const point={Flow:pump[0],Head:pump[1],Power:pump[2]};
    if (r[prefix+'Model']?.trim()||Object.entries(point).some(([key,value])=>r[prefix+key]?.trim()&&Number(r[prefix+key])!==value)
       ||(r[prefix+'Count']?.trim()&&Number(r[prefix+'Count'])!==1)){
      pending.push(prefix);
      continue;
    }
    for(const [key,value] of Object.entries(point)) if(value!==null)values[prefix+key]=value;
    if(i<3)values[prefix+'Count']=1;
  }
  return {values,pending,source:match.name+' 研发规模表第81–84行及工艺材料清单第8–11行，按已选标准方案试算'};
}
