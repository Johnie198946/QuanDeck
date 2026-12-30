// Per workbench session. One trip can read three batches of four keys.
// Leave room for another independent view. Queueing consumes the caller's
// original deadline and never grows unbounded during a service outage.
const concurrent=6,capacity=24;

export function createPlaceReads(lifetime,signedOut){
  const pending=new Map(),queue=new Set();
  let active=0,extra=false,backoffUntil=0;

  function finish(job,error,result){
    if(pending.get(job.key)!==job)return;
    pending.delete(job.key);
    if(!queue.delete(job))active--;
    for(const reader of job.readers){
      reader.signal.removeEventListener('abort',reader.leave);
      if(error)reader.reject(error);
      else reader.resolve(job.readers.size===1?result:structuredClone(result));
    }
    job.readers.clear();
    if(!lifetime.aborted)drain();
  }
  function drain(){
    while(active<concurrent&&queue.size&&!lifetime.aborted){
      const job=queue.values().next().value;
      queue.delete(job);
      active++;
      job.load(job.controller.signal).then(result=>finish(job,null,result),error=>finish(job,error));
    }
  }
  lifetime.addEventListener('abort',()=>{
    for(const job of pending.values()){
      finish(job,signedOut());
      job.controller.abort();
    }
  },{once:true});

  // Share only byte-identical in-flight public reads. Each waiter can leave
  // independently. With no remaining readers even a queued read disappears.
  function read(body,signal,load){
    if(lifetime.aborted)throw signedOut();
    signal??=AbortSignal.timeout(16000);
    signal.throwIfAborted();
    const key=JSON.stringify(body);
    let job=pending.get(key);
    if(!job){
      if(pending.size>=capacity)throw Error('地点查询繁忙，请稍后再试。');
      job={key,load,controller:new AbortController(),readers:new Set()};
      pending.set(key,job);
      queue.add(job);
    }
    return new Promise((resolve,reject)=>{
      const reader={resolve,reject,signal,leave(){
        job.readers.delete(reader);
        reject(signal.reason);
        if(!job.readers.size){
          job.controller.abort();
          finish(job);
        }
      }};
      job.readers.add(reader);
      signal.addEventListener('abort',reader.leave,{once:true});
      drain();
    });
  }

  // At most one extra connection attempt in the same pool. Never compete
  // with a waiting first attempt or amplify a recent throttle or overload.
  async function headers(fetcher,url,init,firstPage){
    const {signal}=init;
    const first=new AbortController();
    const attempt=controller=>fetcher(url,{...init,signal:AbortSignal.any([signal,controller.signal])});
    let timer,original,err;
    try{
      original=Promise.resolve(attempt(first));
      if(!firstPage)return await original;
      const early=await Promise.race([original,new Promise(resolve=>{timer=setTimeout(resolve,800)})]);
      if(early!==undefined)return early;
    }catch(error){
      if(!['ECONNREFUSED','ECONNRESET','EPIPE','UND_ERR_SOCKET','EAI_AGAIN'].includes(error?.cause?.code))throw error;
      err=error;
    }finally{clearTimeout(timer)}
    signal.throwIfAborted();
    if(extra||queue.size||active>=concurrent||performance.now()<backoffUntil){
      if(err)throw err;
      return original;
    }
    active++;
    extra=true;
    let released=false;
    function release(){
      if(released)return;
      released=true;
      signal.removeEventListener('abort',release);
      active--;
      extra=false;
      drain();
    }
    // A connection can stop responding even to cancellation. Release its
    // slot immediately and ignore any subsequent completion of the old job.
    signal.addEventListener('abort',release,{once:true});
    try{
      if(err)return await fetcher(url,init);
      const second=new AbortController();
      const winner=await Promise.any([original.then(response=>({response,other:second})),
        Promise.resolve().then(()=>{signal.throwIfAborted();return attempt(second)}).then(response=>({response,other:first}))]);
      winner.other.abort();
      return winner.response;
    }finally{release()}
  }
  return {read,async fetch(...args){
    const response=await headers(...args);
    if(response.status===429||response.status===503)backoffUntil=performance.now()+2200;
    return response;
  }};
}
