import {useEffect, useState} from 'react';
import {desktopHost, type NoteDeviceLocation} from '../../../src/integration/desktop';

type Fix = Extract<NoteDeviceLocation,{status:'ready'}>;
export type MapPosition = Awaited<ReturnType<typeof localRegion>>;
type PositionState = Exclude<NoteDeviceLocation,Fix> | MapPosition | {status:'idle'|'locating'};
let pending:Promise<NoteDeviceLocation> | undefined;

// The local coastline and city index are only needed after the user
// requests a position and a valid fix arrives. Share one sort with the title.
async function localRegion(fix:Fix) {
  const {default:data}=await import('./regionMapData.json');
  const parallel=Math.max(.08,Math.cos(fix.lat*Math.PI/180));
  const cities=data.cities.map(city=>{
    const dx=((city.lon-fix.lon+540)%360-180)*parallel;
    const dy=fix.lat-city.lat;
    return {name:city.name,dx,dy,distance:Math.hypot(dx,dy)};
  }).sort((a,b)=>a.distance-b.distance);
  const city=cities[0];
  const label=city?.distance<.24 ? city.name+'附近' : fix.lat.toFixed(2)+'°, '+fix.lon.toFixed(2)+'°';
  return {...fix,label,parallel,cities,land:data.land};
}

function locate(fresh:boolean):Promise<NoteDeviceLocation> {
  if(pending)return pending;
  const host=desktopHost();
  const browserPosition=()=>new Promise<NoteDeviceLocation>(resolve=>{
    if(!navigator.geolocation){resolve({status:'unavailable'});return;}
    navigator.geolocation.getCurrentPosition(({coords})=>resolve({
      status:'ready',lat:coords.latitude,lon:coords.longitude,accuracy:coords.accuracy,
    }),error=>resolve({status:error.code===1?'denied':error.code===3?'timeout':'unavailable'}),
    {enableHighAccuracy:false,maximumAge:fresh?0:60_000,timeout:12_000});
  });
  pending=(host?.noteDeviceLocation ? host.noteDeviceLocation() : browserPosition())
    .catch(():NoteDeviceLocation=>({status:'unavailable'}))
    .then((fix):NoteDeviceLocation=>{
      if(fix.status!=='ready')return fix;
      return Number.isFinite(fix.lat) && Math.abs(fix.lat)<=90 && Number.isFinite(fix.lon) && Math.abs(fix.lon)<=180
        && Number.isFinite(fix.accuracy) && fix.accuracy>=0
        ? {status:'ready',lat:Number(fix.lat.toFixed(2)),lon:Number(fix.lon.toFixed(2)),accuracy:Math.max(1000,fix.accuracy)} : {status:'unavailable'};
    })
    .finally(()=>{pending=undefined;});
  return pending;
}

export function useNoteDeviceLocation(noteId:string,enabled:boolean) {
  const [attempt,setAttempt]=useState<{noteId:string;count:number}>();
  const [reply,setReply]=useState<{noteId:string;position:PositionState}>();
  useEffect(()=>{
    if(!enabled || !attempt || attempt.noteId!==noteId){
      setReply(undefined);
      setAttempt(undefined);
      return;
    }
    let active=true;
    void locate(attempt.count>1).then(async fix=>{
      if(!active)return;
      const position=fix.status==='ready' ? await localRegion(fix) : fix;
      if(active)setReply({noteId,position});
    }).catch(()=>{if(active)setReply({noteId,position:{status:'unavailable'}});});
    return ()=>{active=false;};
  },[noteId,enabled,attempt]);
  const position:PositionState=enabled && reply?.noteId===noteId ? reply.position : {status:'idle'};
  const refresh=()=>{
    if(!enabled)return;
    setReply({noteId,position:{status:'locating'}});
    setAttempt(previous=>({noteId,count:previous?.noteId===noteId?previous.count+1:1}));
  };
  return {position,refresh};
}

export function positionMessage(position:PositionState) {
  switch(position.status) {
    case 'idle':return '这篇笔记还没有地点或路线。';
    case 'locating':return '正在获取当前位置…';
    case 'denied':return '定位未获授权。可在系统或浏览器设置中允许定位。';
    case 'timeout':return '定位超时，请检查无线网络后重试。';
    case 'unavailable':return '暂时无法获取当前位置，请检查定位服务和无线网络。';
    case 'ready':return '当前位置';
  }
}
