// A veto for explicit project-tank contradictions, not a keyword-based positive
// classifier. The AI must still read the complete introduction and choices.
// Customer tanks, old schemes and unknown material/pressure are different facts.
export function tankPurposeConflicts(text=''){
 const pieces=String(text).split(/([。；;，,\n])/),conflicts=[];let projectTank=false;
 for(let i=0;i<pieces.length;i+=2){
  if(i&&/[。；;\n]/.test(pieces[i-1]))projectTank=false;
  const clause=pieces[i].trim();if(!clause)continue;
  if(/旧方案|原方案|示例图|模板中/.test(clause)){projectTank=false;continue;}
  const customerAt=clause.search(/客户|业主/),ownAt=clause.search(/我方|本项目|本装置|本设备|本模块|本机|该罐|此罐|本罐|所填罐/);
  if(customerAt>=0&&(ownAt<0||customerAt<ownAt)){projectTank=false;continue;}
  const tank=/罐|桶/.test(clause),own=/我方|本项目|本装置|本设备|本模块|本机|该罐|此罐|本罐|所填罐/.test(clause);
  if(tank&&(own||/缓冲罐(?:\/清洗罐)?(?:字段)?/.test(clause)))projectTank=true;
  else if(/泵|阀门|管路|膜芯|接口/.test(clause))projectTank=false;
  const absence=/(?:不设(?:置)?|不配置|未配置|没有|无需|无)(?:CIP|清洗)(?:水)?(?:罐|桶)(?=$|[\s、（(]|且|并|但|仅|只|由)/i.test(clause);
  const negativeAt=clause.search(/不(?:作为|用于|用作|作|供|兼作|兼用于)/),componentSubject=negativeAt>=0&&/(?:材质|密封|垫片|仪表|接口|端口|泵|阀门)[^罐桶]{0,8}$/.test(clause.slice(0,negativeAt));
  const denied=projectTank&&!componentSubject&&/不(?:作为|用于|用作|作|供|兼作|兼用于)(?:低压|常压|本机|本设备|本装置|本模块)?(?:CIP|清洗)/i.test(clause);
  const uncertain=projectTank&&(/(?:罐的?|罐体)?(?:用途|角色)(?:尚)?(?:未确认|未确定|未明确|待确认|待定|不明确)/.test(clause)||/(?:是否|能否|可能|拟作|拟用作|计划用作|计划作为).{0,10}(?:CIP|清洗)/i.test(clause));
  if(denied||uncertain||absence&&(projectTank||own||/^(?:不设|不配置|未配置|没有|无需|无)/.test(clause)))conflicts.push({clause,reason:uncertain?'罐用途尚未明确':absence?'说明未配置CIP罐':'说明否定该罐用于CIP'});
 }
 return conflicts;
}
