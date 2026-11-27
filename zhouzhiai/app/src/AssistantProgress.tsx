import React from 'react';
import {Check,ChevronDown,LoaderCircle,Pause,TriangleAlert} from 'lucide-react';
export type WorkActivity={id:string;label:string;status:'running'|'completed'|'failed'|'cancelled'|'paused';startedAt?:string;completedAt?:string};
export function AssistantProgress({items=[],running=false,elapsed='',fallback='正在处理任务'}:{items?:WorkActivity[];running?:boolean;elapsed?:string;fallback?:string}){
 if(!running&&!items.length)return null;
 const current=[...items].reverse().find(item=>item.status==='running'),label=current?.label||fallback;
 return <div className={'zh-work-progress'+(running?' is-running':'')}>
  {running&&<div className="zh-work-current" role="status"><LoaderCircle className="zh-spin" size={15}/><span>{label}</span><small>{elapsed}</small></div>}
  {!!items.length&&<details className="zh-work-history"><summary><ChevronDown size={13}/>{running?'查看处理过程':'处理过程'}<small>最近 {items.length} 条记录{!running&&elapsed?' · '+elapsed:''}</small></summary><ol>{items.map(item=><li key={item.id} className={'zh-work-step '+item.status}>
   {item.status==='completed'?<Check size={13}/>:item.status==='running'?<LoaderCircle className="zh-spin" size={13}/>:['cancelled','paused'].includes(item.status)?<Pause size={13}/>:<TriangleAlert size={13}/>}<span>{item.status==='completed'?item.label.replace(/^正在/,'已'):item.status==='failed'?'未完成：'+item.label.replace(/^正在/,''):item.status==='cancelled'?'已停止：'+item.label.replace(/^正在/,''):item.status==='paused'?'已暂停：'+item.label.replace(/^正在/,''):item.label}</span>
  </li>)}</ol></details>}
 </div>;
}
