// No whole-turn deadline: only explicit empty final delivery or an inactive
// transport can request recovery. Commentary is never evidence of completion.
export const AI_FINAL_WAIT_MS=90000;
export const AI_RESPONSE_IDLE_MS=300000;
export const AI_CLEANUP_WAIT_MS=5000;

export function aiFailure(code,message){return Object.assign(new Error(message),{code});}

export function finalizationWatchdog(onTimeout,{delayMs=AI_FINAL_WAIT_MS,idleMs=AI_RESPONSE_IDLE_MS,enabled=true}={}){
 let timer,kind,stopped=false;const work=new Set();
 const clear=()=>{clearTimeout(timer);timer=undefined;};
 const arm=()=>{
  if(!enabled||stopped||!kind||work.size||timer)return;
  timer=setTimeout(()=>{timer=undefined;if(!stopped&&!work.size)onTimeout(kind);},kind==='idle'?idleMs:delayMs);
  timer.unref?.();
 };
 return{
  request(value){if(stopped)return;if(kind!==value){clear();kind=value;}arm();},
  activity(){if(stopped)return;clear();kind='idle';arm();},
  startWork(token){if(stopped)return;work.add(token);clear();kind='idle';},
  endWork(token){if(stopped)return;work.delete(token);clear();kind='idle';arm();},
  stop(){stopped=true;clear();work.clear();},
 };
}

// Interrupt is best-effort transport cleanup, not a second unbounded wait for
// the user. Late acknowledgements must not prevent failure/cancellation delivery.
export async function boundedInterrupt(interrupt){
 let timer;
 try{await Promise.race([interrupt(),new Promise(resolve=>{timer=setTimeout(resolve,AI_CLEANUP_WAIT_MS);timer.unref?.();})]);}
 catch{}
 finally{clearTimeout(timer);}
}
