import type {StudioPlace,TravelPhotoRef} from './travelStudio';
import {atlasCover,publicCover} from './placePreview';
import aliases from './atlasAliases.json';

const direct=new Map<string,{cover:string;preview:string}>(Object.entries(aliases));
export type AtlasPhoto=TravelPhotoRef & {preview?:string};

// These identifiers are for display only. Never persist a local file URL.
export function atlasPreview(photo:AtlasPhoto){
  const id=atlasCover(photo.url)?photo.url.split('/').at(-1)?.split('.')[0]:
    direct.get(photo.url)?.preview||photo.preview;
  if(id&&/^[a-f0-9]{64}$/.test(id))return id;
}

// A guide expands an existing public place. It is never part of a travel
// receipt, the personal materials index or a replay sent to an agent.
export interface AtlasGuide {
  name:string;
  region:string;
  source:string;
  checked:string;
  duration?:string;
  reason?:string;
  stops?:[string,string][];
  choice?:string;
  fee?:string;
  hours?:string;
  access?:string;
  tips?:string;
  references:[string,string][];
  photos:AtlasPhoto[];
}

export type GuidePage=Record<string,AtlasGuide>;

export function atlasGuideKey(place:StudioPlace){
  if(!place.profile.catalogAt||place.point.personalPin)return;
  const photo=place.profile.photos.find(p=>atlasCover(p.url));
  if(photo)return atlasPreview(photo);
  return place.profile.photos.map(p=>direct.get(p.url)?.cover).find(Boolean);
}

export function guideForPlace(place:StudioPlace,page?:GuidePage){
  const key=atlasGuideKey(place);
  const guide=key&&page?.[key];
  if(!guide||guide.name!==place.name||guide.region!==place.region)return;
  // Homonyms and a cover reused for a different attraction must never
  // inherit each other's ticket prices, route or pictures.
  if(place.sources.some(s=>s[2]===guide.source))return guide;
}

export function guideAlbum<T extends TravelPhotoRef>(original:T[],extra:AtlasPhoto[],first?:string){
  if(!extra.length)return original;
  const album:(T|AtlasPhoto)[]=[...original];
  for(const photo of extra){
    if(album.length>=8)break;
    if(!publicCover(photo)||album.some(p=>p.url===photo.url||p.page===photo.page))continue;
    album.push(photo);
  }
  const chosen=album.find(p=>p.url===first);
  if(chosen&&album.indexOf(chosen)>=8)album[7]=chosen;
  return album.slice(0,8);
}
