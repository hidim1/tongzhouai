export function moduleProcessDescription(draft,node){
 // Absence permits old project-wide data; an explicitly cleared module stays empty.
 if(node?.values&&Object.hasOwn(node.values,'processRequirement'))return node.values.processRequirement||'';
 return draft?.values?.labProcess||'';
}
// Only explicit descriptions of the current unit are scope evidence. A model
// token, a prior process, a customer unit or a negated example is not a selection.
export function unsupportedDeclaredCoilFormat(text){
 const formats=[['ST/立式卷式',/ST\s*(?:型\s*)?(?:立式\s*)?(?:高压\s*)?卷式(?:膜)?(?:系统)?|立式\s*(?:高压\s*)?卷式膜(?:系统)?/gi],['DT/立式碟片',/DT\s*(?:型\s*)?(?:立式\s*)?(?:高压\s*)?碟片(?:膜)?(?:系统)?|立式\s*(?:高压\s*)?碟片膜(?:系统)?/gi]];
 for(const clause of String(text||'').split(/[。；;，,\n]/))for(const[format,pattern]of formats)for(const m of clause.matchAll(pattern)){
  const before=clause.slice(0,m.index),after=clause.slice(m.index+m[0].length),current=[...before.matchAll(/本(?:装置|系统|模块|项目|工艺)/g)].at(-1)?.index??-1,other=[...before.matchAll(/前工艺|上游|下游|客户|参考|示例|模板|样本/g)].at(-1)?.index??-1;
  const prefix=before.replace(/[“”‘’\"']/g,'').trimEnd(),suffix=after.replace(/[“”‘’\"']/g,'').trimStart();
  if(/[A-Za-z0-9_]$/.test(before)||other>current||/(?:不采用|不使用|不选用|不用|不是|非|未采用|未使用|不考虑)(?:的)?\s*$/.test(prefix)||/^(?:不采用|不使用|不选用|非本装置|不是本装置|不是本系统)/.test(suffix))continue;
  if(before.trim()&&current<0&&!/(?:采用|选用|使用|形式为|型式为|为|而是|改用|改为)\s*$/.test(before))continue;
  const uncertain=/拟|考虑|待选|备选|可能/.test(before)||/^\s*(?:待确认|待选)/.test(after);
  return{format,declaration:clause.trim(),category:uncertain?'project-input':'capability',message:uncertain?'本模块结构形式尚待确认；当前工艺图仅支持卧式卷式，不按膜型号猜结构形式':'本模块明确为'+format+'；当前工艺图仅支持卧式卷式，不套用卧式位号和图纸',source:'工艺元件位号编码规则V2.0 §2.21 / 正文1页；当前卧式卷式绘图范式'};
 }
 return null;
}
