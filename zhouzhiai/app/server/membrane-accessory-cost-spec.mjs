import {hasPressureMeasurementRange,pressureInstrumentTypes} from './membrane-pressure-instrument.mjs';
// Display conventions of the original cost sheet. The engineering specification,
// pressure envelope, material compatibility and connection checks stay in the ledger.
const valveCodes=new Set(['VP','VB','VC','VG','VS','VR','SV','VE']);
const flowCodes=new Set(['FI','FT','FIT']);
const measuringCodes=new Set(['PI','PT','PIT','TI','TT','TIT','LT','LIT','LI','CIT','YIT','DIT','NIT','ORP']);
function kindOf(type,name){
 if(valveCodes.has(type)||/阀/.test(name))return 'line';
 if(flowCodes.has(type)||/流量(?:计|仪|传感器|测点|监测)/.test(name))return 'flow';
 if(measuringCodes.has(type)||/压力表|压力传感器|温度计|温度传感器|液位|电导率|pH传感器/.test(name))return 'meter';
}
function shortRange(value){
 // Normalize typography only when the entire clause is a measurement range.
 return value.replace(/^(?:量程[：:]?\s*)?([+−-]?\d+(?:\.\d+)?)\s*[-–—~～至]\s*([+−-]?\d+(?:\.\d+)?)\s*(MPa|kPa|Pa|bar|psi|℃|°C|m³\/h|m|mm)(\s*\((?:g|a|abs)\))?$/i,
  (_,lo,hi,unit,datum)=>lo+'-'+hi+(unit==='°C'?'℃':unit)+(datum?.trim()||''));
}
// Only the stated instrument span qualifies. Operating temperatures and
// provisional candidates can appear in the same engineering description.
export function hasDeclaredTemperatureSpan(type,...values){
 if(!['TI','TT','TIT'].includes(type))return false;
 return values.some(value=>String(value||'').split(/[；;，,]/).some(clause=>{
  const match=clause.trim().match(/^(?:量程[：:]?\s*)?([+−-]?\d+(?:\.\d+)?)\s*(?:[-–—~～]|至)\s*([+−-]?\d+(?:\.\d+)?)\s*(?:℃|°C)$/i);
  return match && Number(match[2].replace('−','-'))>Number(match[1].replace('−','-'));
 }));
}
export function accessoryCostSpec({type,name='',declared='',range='',candidate='',size='',pressure='',pressureLabel='管段耐压',pendingValvePressure=false,conflict=false}){
 const kind=kindOf(type,name);
 if(!kind)return undefined;
 const explicit=String(declared).trim();
 const parts=explicit?[shortRange(explicit)]:[];
 const measuresPressure=pressureInstrumentTypes.has(type)||/压力表|压力传感器|压力式液位/.test(name);
 if(measuresPressure&&range&&!hasPressureMeasurementRange(range))range='';
 if(range&&!explicit.includes(range)&&!parts.includes(shortRange(range)))parts.push(shortRange(range));
 if(kind==='meter'){
  const hasRange=measuresPressure?hasPressureMeasurementRange(...parts):parts.some(s=>/[+−-]?\d+(?:\.\d+)?\s*(?:[-–—~～]|至)\s*[+−-]?\d+(?:\.\d+)?\s*(?:MPa|kPa|Pa|bar|psi|℃|°C|mm|m|%|pH|μS|mS|mg|g)/i.test(s));
  if(!hasRange&&!parts.some(s=>s.includes('量程待确认')))parts.push(candidate?shortRange(candidate)+'（候选）':'量程待确认');
  if(pressure&&!parts.some(s=>s.includes(pressureLabel+pressure)))parts.push(pressureLabel+pressure);
  if(conflict)parts.push('接口或等级待核');
  return parts.join('，');
 }
 // Include real inlet/valve connection sizes only. A meter tapping does not
 // acquire the main pipe DN, and a calculated reference is never a confirmed PN.
 const hasToken=value=>parts.some(s=>s.split(/[，,；;\s/]+/).includes(value));
 if(size&&!hasToken(size))parts.push(size);
 if(!parts.length&&pressure)parts.push('按设计');
 if(pressure&&!hasToken(pressure))parts.push(pressure);
 if(!parts.length)parts.push('按设计（待确认）');
 if(pendingValvePressure&&!pressure&&size&&!/PN\s*\d/i.test(explicit))parts.push('承压待确认');
 if(conflict&&!parts.some(s=>s.includes('待核')))parts.push('接口或等级待核');
 return parts.join('，');
}
