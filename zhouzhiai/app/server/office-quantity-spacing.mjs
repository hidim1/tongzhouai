// Ordinary and nonbreaking spaces have the same unit meaning. Only explicitly
// changed/new Word text opts in; never rewrite untouched original OOXML.
export function wordQuantitySpacing(text){return text.replace(/(^|[^A-Za-z0-9_,.\/+\-])([+\-]?\d{1,8}(?:\.\d{1,6})?) (万元|千克|厘米|毫米|毫升|小时|分钟|件|根|套|箱|桶|台|支|个|张|卷|包|批|瓶|米|克|吨|升|元|秒|m³\/h|m3\/h|m²|m2|mm|cm|km|kg|mL|MPa|kPa|Pa|kW|Hz|min|ms|m|g|t|L|W|V|A|℃|°C|%)(?![A-Za-z0-9_\/²³])/giu,(_all,prefix,number,unit)=>prefix+number+'\u00a0'+unit);}
