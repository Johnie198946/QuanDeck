import {useEffect,useState,useSyncExternalStore} from 'react';
import {useOnline} from '../../../src/components/layout/useOnline';
import {pointUrl,recommendationPoint,type StudioPlace,type TravelPhotoRef} from '../../../src/data/travelStudio';
import {publicImageLink} from '../../../src/data/publicImageLink';
import {hashText} from '../../../src/data/contentHash';
import {openIdeaAlbum} from '../../../src/data/studioStore';
import type {GoogleNotePoint,PlaceGuide} from '../../../src/data/noteMap';
import {desktopHost} from '../../../src/integration/desktop';
import {readGoogleNoteGuide} from '../map/searchGoogleNotePlaces';
import {noteMapGeneration,subscribeNoteMapGeneration} from '../map/noteMapSession';
import {guideIssue} from '../PlaceGuidePanel';

export type ViewPhoto=TravelPhotoRef & {fileId?:string;preview?:string;authors?:PlaceGuide['photos'][number]['authors'];google?:boolean;cached?:boolean};

export function viewPhotoId(p:ViewPhoto){
  if(!p.google)return p.fileId||p.url;
  const url=new URL(p.url);
  // Search, cover and full-size results often differ only by their size.
  return 'google:'+hashText(url.hostname+url.pathname.replace(/=(?:s|w|h)\d+.*$/u,''));
}

export function placeAlbum(place:StudioPlace,original:ViewPhoto[]):ViewPhoto[]{
  const album=place.capture?.album;
  if(!album)return original;
  const local=album.photos.map(({fileId,source,credit}):ViewPhoto=>({
    fileId,url:'attachment:'+fileId,page:source||'',caption:place.name,
    credit:credit||(source?new URL(source).hostname:'我的照片'),
  }));
  const photos=[...local,...original.filter(p=>!album.hidden.includes(viewPhotoId(p)))];
  const at=photos.findIndex(p=>viewPhotoId(p)===album.cover);
  if(at>0)photos.unshift(...photos.splice(at,1));
  return photos;
}

export function guidePhotos(place:Pick<StudioPlace,'point'|'name'>,guide?:PlaceGuide){
  const photos:ViewPhoto[]=[];
  if(guide)for(const p of guide.photos){
    const url=publicImageLink(p.url);
    if(!url||photos.some(x=>x.url===url))continue;
    const google=!!p.authors||new URL(url).hostname.endsWith('.googleusercontent.com');
    const page=publicImageLink(p.source||(google?guide.map||pointUrl(place.point):guide.summarySource));
    if(page)photos.push({url,page,credit:p.credit,authors:p.authors,google,caption:place.name||guide.title});
  }
  return photos;
}

type Cover={google?:ViewPhoto;wiki?:ViewPhoto;preview?:ViewPhoto;searching:boolean;repairing?:boolean;recheck?:boolean;issue?:string};
type Listener=(cover:Cover)=>void;

// A live subscription, shared by chat, tiles and the open sheet. Never save
// a Maps media URL in a note, a thumbnail cache or a completed-request cache.
const active=new Map<string,ReturnType<typeof startCover>>();
function startCover(place:StudioPlace,point:GoogleNotePoint){
  const host=desktopHost();
  const listeners=new Set<Listener>();
  const repairs=new Set<string>();
  const controller=new AbortController();
  const {signal}=controller;
  let state:Cover={searching:!!host?.googleNoteMapFrame};
  let timer:number|undefined,recheck:number|undefined,attempt=0;
  const backoff=[1200,5000];
  function publish(change:Partial<Cover>){
    if(signal.aborted)return;
    state={...state,...change};
    for(const receive of listeners)receive(state);
  }
  function recover(issue:string){
    if(signal.aborted)return;
    const delay=navigator.onLine&&backoff[attempt++];
    publish({google:undefined,issue,searching:!!delay});
    if(delay)timer=window.setTimeout(search,delay);
  }
  async function search(){
    if(!host?.googleNoteMapFrame||signal.aborted)return;
    const {label,placeId,address,lat,lon,matchNames}=point;
    try{
      const album=place.capture?.album;
      const custom=album?.cover?.startsWith('google:')||album?.hidden.some(id=>id.startsWith('google:'));
      const guide=await readGoogleNoteGuide(route=>host.googleNoteMapFrame!(route),
        {label,placeId,address,lat,lon,matchNames},signal,!custom);
      const choices=guidePhotos(place,guide);
      const photo=custom?placeAlbum(place,choices).find(p=>p.google):choices[0];
      if(photo)publish({google:photo,issue:undefined,searching:false});
      else if(custom&&choices.length)publish({searching:false});
      else if(guide.photosUnavailable||guide.photos.length)recover('地点照片暂时无法加载。');
      else publish({searching:false,issue:'Google Maps 暂无这个地点的照片。'});
    }catch(error){
      if(signal.aborted)return;
      const issue=guideIssue(error);
      if(issue.unmatched||/密钥|授权|未启用|配额|额度|配置 Google/.test(issue.message))
        publish({issue:issue.message,searching:false});
      else recover(issue.message);
    }
  }
  // Both can start at once. Only independently verified points may be
  // sent to the public image provider. Never reuse a Google coordinate.
  function start(){
    if(signal.aborted||!listeners.size)return;
    void search();
    const {label,lat,lon}=point;
    if(host?.notePlaceGuide&&!place.profile.photos.length&&point.openSource&&!point.placeId&&!point.personalPin&&
       Number.isFinite(lat)&&Number.isFinite(lon)){
      void host.notePlaceGuide({label,lat,lon,wikiOnly:true,coverOnly:true})
        .then(guide=>publish({wiki:guidePhotos(place,guide)[0]}),()=>{});
    }
  }
  queueMicrotask(start);
  return {
    listeners,
    subscribe(receive:Listener){listeners.add(receive);receive(state)},
    repair(noteId:string,target:StudioPlace,manual=false){
      const id=JSON.stringify([noteId,target.turn,target.profile.id,target.profile.photos.map(p=>p.url),state.recheck]);
      if(signal.aborted||state.google||state.wiki||state.preview||!manual&&repairs.has(id))return;
      const work=openIdeaAlbum(noteId,target,signal);
      if(!work)return;
      repairs.add(id);
      publish({repairing:true});
      void work.catch(()=>undefined).then(preview=>{
        publish({repairing:false,...preview&&{preview}});
        // Wake mounted consumers only once. They recheck their latest
        // profile, so a late working cover cancels the next search.
        if(!signal.aborted&&!state.google&&!state.wiki&&!state.recheck&&!manual&&recheck===undefined)
          recheck=window.setTimeout(()=>publish({recheck:true}),4000);
      });
    },
    fail(url:string){
      if(state.google?.url===url)recover('地点照片暂时无法加载。');
      if(state.wiki?.url===url)publish({wiki:undefined});
      if(state.preview?.url===url)publish({preview:undefined});
    },
    close(){window.clearTimeout(timer);window.clearTimeout(recheck);controller.abort()},
  };
}

export function usePlaceCover(noteId:string,place:StudioPlace,enabled:boolean,existingOnly=false){
  const generation=useSyncExternalStore(subscribeNoteMapGeneration,noteMapGeneration);
  const online=useOnline();
  const point=recommendationPoint(place);
  const key=JSON.stringify([generation,noteId,place.key,point.label,point.address,point.matchNames,point.placeId,
    point.lat,point.lon,point.openSource,point.personalPin,place.capture?.album?.cover,place.capture?.album?.hidden]);
  const [result,set]=useState<{key:string;cover:Cover}>();
  const cover=result?.key===key?result.cover:undefined;
  const subscribed=enabled&&(online||!!cover?.google);
  useEffect(()=>{
    if(!subscribed||existingOnly&&!active.has(key))return;
    const entry=active.get(key)??startCover(place,point);
    active.set(key,entry);
    const receive=(cover:Cover)=>set({key,cover});
    entry.subscribe(receive);
    return ()=>{
      entry.listeners.delete(receive);
      // A tab switch unmounts the old row before subscribing the new
      // one. Let the new view take over in this same React commit.
      if(!entry.listeners.size)queueMicrotask(()=>{
        if(!entry.listeners.size&&active.get(key)===entry){entry.close();active.delete(key)}
      });
    };
  },[key,subscribed,existingOnly]);
  return {key,cover,online,fail:(url:string)=>active.get(key)?.fail(url),
    repair:(manual=false)=>active.get(key)?.repair(noteId,place,manual)};
}
