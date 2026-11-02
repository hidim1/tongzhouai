import React from 'react';
export type InteractionMode='chat'|'work';
export function AssistantMode({value,onChange,disabled=false,compact=false}:{value:InteractionMode;onChange:(value:InteractionMode)=>void;disabled?:boolean;compact?:boolean}){
 return <div className={'zh-mode-choice'+(compact?' zh-mode-compact':'')} role="group" aria-label="对话或工作模式">
  {(['chat','work'] as const).map(mode=><button type="button" key={mode} aria-pressed={value===mode} disabled={disabled} className={value===mode?'selected':''} onClick={()=>onChange(mode)}>{mode==='chat'?'对话':'工作'}</button>)}
 </div>;
}
