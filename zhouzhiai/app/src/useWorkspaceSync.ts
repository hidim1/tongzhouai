import {useCallback,useEffect,useRef,useState} from 'react';
import {createSnapshotRefresh,workspacePollDelay} from './workspace-sync';

export function useWorkspaceSync<T>(read:(signal:AbortSignal)=>Promise<T>,apply:(value:T)=>void,active:boolean){
 const latest=useRef({read,apply,active});latest.current={read,apply,active};
 const sync=useRef<ReturnType<typeof createSnapshotRefresh<T>>|null>(null);
 const wakePoll=useRef(()=>{});
 const [syncError,setSyncError]=useState('');
 useEffect(()=>{
  let stopped=false,polling=false,timer:ReturnType<typeof setTimeout>,failures=0;
  const current=createSnapshotRefresh<T>({read:signal=>latest.current.read(signal),apply:value=>{latest.current.apply(value);failures=0;setSyncError('');},onError:()=>{failures++;setSyncError(navigator.onLine?'暂时未能同步，正在重新连接…':'网络已断开，恢复连接后会自动同步。');}});
  sync.current=current;
  const poll=async()=>{
   clearTimeout(timer);
   if(stopped||polling)return;
   polling=true;
   if(navigator.onLine){try{await current.refresh();}catch{/* Status is separate from task success/failure. */}}
   else setSyncError('网络已断开，恢复连接后会自动同步。');
   polling=false;if(!stopped)timer=setTimeout(()=>void poll(),workspacePollDelay({active:latest.current.active,hidden:document.hidden,failures}));
  };
  const wake=()=>{if(!document.hidden)void poll();};
  wakePoll.current=wake;
  const offline=()=>setSyncError('网络已断开，恢复连接后会自动同步。');
  document.addEventListener('visibilitychange',wake);window.addEventListener('online',wake);window.addEventListener('offline',offline);
  void poll();
  return()=>{stopped=true;clearTimeout(timer);current.dispose();document.removeEventListener('visibilitychange',wake);window.removeEventListener('online',wake);window.removeEventListener('offline',offline);if(sync.current===current)sync.current=null;};
 },[]);
 useEffect(()=>{if(active)wakePoll.current();},[active]);
 const refresh=useCallback(async()=>{await sync.current?.refresh(true);},[]);
 return {refresh,syncError};
}
