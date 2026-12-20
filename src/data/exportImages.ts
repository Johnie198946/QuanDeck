import {publicImageLink} from './publicImageLink';

// Only the desktop public-photo reader may supply bytes. Preserve the
// original credit/link in the document even when an image is available.
export const isRaster=(s?:string):s is string=>!!s&&s.length<=4_500_000&&
  /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+={0,2}$/i.test(s);

type Settings={
  count:number;limit:number;signal:AbortSignal;full?:boolean;
  read:(url:string,full?:boolean)=>Promise<string>;
  progress?:(done:number,total:number,available:number)=>void;
};
export async function collectImages(occurrences:string[],settings:Settings){
  const counts=new Map<string,number>(),images=new Map<string,string>();
  for(const raw of occurrences){
    const url=publicImageLink(raw);
    if(url)counts.set(url,(counts.get(url)||0)+1);
  }
  const queue=[...counts.keys()].slice(0,settings.count);
  const {signal,read,progress,limit}=settings;
  let size=0,next=0,done=0;
  async function worker(){
    while(!signal.aborted&&size<limit&&next<queue.length){
      const url=queue[next++];
      try{
        const data=settings.full?await read(url,true).catch(()=>signal.aborted?'':read(url)):await read(url);
        if(signal.aborted)return;
        if(isRaster(data)){
          // One popular place can appear in the cover and in many activities.
          const cost=data.length*counts.get(url)!;
          if(cost+size<=limit){images.set(url,data);size+=cost}
        }
      }catch{/* Keep the original HTTPS source on a failed read. */}
      if(!signal.aborted)progress?.(++done,queue.length,images.size);
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  return images;
}