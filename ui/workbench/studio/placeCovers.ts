import {useCallback,useSyncExternalStore} from 'react';
import {useOnline} from '../../../src/components/layout/useOnline';
import {pointUrl,recommendationPoint,type StudioPlace,type TravelPhotoRef} from '../../../src/data/travelStudio';
import {publicImageLink} from '../../../src/data/publicImageLink';
import {hashText} from '../../../src/data/contentHash';
import {openIdeaAlbum} from '../../../src/data/studioStore';
import type {GoogleNotePoint,PlaceGuide} from '../../../src/data/noteMap';
import {desktopHost} from '../../../src/integration/desktop';
import {readGoogleNoteGuide} from '../map/searchGoogleNotePlaces';
import {noteMapGeneration,subscribeNoteMapGeneration} from '../map/noteMapSession';
import {guideIssue,readPlaceGuide} from '../PlaceGuidePanel';
import type {GuideCheck} from '../../../src/data/noteTravelSnapshots';

export type ViewPhoto=TravelPhotoRef & {fileId?:string;preview?:string;packagedOnly?:boolean;authors?:PlaceGuide['photos'][number]['authors'];google?:boolean;cached?:boolean};

export function viewPhotoId(p:ViewPhoto){
  if(!p.google)return p.fileId||p.url;
  const url=new URL(p.url);
  // Search, cover and full-size results often differ only by their size.
  return 'google:'+hashText(url.hostname+url.pathname.replace(/=(?:s|w|h)\d+.*$/u,''));
}

export function placeAlbum(place:StudioPlace,original:ViewPhoto[]):ViewPhoto[]{
  const album=place.capture?.album;
  if(!album)return original;
  const local=album.photos.map(({fileId,source,credit,shared}):ViewPhoto=>({
    fileId,url:'attachment:'+fileId,page:source||'',caption:shared?'原笔记配图':place.name,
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

type Cover={
  google?:ViewPhoto;wiki?:ViewPhoto;preview?:ViewPhoto;searching:boolean;repairing?:boolean;recheck?:boolean;issue?:string;
  reading?:boolean;full?:GuideCheck & {photos:ViewPhoto[]};
};
type Listener=()=>void;

// A live subscription, shared by chat, tiles and the open sheet. Never save
// a Maps media URL in a note, a thumbnail cache or a completed-request cache.
const active=new Map<string,ReturnType<typeof createCover>>();
function createCover(place:StudioPlace,point:GoogleNotePoint){
  const host=desktopHost();
  const listeners=new Set<Listener>();
  const repairs=new Set<string>();
  const controller=new AbortController();
  const {signal}=controller;
  let state:Cover={searching:false};
  let started=false;
  let timer:number|undefined,recheck:number|undefined,attempt=0;
  const backoff=[1200,5000];
  function publish(change:Partial<Cover>){
    if(signal.aborted)return;
    state={...state,...change};
    for(const receive of listeners)receive();
  }
  function recover(issue:string){
    if(signal.aborted)return;
    const delay=navigator.onLine&&!state.full?.photos.length&&backoff[attempt++];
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
    if(started||signal.aborted||!listeners.size||!navigator.onLine||state.reading||state.full?.photos.length)return;
    started=true;
    if(host?.googleNoteMapFrame)publish({searching:true});
    void search();
    const {label,lat,lon}=point;
    if(host?.notePlaceGuide&&!place.profile.photos.length&&point.openSource&&!point.placeId&&!point.personalPin&&
       Number.isFinite(lat)&&Number.isFinite(lon)){
      void host.notePlaceGuide({label,lat,lon,wikiOnly:true,coverOnly:true})
        .then(guide=>publish({wiki:guidePhotos(place,guide)[0]}),()=>{});
    }
  }
  // Details and cover-only requests finish independently. A late empty
  // cover cannot clear a good album. Drop everything with the last view.
  function present(result:GuideCheck,reading=false){
    if(signal.aborted)return;
    const photos=guidePhotos(place,result.guide);
    if(photos.length){
      window.clearTimeout(timer);
      window.clearTimeout(recheck);
    }
    publish({reading,full:{...result,photos},...photos.length&&{searching:false}});
  }
  return {
    listeners,
    snapshot:()=>state,
    subscribe(receive:Listener,lookup:boolean){
      listeners.add(receive);
      if(lookup)queueMicrotask(()=>{if(listeners.has(receive))start()});
    },
    read(manual:boolean){
      if(signal.aborted||state.reading||!manual&&state.full?.photos.length)return;
      publish({reading:true});
      void readPlaceGuide(point,signal,guide=>present({guide},true))
        .then(result=>present(result),error=>present({issue:guideIssue(error)}));
    },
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
        if(!signal.aborted&&!state.google&&!state.wiki&&!state.full?.photos.length&&!state.recheck&&!manual&&recheck===undefined)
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

// Observers (dialogue, sheet, offscreen and map thumbnails) can join before
// a source exists. Observing must never initiate a provider request.
export function usePlaceCover(noteId:string,place:StudioPlace,mode:'lookup'|'observe'|false){
  const generation=useSyncExternalStore(subscribeNoteMapGeneration,noteMapGeneration);
  const online=useOnline();
  const point=recommendationPoint(place);
  const key=JSON.stringify([generation,noteId,place.turn,place.profile.id,place.key,place.region,point.label,point.address,point.matchNames,point.placeId,
    point.lat,point.lon,point.openSource,point.personalPin,place.capture?.album?.cover,place.capture?.album?.hidden]);
  const subscribe=useCallback((receive:Listener)=>{
    if(!mode)return ()=>{};
    const existing=active.get(key);
    const current=existing?.snapshot();
    if(!online&&!current?.google&&!current?.full?.photos.length)return ()=>{};
    const entry=existing??createCover(place,point);
    active.set(key,entry);
    entry.subscribe(receive,mode==='lookup'&&online);
    return ()=>{
      entry.listeners.delete(receive);
      // A tab switch unmounts the old row before subscribing the new
      // one. Let the new view take over in this same React commit.
      if(!entry.listeners.size)queueMicrotask(()=>{
        if(!entry.listeners.size&&active.get(key)===entry){entry.close();active.delete(key)}
      });
    };
  },[key,mode,online]);
  const cover=useSyncExternalStore(subscribe,()=>mode?active.get(key)?.snapshot():undefined);
  const read=useCallback((manual=false)=>active.get(key)?.read(manual),[key]);
  return {key,cover,online,read,fail:(url:string)=>active.get(key)?.fail(url),
    repair:(manual=false)=>active.get(key)?.repair(noteId,place,manual)};
}
