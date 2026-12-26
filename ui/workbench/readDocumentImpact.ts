import {runImpactJob,type ImpactJob,type ImpactReply} from '../../src/data/projections/impactAnalysis';

// Short notes stay synchronous. Large comparisons get a disposable worker so
// a new edit can cancel work in progress, not just discard a stale answer.
export async function readDocumentImpact(job:ImpactJob,signal:AbortSignal):Promise<ImpactReply|null>{
  if(signal.aborted)return null;
  const {text,tasks}=job.input;
  const large=Math.max(text.saved.body.length,text.draft?.body.length??0,text.snapshot?.body.length??0)>=24000||
    (text.changes?.length??0)>=128||tasks.length>=256;
  if(!large||typeof Worker==='undefined')return runImpactJob(job);
  let worker:Worker;
  try{
    worker=new Worker(new URL('./documentImpact.worker.ts',import.meta.url),{type:'module'});
  }catch{return runImpactJob(job)}
  return new Promise<ImpactReply|null>((resolve,reject)=>{
    const finish=()=>{
      worker.terminate();
      signal.removeEventListener('abort',cancel);
      window.clearTimeout(timeout);
    };
    const cancel=()=>{finish();resolve(null)};
    const fallback=()=>{
      finish();
      try{resolve(signal.aborted?null:runImpactJob(job))}catch(error){reject(error)}
    };
    const timeout=window.setTimeout(fallback,15000);
    signal.addEventListener('abort',cancel,{once:true});
    worker.onmessage=({data}:MessageEvent<ImpactReply>)=>{finish();resolve(data)};
    worker.onerror=e=>{e.preventDefault();fallback()};
    worker.onmessageerror=fallback;
    try{worker.postMessage(job)}catch{fallback()}
  });
}
