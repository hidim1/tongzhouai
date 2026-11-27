import {readPart,tags,tagPrefix} from './office-package.mjs';

export function allowInlinePictureSpacing(text){
 return !String(text).split(/[，,。；;！!？?\n]/).some(clause=>/(?:不(?:要|用|许|必)?|禁止|别).{0,8}(?:调整|改变|修改|改|动).{0,8}(?:间距|距离|版式|布局|排版|位置|格式)|(?:间距|距离|版式|布局|排版|位置|格式).{0,8}(?:完全不变|严格不变|不(?:要|许|用)?(?:动|调整|修改|改变|改)|不变|保持原样)|(?:保留|保持|沿用).{0,6}(?:原有|原来|原始|原)?(?:版式|布局|间距|排版|位置|格式)|(?:do\s+not|don't|never).{0,20}(?:spacing|layout|position)|(?:preserve|keep).{0,16}(?:original|exact).{0,12}(?:spacing|layout)|(?:spacing|layout|positions?).{0,12}(?:unchanged|unmodified|as\s+is|the\s+same)/i.test(clause));
}
const children=($,node,name)=>$(node).children().filter((_i,n)=>n.name?.split(':').at(-1)===name);
const enabled=($,node)=>node&& !['0','false','off'].includes($(node).attr(tagPrefix(node)+'val'));
function spacingState($,pr,parent){
 const spacing=children($,pr,'spacing').first(),prefix=tagPrefix(spacing[0]),raw=spacing.attr(prefix+'before'),automatic=spacing.attr(prefix+'beforeAutospacing');
 if(spacing.attr(prefix+'beforeLines')!==undefined||raw!==undefined&&(!/^\d+$/.test(raw)||Number(raw)>31680))return{known:false};
 return{known:parent.known,before:raw===undefined?parent.before:Number(raw),automatic:automatic===undefined?parent.automatic:!['0','false','off'].includes(automatic),blocked:parent.blocked||['contextualSpacing','pageBreakBefore','keepNext'].some(type=>enabled($,children($,pr,type)[0]))};
}
// Only an opt-in assistant table edit may introduce a small gap before the
// following sole inline picture. Existing larger/automatic/complex spacing wins.
export async function inlinePictureSeparator(zip){
 let defaultState={known:true,before:0,automatic:false,blocked:false},defaultStyle,styles=new Map(),cache=new Map(),$s;
 if(zip.file('word/styles.xml')){
  $s=await readPart(zip,'word/styles.xml');defaultState=spacingState($s,tags($s,'pPr',tags($s,'pPrDefault')).first(),defaultState);
  for(const n of tags($s,'style').toArray())if($s(n).attr(tagPrefix(n)+'type')==='paragraph'){const id=$s(n).attr(tagPrefix(n)+'styleId');styles.set(id,n);if(['1','true','on'].includes($s(n).attr(tagPrefix(n)+'default')))defaultStyle=id;}
 }
 function styleState(id,seen=new Set()){
  if(!id)return defaultState;if(cache.has(id))return cache.get(id);if(seen.has(id)||!styles.has(id))return{known:false};seen.add(id);
  const n=styles.get(id),base=children($s,n,'basedOn')[0],parent=base?styleState($s(base).attr(tagPrefix(base)+'val'),seen):defaultState,value=spacingState($s,children($s,n,'pPr').first(),parent);cache.set(id,value);return value;
 }
 return($,table)=>{
  const p=$(table).next()[0];if(p?.name?.split(':').at(-1)!=='p'||tags($,'drawing',$(p)).length!==1||tags($,'inline',$(p)).length!==1||tags($,'anchor',$(p)).length||tags($,'t',$(p)).text().trim()||['tab','br','fldChar','fldSimple','footnoteReference','endnoteReference'].some(type=>tags($,type,$(p)).length))return null;
  const inline=tags($,'inline',$(p))[0];if(['distT','distB'].some(k=>Number($(inline).attr(k))>0))return null;
  let pr=children($,p,'pPr').first();const style=children($,pr,'pStyle')[0],state=spacingState($,pr,styleState(style?$(style).attr(tagPrefix(style)+'val'):defaultStyle));
  if(!state.known||state.automatic||state.blocked||state.before>=60)return null;
  const prefix=tagPrefix(p);if(!pr.length){$(p).prepend('<'+prefix+'pPr/>');pr=children($,p,'pPr').first();}
  let spacing=children($,pr,'spacing').first();if(!spacing.length){pr.append('<'+prefix+'spacing/>');spacing=children($,pr,'spacing').first();}
  spacing.attr(prefix+'before','60');return{beforeTwips:60,previousBeforeTwips:state.before};
 };
}
