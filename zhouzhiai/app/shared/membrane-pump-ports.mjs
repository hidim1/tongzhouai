import basis from './membrane-pump-port-basis.json' with {type:'json'};
export {basis as pumpPortBasis};
// Exact complete models only. A series number is not a port diameter. Public
// handbook model index is frozen with its SHA; tests keep it in sync with the
// original performance catalog and its CDMF-only footnotes.
export function pumpPortReference(model='',connection=''){
 const text=String(model).normalize('NFKC').replace(/[–—−]/g,'-').replace(/\s/g,'').toUpperCase(),m=text.match(/^(CDMF?)(\d+)-([A-Z0-9]+(?:-[A-Z0-9]+)*)$/),pending=reason=>({status:'pending',size:null,dnPreference:false,reason,source:basis.source,sourceSha256:basis.sha256,sources:basis.sourcePages,engineeringApproved:false});
 if(!m)return pending('未确认手册中的完整泵型号，不能从型号数字推接口尺寸');
 const[,prefix,family,suffix]=m,available=basis.models[family+'-'+suffix];
 if(!available?.includes(prefix))return pending('完整型号或CDM/CDMF供货型式未匹配手册，不借相邻型号接口');
 const c=basis.connections.indexOf(connection),size=basis.ports[family]?.[c];
 if(!size||prefix==='CDM'&&['卡套','管螺纹'].includes(connection))return{...pending('该完整型号与连接型式组合未匹配手册，接口待确认'),connectionUnavailable:c>=0};
 if(connection==='腰型法兰'&&Number(suffix.split('-')[0])>=basis.waistUnavailableFrom[family])return{...pending('安装尺寸脚注明确该级数无腰形法兰管路连接，不得按16bar腰型法兰放行'),connectionUnavailable:true};
 return{...pending('仅手册标称连接尺寸；不代表实际内径、法兰制式/密封面、温压适用或厂家订货确认'),status:'reference',prefix,family,model:prefix+family+'-'+suffix,connection,size,dnPreference:connection==='法兰'&&/^DN\d+$/.test(size)};
}
export const pumpGraphNodes={feedPump:0,booster:1,loopPump:3};
export function pumpPortForLink(link,review={}){
 const index=Object.hasOwn(pumpGraphNodes,link?.from)?pumpGraphNodes[link.from]:Object.hasOwn(pumpGraphNodes,link?.to)?pumpGraphNodes[link.to]:null;
 return index===null?null:{pumpIndex:index,...pumpPortReference(review['pump'+index+'Model'],review['pump'+index+'Connection'])};
}
