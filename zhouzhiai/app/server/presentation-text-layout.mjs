import {canvasProblems} from './preview-canvas.mjs';
import {wrapOfficeText} from './office-text-wrap.mjs';
export const presentationTextWidth=width=>Math.max(1,width-Math.min(8,width*.015));
// Actual Mac Office exports insert a quarter-em at East Asian/Latin-number
// boundaries. Reserve that space in the measured line, without adding source
// characters or shrinking text. Other formats keep their existing measurement.
export function presentationTextLines(text,width,fontSize,measure,{mixedScriptSpacing=process.platform==='darwin'}={}){
 const east=char=>/^[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u.test(char),western=char=>/^[\p{Script=Latin}\p{N}]/u.test(char)&&!east(char);
 return wrapOfficeText(text,presentationTextWidth(width),measure,{pairSpacing:(a,b)=>mixedScriptSpacing&&(east(a)&&western(b)||western(a)&&east(b))?fontSize/4:0});
}
export function measurePresentationCharacter(ctx,character,{font,fontSize,bold=false,macLatinFallback=false}){
 const style=family=>`${bold?'bold ':''}${fontSize}px "${family}"`;ctx.font=style(font);const width=ctx.measureText(character).width;
 // Songti's Latin glyphs are narrower than the actual Arial substitution in
 // the observed Mac Office output. Keep the requested typeface in the file.
 if(macLatinFallback&&/^[\x20-\x7e\u00a0]+$/.test(character)){ctx.font=style('Arial Unicode MS');return Math.max(width,ctx.measureText(character).width);}
 return width;
}

// A shallow collision between a chart and the separate heading immediately
// above it can use existing space below. Never shrink the chart or text, and
// retain the full canvas validation and any containing background panel.
export function separateChartHeadings(plan,layoutOptions={}){
 const result=structuredClone(plan);
 const overlaps=(a,b)=>Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>2&&Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>2;
 const contains=(a,b)=>a.x<=b.x&&a.y<=b.y&&a.x+a.width>=b.x+b.width&&a.y+a.height>=b.y+b.height;
 for(const slide of result.slides||[]){
  if(slide.layout!=='canvas')continue;
  for(const chart of slide.elements||[]){
   if(chart.kind!=='chart'||![chart.x,chart.y,chart.width,chart.height].every(Number.isFinite))continue;
   const collisions=slide.elements.filter(e=>e!==chart&&!(['image','shape'].includes(e.kind)&&e.layer==='background')&&overlaps(e,chart));
   if(!collisions.length||collisions.some(e=>e.kind!=='text'||!Number.isFinite(e.fontSize)||e.y>=chart.y||e.y+e.height-chart.y>e.fontSize))continue;
   const backings=slide.elements.filter(e=>e.kind==='shape'&&e.layer==='background'&&contains(e,chart)),oldY=chart.y;
   chart.y=Math.max(...collisions.map(e=>e.y+e.height))+12;
   if(chart.y+chart.height>672||backings.some(e=>!contains(e,chart))||canvasProblems(result,layoutOptions).length)chart.y=oldY;
  }
 }
 return result;
}

const rgb=color=>color.slice(1).match(/../g).map(v=>parseInt(v,16));
function luminance(color){return rgb(color).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);}
export function textContrast(a,b){const values=[luminance(a),luminance(b)].sort((x,y)=>x-y);return (values[1]+.05)/(values[0]+.05);}
export function normalizePresentationContrast(plan){
 const result=structuredClone(plan);
 for(const slide of result.slides){
  if(slide.layout!=='canvas'||slide.elements.some(e=>e.kind==='image'&&e.layer==='background'))continue;
  for(const e of slide.elements){
   if(e.kind!=='text')continue;
   const card=slide.elements.filter(c=>c.kind==='shape'&&c.layer==='background'&&c.x<=e.x&&c.y<=e.y&&c.x+c.width>=e.x+e.width&&c.y+c.height>=e.y+e.height).at(-1);
   const background=card?.fill||slide.background;if(textContrast(e.color,background)>=4.5)continue;
   const original=rgb(e.color),target=luminance(background)>.179?0:255;
   for(let step=1;step<=100;step++){
    const candidate='#'+original.map(v=>Math.round(v+(target-v)*step/100).toString(16).padStart(2,'0')).join('');
    if(textContrast(candidate,background)>=4.5){e.color=candidate;break;}
   }
  }
 }
 return result;
}

export function normalizeGeneratedTableWeights(plan){
 const result=structuredClone(plan);
 for(const slide of result.slides){
  for(const table of (slide.elements||[]).filter(e=>e.kind==='table')){
   const count=table.headers?.length;
   if(count&&table.rows?.every(row=>row.length===count)&&
     (table.columnWeights?.length!==count||table.columnWeights.some(weight=>!Number.isFinite(weight)||weight<=0))){
    table.columnWeights=Array(count).fill(1);
   }
  }
 }
 return result;
}

function measuredTableHeight(table,measure){
 const rows=[table.headers,...table.rows],sum=table.columnWeights.reduce((a,b)=>a+b,0);
 const lines=(r,c,width)=>presentationTextLines(rows[r][c],width-24,table.fontSize,char=>measure(char,{...table,text:rows[r][c],bold:r===0})).length;
 const existing=table.columnWeights.map(w=>table.width*w/sum);
 const lineHeight=table.fontSize*1.3;
 const maxLines=widths=>Math.max(...rows.flatMap((row,r)=>row.map((_value,c)=>lines(r,c,widths[c]))));
 const initial=Math.ceil((maxLines(existing)*lineHeight+24)*rows.length);
 if(initial<=table.height)return initial;
 const allowed=Math.floor((table.height/rows.length-24)/lineHeight);
 if(allowed<1)return initial;
 const minimum=existing.map((_width,c)=>{
  const fits=width=>rows.every((_row,r)=>lines(r,c,width)<=allowed);
  let low=64,high=Math.floor(table.width);
  if(!fits(high))return Infinity;
  while(low<high){const mid=Math.floor((low+high)/2);if(fits(mid))high=mid;else low=mid+1;}
  return low;
 });
 const required=minimum.reduce((a,b)=>a+b,0);
 if(required>table.width)return initial;
 // Give each column enough room for its own data before distributing slack.
 // The native grid, font sizes, positions and facts remain unchanged.
 table.columnWeights=minimum.map((w,c)=>w+(table.width-required)*existing[c]/table.width);
 return Math.ceil((maxLines(table.columnWeights)*lineHeight+24)*rows.length);
}

// Preserve wording and font sizes. Grow toward existing free space, keeping
// either the top or bottom edge fixed, and retain all overlap/bounds guards.
export function expandPresentationText(plan,measure,layoutOptions={}){
 const result=structuredClone(plan);
 for(const [index,slide] of result.slides.entries()){
  if(slide.layout!=='canvas')continue;
  for(const e of slide.elements){
   if(!['text','table'].includes(e.kind))continue;
   let minimum;
   if(e.kind==='text')minimum=Math.ceil(presentationTextLines(e.text,e.width,e.fontSize,c=>measure(c,e)).length*e.fontSize*1.3);
   else minimum=measuredTableHeight(e,measure);
   if(minimum<=e.height)continue;
   const contains=(card,text)=>card.x<=text.x&&card.y<=text.y&&card.x+card.width>=text.x+text.width&&card.y+card.height>=text.y+text.height;
   const backings=slide.elements.filter(card=>card.kind==='shape'&&card.layer==='background'&&contains(card,e));
   const invalid=()=>canvasProblems(result,layoutOptions).length||backings.some(card=>!contains(card,e));
   const previous=e.height,top=e.y;e.height=minimum;
   if(invalid())e.y=top-(minimum-previous);
   if(invalid()){
    // Neither original edge may have enough space. Try the real free gaps in
    // this column, without moving neighbours or leaving a containing panel.
    const neighbours=slide.elements.filter(other=>other!==e&&other.layer!=='background'&&other.x<e.x+e.width&&other.x+other.width>e.x);
    const before=neighbours.filter(other=>other.y+other.height<=top),after=neighbours.filter(other=>other.y>=top+previous);
    const candidates=neighbours.flatMap(other=>[other.y+other.height+8,other.y-minimum-8]).filter(y=>y>=48&&y+minimum<=672&&before.every(other=>y>=other.y+other.height)&&after.every(other=>y+minimum<=other.y)).sort((a,b)=>Math.abs(a-top)-Math.abs(b-top));
    for(const y of candidates){e.y=y;if(!invalid())break;}
   }
   if(invalid()){e.height=previous;e.y=top;throw Error(`PPT文字区域不足：第${index+1}页 ${e.id}，现高${previous}px，按当前字号和宽度至少需${minimum}px；增加高度会重叠或越界，请重新分配留白，不能强制缩小字号`);}
  }
 }
 return result;
}
