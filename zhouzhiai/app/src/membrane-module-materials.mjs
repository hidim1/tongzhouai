import {moduleMaterialFields,moduleOperationFields,moduleCleaningFields,moduleConditions} from '../shared/membrane-step-one.mjs';

function mountGroup(parent,node,legacyValues,legacyNotes,onChange,sequenceName,fields,title,groupName){
 const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
 const saved=moduleConditions(node,legacyValues,legacyNotes),views=[];
 const section=make('section','m-module-materials');section.dataset.moduleGroup=groupName;section.dataset.moduleId=node.id;if(groupName==='material')section.dataset.moduleMaterials=node.id;section.setAttribute('aria-label',title);
 const heading=make('div','m-section-title');heading.append(make('h4','',title),make('span','m-small','本模块独立选择与保存'));section.append(heading);
 const grid=make('div','m-fields m-material-fields');section.append(grid);parent.append(section);
 function error(key,element,focus,label){const hint=make('p','m-error m-validation-hint');hint.id=key+'-error';hint.hidden=true;element.append(hint);focus.setAttribute('aria-describedby',hint.id);return{key,element,focus,hint,label};}
 for(const f of fields){
  if(f.options){
   const group=make('div','m-field m-material-row');group.setAttribute('role','group');group.setAttribute('aria-label',f.label);group.append(make('span','m-material-label',f.label));
   const choices=make('div','m-choice');group.append(choices);const boxes=[];
   const noteWrap=make('label','m-field m-other-note');noteWrap.append(make('span','',f.label+'备注'));const note=make('textarea');note.id=node.id+'-note-'+f.cell;note.setAttribute('aria-label',f.label+'备注');note.placeholder='请输入其他内容或补充要求';note.value=saved.notes[f.cell];noteWrap.append(note);group.append(noteWrap);
   const current=()=>Object.hasOwn(node.values,f.cell)?node.values[f.cell]:saved.values[f.cell];
   const refresh=()=>{for(const b of boxes)b.checked=b.value===current();noteWrap.hidden=current()!=='其他';};
   for(const value of f.options){const label=make('label'),box=make('input');box.type='checkbox';box.value=value;box.setAttribute('aria-label',f.label+'：'+value);box.id=node.id+'-material-'+f.cell+'-'+boxes.length;label.append(box,make('span','',value));choices.append(label);boxes.push(box);
    box.addEventListener('change',()=>{node.values[f.cell]=box.checked?value:'';node.notes[f.cell]=note.value;refresh();onChange();});}
   note.addEventListener('input',()=>{node.notes[f.cell]=note.value;onChange();});refresh();
   const view={f,value:current,...error(node.id+'-'+f.cell,group,boxes[0],f.label)},noteView={value:()=>Object.hasOwn(node.notes,f.cell)?node.notes[f.cell]:saved.notes[f.cell],...error(note.id,noteWrap,note,f.label+'备注')};views.push({view,noteView});grid.append(group);
  }else{
   const label=make('label','m-field');label.append(make('span','',f.label));const control=make('div','m-control'),input=make('input');input.type=f.type==='number'?'number':'text';if(f.type==='number'){input.step='0.1';if(f.min!==undefined)input.min=String(f.min);if(f.max!==undefined)input.max=String(f.max);}input.id=node.id+'-'+f.cell;input.setAttribute('aria-label',f.label);input.placeholder='请填写';input.value=saved.values[f.cell];control.append(input);if(f.unit)control.append(make('span','m-unit',f.unit));label.append(control);
   input.addEventListener('input',()=>{node.values[f.cell]=input.value;onChange();});input.addEventListener('blur',()=>{if(f.type==='number'&&input.value!==''&&Number.isFinite(Number(input.value)))input.value=String(Math.round((Number(input.value)+Number.EPSILON)*10)/10);node.values[f.cell]=input.value;onChange();});
   views.push({view:{f,value:()=>input.value,...error(input.id,label,input,f.label)}});grid.append(label);
  }
 }
 return {issues(){const issues=[];for(const {view,noteView}of views){const value=view.value()||'';let message='';if(!view.f.optional&&!value.trim())message='请'+(view.f.options?'勾选':'填写')+view.label;else if(view.f.type==='number'&&(value.trim()||view.focus.validity.badInput)){const n=Number(value);if(!Number.isFinite(n)||view.focus.validity.badInput)message='请输入有效数值';else if(view.f.min!==undefined&&n<view.f.min)message='数值不能小于 '+view.f.min;else if(view.f.max!==undefined&&n>view.f.max)message='数值不能大于 '+view.f.max;}if(message)issues.push({...view,message:sequenceName()+ '：'+message,page:'process'});if(value==='其他'&&!noteView?.value().trim())issues.push({...noteView,message:sequenceName()+'：请填写'+view.label+'“其他”的具体内容',page:'process'});}return issues;}};
}

export const mountModuleMaterials=(...args)=>mountGroup(...args,moduleMaterialFields,'材质与公用工程','material');
export function mountModuleConditions(...args){
 const groups=[mountGroup(...args,moduleOperationFields,'运行与储罐','operation'),mountGroup(...args,moduleCleaningFields,'清洗条件','clean'),mountModuleMaterials(...args)];
 return {issues:()=>groups.flatMap(group=>group.issues())};
}
