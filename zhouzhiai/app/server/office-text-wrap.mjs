// Preserve every source character. Only line boundaries are added for native
// slide text; spreadsheets use the same result solely to reserve row height.
const graphemes=new Intl.Segmenter('und',{granularity:'grapheme'});
const tokenPattern=/[+\-]?\d+(?:\.\d+)?[ \u00a0]*(?:m³\/h|m3\/h|MPa|kPa|m²|mm|cm|kg|mL|kW|Hz|分钟|小时|万元|千克|毫米|厘米|元|件|台|秒|米|℃|%)(?![A-Za-z0-9])|[\p{Script=Latin}\p{M}\p{N}_.,%/+:'’\-\u00a0]+|[^\S\n]+/uy;
const closing=/^[，。；：！？、）】》…,.!?;:)%]/u;
function tokens(paragraph){
 const fallback=new Map([...graphemes.segment(paragraph)].map(g=>[g.index,g.segment])),result=[];
 for(let offset=0;offset<paragraph.length;){tokenPattern.lastIndex=offset;const token=tokenPattern.exec(paragraph)?.[0]||fallback.get(offset);if(!token)throw Error('无法完整划分文字');offset+=token.length;
  if(closing.test(token)&&result.length&&!/\s$/u.test(result.at(-1)))result[result.length-1]+=token;else result.push(token);
 }
 return result;
}
export function wrapOfficeText(text,width,measure,{pairSpacing=()=>0}={}){
 if(!Number.isFinite(width)||width<=0)throw Error('文字可用宽度无效');
 const result=[],last=value=>[...graphemes.segment(value)].at(-1)?.segment||'',size=(value,previous='')=>[...graphemes.segment(value)].reduce((sum,g)=>{const gap=previous?pairSpacing(previous,g.segment):0;previous=g.segment;return sum+gap+measure(g.segment);},0);
 for(const paragraph of String(text).split('\n')){
  let current='',used=0;
  for(const token of tokens(paragraph)){
   let w=size(token,last(current));
   if(w>width&&!/^\s+$/u.test(token)){
    // Native Office starts an oversized word on its own line before splitting
    // it. Packing the next word into the prior fragment undercounts WPS rows.
    if(current.trim()){result.push(current);current='';used=0;}
    for(const g of graphemes.segment(token)){let next=size(g.segment,last(current));if(current&&used+next>width){result.push(current);current='';used=0;next=size(g.segment);}current+=g.segment;used+=next;}
   }else{
    if(current&&used+w>width&&!/^\s+$/u.test(token)){result.push(current);current='';used=0;w=size(token);}
    current+=token;used+=w;
   }
  }
  result.push(current);
 }
 return result;
}
