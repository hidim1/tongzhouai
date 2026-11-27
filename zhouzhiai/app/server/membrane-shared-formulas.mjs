const decode=s=>s.replace(/&(?:amp|lt|gt|quot|apos);/g,c=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[c]));
const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const column=s=>[...s].reduce((a,c)=>a*26+c.charCodeAt(0)-64,0);
const letters=n=>{let s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;};
export function translateSharedFormula(formula,from,to){
 const a=from.match(/^([A-Z]+)(\d+)$/),b=to.match(/^([A-Z]+)(\d+)$/),dc=column(b[1])-column(a[1]),dr=Number(b[2])-Number(a[2]);
 // Quoted strings and quoted worksheet names must never be translated.
 return formula.split(/("(?:[^"]|"")*"|'(?:[^']|'')*')/g).map((token,i)=>i%2?token:token.replace(/(?<![A-Z0-9_])(\$?)([A-Z]{1,3})(\$?)([1-9]\d*)(?![A-Z0-9_!(])/g,(_,ac,c,ar,r)=>{const x=column(c)+(ac?0:dc),y=Number(r)+(ar?0:dr);if(x<1||x>16384||y<1||y>1048576)throw Error('共享公式平移超出工作表范围');return ac+letters(x)+ar+y;})).join('');
}
export function expandSharedFormulas(xml){
 const masters=new Map();for(const cell of xml.matchAll(/<c\b[^>]*\br="([A-Z]+\d+)"[^>]*>([\s\S]*?)<\/c>/g)){const f=cell[2].match(/<f\b([^>]*)>([\s\S]*?)<\/f>/);if(f&&/\bt="shared"/.test(f[1])){const si=f[1].match(/\bsi="(\d+)"/)?.[1];if(si&&f[2])masters.set(si,{at:cell[1],formula:decode(f[2])});}}
 return xml.replace(/<c\b[^>]*\br="([A-Z]+\d+)"[^>]*>[\s\S]*?<\/c>/g,(cell,at)=>cell.replace(/<f\b([^>]*)(?:\/>|>([\s\S]*?)<\/f>)/g,(whole,attrs,body)=>{if(!/\bt="shared"/.test(attrs))return whole;const si=attrs.match(/\bsi="(\d+)"/)?.[1],master=masters.get(si);if(!master)throw Error('共享公式缺少主单元格：'+at+' / '+si);return '<f>'+escape(body?decode(body):translateSharedFormula(master.formula,master.at,at))+'</f>';}));
}
