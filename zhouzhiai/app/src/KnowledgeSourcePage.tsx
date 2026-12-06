import React,{useState} from 'react';
export function KnowledgeSourcePage({versionId,ordinal,offset=0}:{versionId:string;ordinal:number;offset?:number}){
 const [open,setOpen]=useState(false),[text,setText]=useState(''),[next,setNext]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function load(at:number,append:boolean){
  setBusy(true);setError('');
  try{const res=await fetch('/api/knowledge/page?'+new URLSearchParams({version:versionId,ordinal:String(ordinal),offset:String(at)}));
   if(!res.ok)throw Error('此版本的原页暂不可读取');const page=await res.json();
   const content=[page.nativeText,page.ocrText&&'识别文字（待复核）\n'+page.ocrText].filter(Boolean).join('\n');
   setText(s=>append?s+content:content);setNext(page.nextOffset);setOpen(true);
  }catch(e){setError(e instanceof Error?e.message:'原文读取失败');}finally{setBusy(false);}
 }
 return <div><button type="button" disabled={busy} onClick={()=>open?setOpen(false):void load(offset,false)}>{open?'收起原文':'查看来源原文'}</button>
 {open&&<><blockquote>{text}</blockquote>{next!==null&&<button disabled={busy} onClick={()=>void load(next,true)}>继续阅读</button>}</>}
 {error&&<p role="alert">{error}</p>}</div>;
}
