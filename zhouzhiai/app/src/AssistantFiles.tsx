import React from 'react';
import {FileText,Download} from 'lucide-react';

export type AssistantFile={id:string;name:string;url:string;previewUrl?:string;mediaType?:string;width?:number;height?:number};
export function AssistantFiles({files=[],onPreview}:{files?:AssistantFile[];onPreview:(file:AssistantFile)=>void}){
 return <>{files.filter(f=>f.mediaType==='image/png'&&f.previewUrl).map(f=><button type="button" className="zh-image-result" key={'image-'+f.id} onClick={()=>onPreview(f)} aria-label={'查看图片：'+f.name}><img src={f.previewUrl} alt={f.name} loading="lazy"/><span>{f.width} × {f.height}</span></button>)}
  {files.map(f=><a key={f.id} href={f.url} download={f.name} className="zh-file-download"><FileText size={20}/><span>{f.name}<small>已生成 · 点击下载</small></span><Download size={16}/></a>)}</>;
}
