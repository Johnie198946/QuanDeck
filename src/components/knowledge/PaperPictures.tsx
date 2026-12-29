import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {ImageLoading} from '../ui/LoadingState';
import {desktopHost} from '../../integration/desktop';
import type {CardPicture} from '../../data/agentCard';

type Task=()=>Promise<void>;
function pictureQueue(){
 const watching=new Map<Element,Task>(),near=new Set<Element>();
 let active=0,observer:IntersectionObserver|undefined;
 function forget(el:Element){
   observer?.unobserve(el);watching.delete(el);near.delete(el);
   if(!watching.size){observer?.disconnect();observer=undefined}
 }
 function pump(){
   while(active<2&&near.size){
     const el=near.values().next().value!;
     const run=watching.get(el);
     forget(el);
     if(!run||!el.isConnected)continue;
     active++;
     void run().finally(()=>{active--;pump()});
   }
 }
 return (el:Element,run:Task)=>{
   watching.set(el,run);
   if(typeof IntersectionObserver==='function'){
     observer??=new IntersectionObserver(entries=>{
       for(const entry of entries){
         if(entry.isIntersecting&&watching.has(entry.target))near.add(entry.target);
         else near.delete(entry.target);
       }
       pump();
     },{root:el.closest('.pageScroll'),rootMargin:'760px 0px'});
     observer.observe(el);
   }else{near.add(el);pump()}
   return ()=>forget(el);
 };
}
const Context=createContext<ReturnType<typeof pictureQueue>|null>(null);
export const usePictureQueue=()=>useContext(Context);

// Opt in only around a note's paper. Leaving a page drops queued work. A
// photo moving outside the prefetch margin loses its place until it returns.
export function PaperPictures({children}:{children:ReactNode}){
 const [queue]=useState(pictureQueue);
 return <Context.Provider value={queue}>{children}</Context.Provider>;
}
export function PaperThumb({photo,queue}:{photo:CardPicture;queue:ReturnType<typeof pictureQueue>}){
 const img=useRef<HTMLImageElement>(null);
 const [failed,fail]=useState(false);
 const [reading,setReading]=useState(false);
 useEffect(()=>{
   const el=img.current!;
   let live=true;
   const cancel=queue(el,async()=>{
     setReading(true);
     try{
       const host=desktopHost();
       const src=photo.display||!host?.travelPicture?photo.url:await host.travelPicture(photo.url);
       if(!live)return;
       if(!src){fail(true);return}
       el.src=src;
       await el.decode();
       if(live)setReading(false)
     }catch{if(live)fail(true)}
   });
   return ()=>{live=false;cancel()};
 },[queue,photo.url,photo.display]);
 if(failed)return <span className="qac-album-failure">照片暂不可用</span>;
 return <><img ref={img} aria-busy={reading||undefined} decoding="async" referrerPolicy="no-referrer"
   alt={photo.subject+(photo.caption&&photo.caption!==photo.subject?' · '+photo.caption:'')}/>{reading&&<ImageLoading/>}</>;
}
