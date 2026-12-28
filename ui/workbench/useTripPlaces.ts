import {useEffect,useMemo,useState} from 'react';
import {lookupTripPlaces,permittedLookup,type AtlasReply,type AtlasSearch} from '../../src/data/tripAtlas';
import {desktopHost} from '../../src/integration/desktop';

const empty:AtlasReply={rows:[]};
export function useTripPlaces(question:string,area='',kind:AtlasSearch['kind']='suggest',center?:string){
  const request=useMemo(()=>({question:question.trim().slice(0,50000),area,kind,center}),[question,area,kind,center]);
  const [done,setDone]=useState<{request:AtlasSearch;reply:AtlasReply}>();
  const enabled=permittedLookup(request);
  useEffect(()=>{
    if(!enabled)return;
    let active=true;
    let retry:number|undefined;
    const read=desktopHost()?.travelPlaces;
    const find=(again:boolean)=>void lookupTripPlaces(request,read).then(reply=>{
      if(!active)return;
      setDone({request,reply});
      // Only retry a failed transport while this picker is still showing
      // the same query. Empty, successful responses are authoritative.
      if(!again&&reply.unavailable&&kind==='suggest'&&read&&navigator.onLine)
        retry=window.setTimeout(()=>find(true),750);
    });
    const timer=window.setTimeout(async()=>{
      if(kind!=='near'){find(false);return}
      // Nearby data may span several pages. Show each verified page as it
      // arrives. Changing the centre retires this entire chain of reads.
      const found=new Map<string,AtlasReply['rows'][number]>();
      for(let nearPage=0;active&&nearPage<4;nearPage++){
        const reply=await lookupTripPlaces({...request,nearPage},read);
        if(!active)return;
        if(reply.unavailable&&found.size)break;
        for(const row of reply.rows)if(!found.has(row.source))found.set(row.source,row);
        setDone({request,reply:{...reply,rows:[...found.values()]}});
        if(reply.nextNearPage!==nearPage+1)break;
      }
    },kind==='near'?0:kind==='material'?240:125);
    return ()=>{active=false;window.clearTimeout(timer);window.clearTimeout(retry)};
  },[enabled,kind,request]);
  // A stale response or the previous render's suggestions must never be
  // selectable for a different search. Do not wait for the effect to reset.
  const reply=done?.request===request?done.reply:undefined;
  const loading=enabled&&!reply;
  return {...reply??empty,loading,status:loading?'正在查在线地点库…':reply?.unavailable?'暂时连不上在线地点库':''};
}
