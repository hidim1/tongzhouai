// Character formatting is part of a native original, not a paragraph-wide
// default. Never infer where emphasis should move in a translated sentence.
const local=n=>n.name?.split(':').at(-1);
const ignored=new Set(['lang','noProof','rPrChange']);
// Equal prefix/suffix text has an exact positional mapping and keeps its own
// runs. Trim by code points so an emoji's surrogate pair cannot be split.
export function changedWordText(find,replacement){
 const a=Array.from(find),b=Array.from(replacement);let prefix=0,suffix=0;
 while(prefix<Math.min(a.length,b.length)&&a[prefix]===b[prefix])prefix++;
 while(suffix<Math.min(a.length,b.length)-prefix&&a[a.length-1-suffix]===b[b.length-1-suffix])suffix++;
 const changed=a.slice(prefix,a.length-suffix).join('');
 // Insertion-only changes at a style boundary are ambiguous; retain the full
 // explicit range so the normal formatting guard decides conservatively.
 return changed?{offset:a.slice(0,prefix).join('').length,find:changed,replacement:b.slice(prefix,b.length-suffix).join('')}:{offset:0,find,replacement};
}
function signature($,node){return{tag:local(node),attributes:Object.entries(node.attribs||{}).filter(([k])=>!k.startsWith('xmlns')).map(([k,v])=>[k.split(':').at(-1),v]).sort(([a],[b])=>a.localeCompare(b)),children:$(node).children().toArray().map(n=>signature($,n))};}
export function wordInlineStyle($,node){
 const run=$(node).parents().filter((_i,n)=>local(n)==='r').first(),pr=run.children().filter((_i,n)=>local(n)==='rPr').first(),properties=pr.children().toArray().filter(n=>!ignored.has(local(n))),find=name=>properties.find(n=>local(n)===name),value=name=>{const n=find(name);return n?Object.entries(n.attribs||{}).find(([k])=>k.split(':').at(-1)==='val')?.[1]:undefined;},flag=name=>!!find(name)&&!['0','false','off'].includes(value(name)||'true');
 return{key:JSON.stringify(properties.map(n=>signature($,n)).sort((a,b)=>a.tag.localeCompare(b.tag))),style:{bold:flag('b'),italic:flag('i'),...(value('color')?{color:value('color')}:{}),...(value('u')?{underline:value('u')}:{}),...(value('sz')?{fontSize:Number(value('sz'))/2}:{})}};
}
