import {tags} from './office-package.mjs';
const note='固定打印区仅记录文件中声明的范围，不保证不同软件的打印或导出覆盖，也不证明内容或版式正确；本工具不会扩大或修改打印区。新增内容在区外时须按本轮授权调整写入位置或明确处理打印要求，并查看真实页面；原有区外辅助数据可能是有意保留，不能自行删除。';
function column(text){let n=0;for(const c of text.toUpperCase())n=n*26+c.charCodeAt(0)-64;return n;}
function letters(n){let s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;}
function cell(text){const m=/^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/i.exec(text);if(!m)return null;const col=column(m[1]),row=Number(m[2]);return col<=16384&&row<=1048576?{col,row}:null;}
function reference(text){let first,last;const parts=text.split(':');if(parts.length>2)return null;
 if(parts.length===2&&parts.every(p=>/^\$?[A-Z]{1,3}$/i.test(p))){first={col:column(parts[0].replace('$','')),row:1};last={col:column(parts[1].replace('$','')),row:1048576};}
 else if(parts.length===2&&parts.every(p=>/^\$?[1-9]\d{0,6}$/.test(p))){first={col:1,row:Number(parts[0].replace('$',''))};last={col:16384,row:Number(parts[1].replace('$',''))};}
 else{first=cell(parts[0]);last=cell(parts.at(-1));}
 if(!first||!last||first.col>last.col||first.row>last.row||last.col>16384||last.row>1048576)return null;
 return{first:letters(first.col)+first.row,last:letters(last.col)+last.row};
}
function ranges(expression,sheet){if(expression.length>8192)return null;const parts=[];let start=0,quoted=false;
 for(let i=0;i<expression.length;i++){if(expression[i]==="'"){if(quoted&&expression[i+1]==="'"){i++;continue;}quoted=!quoted;}else if(expression[i]===','&&!quoted){parts.push(expression.slice(start,i));start=i+1;}}
 if(quoted||parts.length>127)return null;parts.push(expression.slice(start));const result=[];
 for(let part of parts){part=part.trim();const m=/^(?:'((?:[^']|'')+)'|([^'!]+))!(.+)$/.exec(part);if(m){if((m[1]?.replaceAll("''","'")??m[2])!==sheet)return null;part=m[3];}const r=reference(part);if(!r)return null;result.push(r);}return result;
}
export function workbookPrintAreas(wb){const sheets=tags(wb,'sheet').toArray().map(n=>wb(n).attr('name')),names=tags(wb,'definedName').toArray().filter(n=>wb(n).attr('name')==='_xlnm.Print_Area');
 return sheets.map((name,index)=>{const scoped=names.filter(n=>wb(n).attr('localSheetId')===String(index)),ambiguous=names.some(n=>!/^(?:0|[1-9]\d*)$/.test(wb(n).attr('localSheetId')||''));if(!scoped.length&&!ambiguous)return{name,printArea:{status:'unset',note:'没有固定打印区；实际分页取决于工作表内容和页面设置，仍须查看真实页面。'}};
 const expression=scoped.map(n=>wb(n).text()).join(',');const parsed=scoped.length===1&&!ambiguous?ranges(expression,name):null;
 return{name,printArea:{status:parsed?'ranges':'unresolved',expression:expression.slice(0,1200),...(expression.length>1200?{expressionCharacters:expression.length}:{}),...(parsed?{ranges:parsed}:{reason:'打印区定义不唯一、未绑定本表或不是可安全识别的本表固定范围；不能据此确认覆盖。'}),note}};});
}
export function workbookPrintDiagnostics(wb,changed){const bySheet=new Map();for(const c of changed){if(!bySheet.has(c.sheet))bySheet.set(c.sheet,new Map());bySheet.get(c.sheet).set(c.address,c);}return workbookPrintAreas(wb).filter(s=>bySheet.has(s.name)).map(({name,printArea})=>{if(printArea.status!=='ranges')return{sheet:name,...printArea};const bounds=printArea.ranges.map(r=>({first:cell(r.first),last:cell(r.last)})),excluded=[];
 for(const c of bySheet.get(name).values()){if(!c.formula&&(c.value===null||c.value===''))continue;const p=cell(c.address);if(p&&!bounds.some(b=>p.col>=b.first.col&&p.col<=b.last.col&&p.row>=b.first.row&&p.row<=b.last.row))excluded.push(c.address);}
 return{sheet:name,...printArea,excludedChangedCells:excluded.slice(0,50),excludedCellCount:excluded.length,...(excluded.length>50?{excludedCellsTruncated:true}:{})};});}
