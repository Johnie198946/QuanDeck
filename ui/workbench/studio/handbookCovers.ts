import {acquireNotePicture} from '../../../src/components/knowledge/NoteThumbnail';
import {isRaster} from '../../../src/data/exportImages';
import {tripPhotoLimit,type personalCovers} from '../../../src/data/tripPublicationPictures';

// Repaint the visible pixels. The handbook never receives the original
// attachment, its name, embedded location, camera data or file identifier.
async function paint(url:Promise<string>,signal:AbortSignal){
  const img=new Image();
  try{
    const src=await url;
    if(signal.aborted||!src.startsWith('blob:'))return;
    img.src=src;
    await img.decode();
    if(signal.aborted||!img.naturalWidth||!img.naturalHeight)return;
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1440/Math.max(img.naturalWidth,img.naturalHeight));
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',.84);
  }finally{img.removeAttribute('src')}
}

export async function prepareHandbookCovers(noteId:string,covers:ReturnType<typeof personalCovers>,signal:AbortSignal){
  const images=new Map<string,string>();
  let remaining=tripPhotoLimit;
  const deadline=performance.now()+15000;
  for(const {key,file} of covers.values()){
    const timeLeft=deadline-performance.now();
    if(signal.aborted||remaining<=0||timeLeft<=0||images.size>=200)break;
    const picture=acquireNotePicture(noteId,file,'enlarged');
    const stop=new AbortController();
    const cancel=()=>stop.abort();
    signal.addEventListener('abort',cancel,{once:true});
    const timer=window.setTimeout(cancel,Math.min(8000,timeLeft));
    try{
      const data=await Promise.race([paint(picture.url,stop.signal),
        new Promise<undefined>(done=>stop.signal.addEventListener('abort',()=>done(undefined),{once:true}))]);
      if(!signal.aborted&&isRaster(data)&&data.length<=remaining){
        images.set(key,data);
        remaining-=data.length;
      }
    }catch{/* A removed or unreadable attachment must not trigger a remote lookup. */}
    finally{
      window.clearTimeout(timer);
      signal.removeEventListener('abort',cancel);
      picture.release();
    }
  }
  return {images,remaining};
}
