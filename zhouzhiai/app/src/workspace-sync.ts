// Refreshing a view must never retry a submitted task. Concurrent readers share
// one request; a mutation invalidates any snapshot that started before it.
export function createSnapshotRefresh<T>({read,apply,onError=()=>{},timeoutMs=20000}:{read:(signal:AbortSignal)=>Promise<T>;apply:(value:T)=>void;onError?:(error:unknown)=>void;timeoutMs?:number}){
 let revision=0,flight:Promise<void>|null=null,controller:AbortController|undefined,disposed=false;
 const aborted=()=>new DOMException('View closed','AbortError');
 async function run(){
  let version:number;
  do{
   version=revision;controller=new AbortController();const current=controller;
   const timer=setTimeout(()=>current.abort(),timeoutMs);
   try{
    // Bound the read even if an underlying transport does not honor abort.
    const value=await Promise.race([read(current.signal),new Promise<never>((_,reject)=>current.signal.addEventListener('abort',()=>reject(aborted()),{once:true}))]);
    if(disposed)throw aborted();
    if(version===revision)apply(value);
   }catch(error){current.abort();if(disposed)throw aborted();if(version===revision){onError(error);throw error;}}
   finally{clearTimeout(timer);}
  }while(version!==revision);
 }
 return {
  refresh(fresh=false):Promise<void>{
   if(disposed)return Promise.reject(aborted());
   if(fresh)revision++;
   if(!flight)flight=run().finally(()=>{flight=null;});
   return flight;
  },
  dispose(){disposed=true;controller?.abort();},
 };
}

export function workspacePollDelay({active=false,hidden=false,failures=0}:{active?:boolean;hidden?:boolean;failures?:number}){
 if(hidden)return 30000;
 if(failures)return Math.min(30000,5000*2**Math.min(failures-1,3));
 return active?1500:10000;
}
