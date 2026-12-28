import type {StudioPlace,TravelPhotoRef} from '../travelStudio';
import type {AtlasRow} from '../tripAtlas';
import {destinationArea} from '../../../desktop/app/travel-query.mjs';
import {publicImageLink} from '../publicImageLink';

// Keep the user's cover first among photos suitable for this activity.
// Never copy a private attachment ID into a provider or travel item.
export function visiblePlacePhotos(place:StudioPlace,eligible=place.profile.photos){
  const album=place.capture?.album;
  if(!album)return eligible;
  const photos=eligible.filter(photo=>!album.hidden.includes(photo.url));
  const selected=photos.findIndex(photo=>photo.url===album.cover);
  if(selected>0)photos.unshift(...photos.splice(selected,1));
  return photos;
}

// Durable picker art is narrower than a photo returned by a map provider.
// No session URL, photo token, tracking parameters or image bytes cross a save.
export function atlasCover(url:string){
  return typeof url==='string'&&/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/[a-f0-9]{64}\.(?:jpg|png|webp)$/.test(url);
}
const text=(s?:string)=>typeof s==='string'&&s.length<=160&&!/[\p{C}<>]|https?:/iu.test(s)?s.trim():'';
export function catalogPhoto(value?:TravelPhotoRef|null):TravelPhotoRef|undefined{
  if(!value||!atlasCover(value.url))return;
  const page=publicImageLink(value.page),license=publicImageLink(value.license);
  const credit=text(value.credit),caption=text(value.caption),lic=text(value.lic);
  if(!page||/[?#]/.test(page)||!credit||!caption||!lic||!license||!/^https:\/\/(?:www\.)?creativecommons\.org\/(?:licenses|publicdomain)\//.test(license))return;
  return {url:value.url,page,credit,caption,lic,license};
}
export const publicSource=(url?:string)=>typeof url==='string'&&url.length<=1200&&
  /^https:\/\/(?:[a-z]{2}\.wikipedia|www\.wikidata)\.org\/wiki\/[^?#\s<>\\]+$/u.test(url)?url:undefined;

// Only a verified result for the named area can illustrate it. In particular
// do not use the first nearby venue for a homonymous business or hotel.
export function areaCover(label:string,rows:readonly AtlasRow[]){
  const area=destinationArea(label);
  if(!area)return;
  const eligible=rows.filter(row=>{
    const parts=row.region.split('·');
    return parts[0]===area.country&&parts.includes(area.city)&&catalogPhoto(row.photo);
  });
  const chosen=eligible.find(row=>/地标|古迹|历史建筑|建筑|山海|自然|街区|园林|公园|宫殿|观景台/.test(row.kind))||
    eligible.find(row=>!/美食|餐厅|餐饮|咖啡|住宿/.test(row.kind));
  if(chosen)return catalogPhoto(chosen.photo);
}
