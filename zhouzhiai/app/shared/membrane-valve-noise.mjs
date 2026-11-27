// The project can already record a valve specification. Only an explicit
// valve sizing pressure with units supplies the threshold for this check.
export function valveNoiseReview(model, noiseInput) {
 const clauses=String(model??'').normalize('NFKC').split(/[;,。\n]/).map(value=>value.trim());
 const pressureLabel=/^(?:本阀|该阀|比例调节阀|调节阀|阀门)?选型压力\s*[:=]?\s*/;
 const pressures=clauses.filter(value=>pressureLabel.test(value)).map(value=>{
  const match=value.replace(pressureLabel,'').match(/^(\d+(?:\.\d+)?)\s*(bar|MPa|kPa)$/i);
  if(!match)return null;
  return Number(match[1])*{bar:1,mpa:10,kpa:0.01}[match[2].toLowerCase()];
 });
 const sizingPressure=pressures.length&&pressures.every(p=>p!==null&&Number.isFinite(p)&&Math.abs(p-pressures[0])<1e-9)?pressures[0]:null;
 const noise=typeof noiseInput==='string'&&/^\d+(?:\.\d+)?$/.test(noiseInput.trim())?Number(noiseInput):null;
 const knownNoise=Number.isFinite(noise)?noise:null;
 const selection=clauses.filter(value=>/降噪|单级|两级|二级|多级/.test(value));
 const uncertain=clauses.some(v=>/待选|型号待确认|型式待确认|结构待确认/.test(v))||selection.some(v=>/候选|待|拟|或|是否|要求|建议|应选|备选/.test(v));
 const positive=selection.some(v=>/^(?:已选(?:用)?|已确认|厂家确认)?(?:两级|二级|多级)降噪(?:款|型)?(?:电动)?(?:比例)?(?:调节)?阀?$/.test(v));
 const negative=selection.some(v=>/^(?:已选(?:用)?|已确认|厂家确认)?(?:单级(?:降噪)?|非降噪|无降噪)(?:款|型)?(?:电动)?(?:比例)?(?:调节)?阀?$/.test(v));
 const confirmedStructure=uncertain||positive===negative?null:positive;
 let status='pending',reason='缺本阀唯一明确的选型压力；系统最高压力、法兰PN和阀前后压差不能代入。';
 if(sizingPressure!==null){
  if(sizingPressure<=40){status='not-applicable';reason='本阀选型压力未超过40bar。';}
  else if(confirmedStructure===false||knownNoise!==null&&knownNoise>=80){status='conflict';reason='本阀选型压力超过40bar，已填级数、降噪型式或厂家噪声指标与要求冲突。';}
  else if(confirmedStructure===true&&knownNoise!==null){status='pass';reason='已填写两级或多级降噪型，厂家指标小于80dB。';}
  else reason='本阀选型压力超过40bar，需要确认两级或多级降噪型及小于80dB的厂家指标。';
 }
 return {status,reason,sizingPressureBar:sizingPressure,manufacturerNoiseDb:knownNoise};
}
