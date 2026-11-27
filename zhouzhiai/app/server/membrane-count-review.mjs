// These are different quantities: theoretical elements, required whole shells,
// selected shells, and installed elements. Never select a project configuration.
export function reviewMembraneCounts(engineering=[],facts=[]){
 const definitions={requiredElements:/^计算总膜数量/,requiredShells:/^计算膜壳数量/,selectedShells:/^选用膜壳数量/,installedElements:/^设计膜数量/};
 const sources={};
 for(const[key,re]of Object.entries(definitions)){
  const rows=engineering.filter(r=>r.role==='design'&&re.test(r.label));
  if(rows.length===1&&typeof rows[0].value==='number'&&Number.isFinite(rows[0].value))sources[key]={value:rows[0].value,source:rows[0].sourceRef,formula:rows[0].formula||null};
 }
 const coreFacts=facts.filter(f=>f.document==='scale'&&f.key==='cores'&&f.usable&&!f.templateReference);
 if(coreFacts.length===1&&/^\d+(?:\.\d+)?$/.test(coreFacts[0].value)&&Number.isInteger(Number(coreFacts[0].value))&&Number(coreFacts[0].value)>0)sources.cores={value:Number(coreFacts[0].value),source:coreFacts[0].source};
 const checks=[],v=k=>sources[k]?.value;
 if(v('requiredElements')>0&&v('cores')>0&&Number.isFinite(v('requiredShells'))){const expected=Math.ceil(v('requiredElements')/v('cores'));checks.push({id:'required-shells-ceiling',passed:v('requiredShells')===expected,expected,actual:v('requiredShells'),source:'实操案例第11段：理论需求膜芯数÷每壳装芯数，向上取整；原规模表计算膜壳数量公式'});}
 if(v('requiredShells')>0&&Number.isFinite(v('selectedShells')))checks.push({id:'selected-shells-cover-minimum',passed:Number.isInteger(v('selectedShells'))&&v('selectedShells')>=v('requiredShells'),minimum:v('requiredShells'),actual:v('selectedShells')});
 if(Number.isInteger(v('selectedShells'))&&v('selectedShells')>0&&v('cores')>0&&v('installedElements')>0)checks.push({id:'installed-elements-product',passed:v('selectedShells')*v('cores')===v('installedElements'),expected:v('selectedShells')*v('cores'),actual:v('installedElements')});
 const status=checks.some(c=>!c.passed)?'fail':checks.length===3?'pass':'pending';
 return{status,sources,checks,interpretation:'计算总膜数量为可带小数的理论需求；计算膜壳数量按原表和案例向上取整；选用膜壳数量为本项目已有选择，设计膜数量=选用膜壳数×每壳装芯数。理论需求与实际设计装填数量无需相等。算术通过不代表厂家选型、实际装填或工程批准；缺项和实际冲突继续待确认。',engineeringApproved:false};
}
