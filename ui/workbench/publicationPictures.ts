import {desktopHost} from '../../src/integration/desktop';
import {publicImageLink} from '../../src/data/outcomePictures';
import {readGuidePhoto} from './projectGuideEdits';

// Keep public, referenced pictures in this window only. Reopening the current
// edition reuses its preview, even if the host no longer permits hotlinking.
const pictures=new Map<string,{expires:number;value:Promise<string|undefined>}>();
const maximum=12*1024*1024;
async function load(url:string){
  const host=desktopHost();
  const source=host?.readClipboardPicture?await host.readClipboardPicture(url):url;
  const response=await fetch(source,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(4500)});
  if(!response.ok||Number(response.headers.get('Content-Length'))>maximum)return;
  const blob=await response.blob();
  if(blob.size>maximum||!/^image\/(png|jpeg|webp|gif|avif)$/i.test(blob.type))return;
  const data=await readGuidePhoto(new File([blob],'photo',{type:blob.type}));
  if(data.length<1024*1024)return data;
}
function read(url:string){
  const entry=pictures.get(url);
  if(entry&&entry.expires>Date.now())return entry.value;
  const value=load(url).catch(()=>undefined);
  const next={expires:Date.now()+30*60_000,value};
  pictures.set(url,next);
  void value.then(result=>{if(!result)next.expires=Date.now()+60_000;});
  if(pictures.size>24)pictures.delete(pictures.keys().next().value!);
  return value;
}

// Embed a bounded selection in the HTML, leaving online sources intact for the
// rest. A slow server cannot block viewing the finished chapters indefinitely.
export async function publicationPictures(urls:Set<string>,signal:AbortSignal){
  const pending=[...urls].filter(url=>publicImageLink(url)).slice(0,12);
  const cached=new Map<string,string>();
  if(!pending.length)return cached;
  let timer:number|undefined;
  let finished=false;
  async function consume(){
    while(pending.length&&!signal.aborted&&!finished){
      const url=pending.shift()!;
      const data=await read(url);
      if(data&&!signal.aborted&&!finished)cached.set(url,data);
    }
  }
  const stop=new Promise<void>(resolve=>{timer=window.setTimeout(resolve,4500);});
  await Promise.race([stop,Promise.all([consume(),consume(),consume()])]);
  finished=true;
  window.clearTimeout(timer);
  signal.throwIfAborted();
  return cached;
}
