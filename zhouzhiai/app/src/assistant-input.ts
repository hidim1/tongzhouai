export type ComposerKey={key:string;shiftKey?:boolean;ctrlKey?:boolean;metaKey?:boolean;altKey?:boolean;repeat?:boolean;isComposing?:boolean;keyCode?:number};
export function composerAction(key:ComposerKey,running:boolean,compositionActive=false):'queue'|'steer'|null{
  if(key.key!=='Enter'||key.repeat||key.altKey||key.isComposing||key.keyCode===229||compositionActive)return null;
  if(key.shiftKey)return null;
  if(running&&(key.ctrlKey||key.metaKey))return 'steer';
  return 'queue';
}
export function processingLabel(duration:number|null|undefined,partial=false){
  if(typeof duration!=='number'||!Number.isFinite(duration)||duration<0)return '';
  const seconds=Math.floor(duration/1000),prefix=partial?'已处理至少':'已处理';
  return seconds<60?`${prefix} ${seconds} 秒`:`${prefix} ${Math.floor(seconds/60)} 分 ${seconds%60} 秒`;
}
