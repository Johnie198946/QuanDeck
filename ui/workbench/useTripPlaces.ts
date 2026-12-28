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
    const timer=window.setTimeout(()=>{
      void lookupTripPlaces(request,desktopHost()?.travelPlaces).then(reply=>{
        if(active)setDone({request,reply});
      });
    },kind==='near'?0:kind==='material'?240:125);
    return ()=>{active=false;window.clearTimeout(timer)};
  },[enabled,kind,request]);
  // A stale response or the previous render's suggestions must never be
  // selectable for a different search. Do not wait for the effect to reset.
  const reply=done?.request===request?done.reply:undefined;
  const loading=enabled&&!reply;
  return {...reply??empty,loading,status:loading?'正在查在线地点库…':reply?.unavailable?'暂时连不上在线地点库':''};
}
