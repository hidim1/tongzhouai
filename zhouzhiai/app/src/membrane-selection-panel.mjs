import {evaluateCoilSelection,selectionFields,selectionInputIssues} from '../shared/membrane-selection-engine.mjs';
import {pressureDutyFields} from '../shared/membrane-pressure-duty.mjs';
const labels={pass:'已核对',conflict:'冲突',pending:'待确认',recommendation:'候选/建议','not-applicable':'未触发'};
const pressureKeys=new Set(['density',...pressureDutyFields.map(field=>field.key)]);
const pressureCheck=check=>check.id.startsWith('pressure-duty-')||check.id.startsWith('input-')&&pressureKeys.has(check.key);
export function mountSelectionPanel(root,pressureRoot,state,onChange,prefix=''){
 const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;},controls=new Map();
 const intro=el('p','按本模块明确条件筛选；不填写的条件保留待确认。候选只满足所列规则，不代表厂家定型。');intro.className='m-review-help';root.append(intro);
 const condition=el('details'),summary=el('summary','选型条件（按需填写）');condition.append(summary);root.append(condition);
 const makeGrid=()=>{const grid=el('div');grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:8px;padding:8px 0';return grid;};
 const grid=makeGrid();condition.append(grid);
 const pressure=el('details'),pressureGrid=makeGrid(),pressureResults=el('div');
 const pressureHelp=el('p','在卷式膜泵选型填写有依据的实际工况扬程。量程需核对生产和清洗的工作压力及短时峰值。');
 pressureHelp.className='m-review-help';
 pressureResults.setAttribute('aria-live','polite');
 pressure.append(el('summary','压力测点与量程'),pressureHelp,pressureGrid,pressureResults);
 pressureRoot.append(pressure);
 for(const field of selectionFields){const wrap=el('div'),caption=el('span',field.label+(field.unit?'（'+field.unit+'）':''));caption.style.cssText='display:block;font-size:11px;margin-bottom:4px';wrap.append(caption);let input;
  if(field.options){input=el('div');input.className='m-choice';for(const option of field.options){const label=el('label'),box=el('input');box.type='checkbox';box.value=option;box.checked=state[field.key]===option;box.setAttribute('aria-label',field.label+'：'+option);label.append(box,el('span',option));input.append(label);box.addEventListener('change',()=>{state[field.key]=box.checked?option:'';for(const sibling of input.querySelectorAll('input'))sibling.checked=sibling.value===state[field.key];onChange();});}}
  else{input=el('input');input.type=field.type;input.value=state[field.key]||'';input.placeholder='待确认';input.style.cssText='box-sizing:border-box;width:100%;padding:5px;border:1px solid #d5e3ec;border-radius:4px;font:inherit;background:#fff';if(field.type==='number'){input.step='0.1';input.min=String(field.min??0);if(field.max!==undefined)input.max=String(field.max);}input.addEventListener('input',()=>{state[field.key]=input.value;onChange();});}
  input.id=prefix+'m-review-'+field.key;input.setAttribute('aria-label',field.label);wrap.append(input);const error=el('small');error.className='m-review-error';error.hidden=true;wrap.append(error);if(field.hint){const hint=el('small',field.hint);hint.className='m-review-help';wrap.append(hint);}(pressureKeys.has(field.key)?pressureGrid:grid).append(wrap);controls.set(field.key,{field,wrap,input,error});
 }
 const status=el('p');status.className='m-review-status';status.setAttribute('aria-live','polite');root.append(status);
 const list=el('div');root.append(list);
 function format(value){return typeof value==='number'?Number(value.toFixed(3)).toString():String(value??'');}
 function update(values,notes,caseLinks,standardName){const issues=new Map(selectionInputIssues(state).map(i=>[i.key,i.message]));for(const[key,item]of controls){item.wrap.hidden=!!item.field.when&&state[item.field.when[0]]!==item.field.when[1];item.error.textContent=issues.get(key)||'';item.error.hidden=!issues.has(key);item.input.setAttribute('aria-invalid',String(issues.has(key)));}
  const result=evaluateCoilSelection(values,state,notes,{caseLinks,standardName});status.textContent='已接入 '+result.checks.length+' 项条件核对 · '+result.hardConflicts.length+' 项明确冲突 · '+(result.counts.pending||0)+' 项待确认';status.classList.toggle('is-warning',!!result.hardConflicts.length);list.replaceChildren();pressureResults.replaceChildren();
  for(const check of result.checks){if(check.status==='not-applicable')continue;const detail=el('details');detail.style.cssText='padding:6px 0;border-bottom:1px solid #e2ebf0';const head=el('summary',labels[check.status]+' · '+check.label+(check.value===null||check.value===undefined?'':'：'+format(check.value)+(check.unit?' '+check.unit:'')));if(check.status==='conflict'){head.style.color='#bd2a2a';head.style.fontWeight='600';detail.open=true;}detail.append(head);const reason=el('p',check.reason);reason.className='m-review-help';detail.append(reason);
   if(check.candidates?.length){const table=el('table');table.className='m-review-grid';for(const candidate of check.candidates){const row=el('tr');if(typeof candidate==='number')row.append(el('td',format(candidate)+' bar'));else if(typeof candidate==='string')row.append(el('td',candidate));else if(candidate.geometry)row.append(el('td',candidate.geometry+' · '+candidate.channel),el('td','推荐 '+candidate.recommended+' / 上限 '+candidate.maximum+' m³/h'),el('td','滤袋 '+candidate.filterMicron+' μm'));else row.append(el('td',candidate.material),el('td',candidate.cores===null?'装芯数待确认':candidate.cores+'芯'),el('td',candidate.priority));table.append(row);}detail.append(table);}
   if(check.excludedTypes?.length)detail.append(el('p','已排除：'+check.excludedTypes.join('、')));
   const source=el('small',check.source);source.className='m-review-help';detail.append(source);(pressureCheck(check)?pressureResults:list).append(detail);
  }
  return result;
 }
 return{update,feedFactor:controls.get('feedAverageFactor'),showPressureConflict(result){
  if(!result.checks.some(check=>check.status==='conflict'&&pressureCheck(check)))return false;
  pressureRoot.closest('details').open=true;pressure.open=true;return true;
 }};
}
