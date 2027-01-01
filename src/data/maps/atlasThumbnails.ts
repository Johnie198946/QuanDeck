import {atlasCover,createAtlasPreviews} from '../placePreview';

type Reader={start:()=>void;receive:(data:string)=>void;reject:()=>void};
type Job={active:boolean;readers:Set<Reader>};

// Only immutable, public catalogue covers share this window's queue.
// A card leaving a view withdraws its subscription, never a sibling's.
export function createAtlasThumbnails(read:(url:string)=>Promise<string>,slots=4){
  const previews=createAtlasPreviews();
  const jobs=new Map<string,Job>();
  let active=0;

  function run(url:string,job:Job){
    active++;
    job.active=true;
    for(const reader of job.readers)reader.start();
    // A closed IPC channel need not settle its promise. Release the slot
    // at the native transport deadline and ignore any obsolete completion.
    const deadline=setTimeout(()=>finish(''),11000);
    function finish(data:string,blocked=false){
      if(jobs.get(url)!==job)return;
      clearTimeout(deadline);
      jobs.delete(url);
      active--;
      for(const reader of job.readers)if(blocked)reader.reject();else reader.receive(data);
      drain();
    }
    // A refused, throttled or mismatched file must not be requested again
    // through a different transport. Electron preserves the error message.
    const failed=(error:unknown)=>finish('',error instanceof Error&&error.message.includes('QD_ATLAS_MEDIA_BLOCKED'));
    try{void read(url).then(finish,failed)}catch(error){failed(error)}
  }
  function drain(){
    for(const [url,job] of jobs){
      if(active>=slots)break;
      if(!job.active)run(url,job);
    }
  }

  // A blank source selects HTTPS. It can race a late native response,
  // but neither may displace a decoded image or finish a withdrawn read.
  return function watch(url:string,select:(source:string)=>void,fail:()=>void){
    if(!atlasCover(url))throw Error('Invalid catalogue image');
    const cached=previews.get(url);
    let current:string|undefined,closed=false,remoteFailed=false,pending=!cached;
    let fallback:ReturnType<typeof setTimeout>,deadline:ReturnType<typeof setTimeout>;
    const reader:Reader={reject,
      start(){
        // Queued covers do not race the entire queue against the origin.
        fallback=setTimeout(()=>use(''),1800);
        deadline=setTimeout(reject,12000);
      },
      receive(data){
        pending=false;
        clearTimeout(fallback);
        if(!data&&remoteFailed)reject();
        else use(data||'');
      },
    };
    function use(source:string){
      if(closed||source===current)return;
      current=source;
      select(source);
    }
    function close(){
      closed=true;
      clearTimeout(fallback);
      clearTimeout(deadline);
      const job=jobs.get(url);
      if(job?.readers.delete(reader)&&!job.active&&!job.readers.size)jobs.delete(url);
    }
    function reject(){
      if(closed)return;
      close();
      fail();
    }
    if(cached){
      deadline=setTimeout(reject,12000);
      use(cached);
    }else{
      const job=jobs.get(url)??{active:false,readers:new Set<Reader>()};
      job.readers.add(reader);
      jobs.set(url,job);
      if(job.active)reader.start();
      else drain();
    }
    return {close,
      decoded(source:string){
        if(closed||source!==current)return false;
        if(source&&!previews.get(url))previews.put(url,source);
        close();
        return true;
      },
      broken(source:string){
        if(closed||source!==current)return;
        if(source){
          previews.remove(url);
          if(remoteFailed)reject();
          else use('');
        }else{
          remoteFailed=true;
          if(!pending)reject();
        }
      },
    };
  };
}
