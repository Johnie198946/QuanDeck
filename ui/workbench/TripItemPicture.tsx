import {useEffect,useState,useSyncExternalStore} from 'react';
import type {TripItem} from '../../src/data/tripPlan';
import {Icon} from '../../src/components/ui/Icon';
import {MaterialThumbnail} from './BriefAttachmentGallery';
import {collectTripPhoto,collectedTripPhotos,photographUrl,subscribeTripPhotos,tripCoverPoint,tripPhotoRevision} from '../../src/data/maps/tripCoverPhotos';

export const transitTitle=/(?:地铁|高铁|列车|乘车|火车|动车|铁路|railway|train\b)/iu;
function TrainIcon({size=18}:{size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5.5" y="3" width="13" height="15" rx="4"/><path d="M6 11h12m-9 4h1m4 0h1M8 18l-2.5 3m10.5-3 2.5 3"/></svg>;
}
export function ItemPicture({item,index=0,project,details=false,lookupPhoto=true}:{lookupPhoto?:boolean;item:TripItem;index?:number;project:string;details?:boolean}) {
  const [failed,setFailed]=useState<Set<string>>(()=>new Set());
  useSyncExternalStore(subscribeTripPhotos,tripPhotoRevision);
  const image=details?item.images[index]:item.images.find(photo=>photo.file || photographUrl(photo.url,photo.name)&&!failed.has(photo.url!));
  const destination=details?undefined:tripCoverPoint(item);
  const originals:{url?:string;name?:string;credit?:string}[]=[{url:photographUrl(image?.url,image?.name),name:image?.name},{url:photographUrl(destination?.photo?.url),credit:destination?.photo?.credit},
    ...(destination?.receiptPhotos??[]).map(url=>({url:photographUrl(url)}))];
  const photo:typeof originals[number]|undefined=[...originals,...collectedTripPhotos(destination)].find(p=>p.url&&!failed.has(p.url));
  const lookup=lookupPhoto&&destination&&!image?.file&&!photo?.url;
  const key=lookup?JSON.stringify(destination):'';
  useEffect(()=>{
    if(!key)return;
    const fetch=()=>collectTripPhoto(JSON.parse(key));
    fetch();window.addEventListener('online',fetch);return ()=>window.removeEventListener('online',fetch);
  },[key]);
  if(image?.file)return <MaterialThumbnail source={{file:image.file,storage:image.storageId??project,...(image.noteId?{noteId:image.noteId}:{owner:{kind:'trip',itemId:item.id}})}} fallback={<Icon name="picture" size={20}/>}/>;
  if(photo?.url)return <img src={photo.url} alt={('name' in photo&&photo.name)||destination?.label||image?.name||item.title} title={'credit' in photo?photo.credit:undefined}
    draggable={false} decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(previous=>new Set(previous).add(photo.url!))}/>;
  if(details)return <span className="qtrip-image-unavailable">图片暂时无法加载</span>;
  return transitTitle.test(item.title)?<TrainIcon/>:<Icon name={destination?'map-pin':'list-bullets'} size={19}/>;
}
