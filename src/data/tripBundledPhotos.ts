import refs from './atlasPhotoRefs.json';
import {foldedName,nameIdentity} from '../../desktop/app/travel-place-names.mjs';
import {namedSubject,placeSubject} from './tripSubjects';
import type {StudioPlace,TravelPhotoRef} from './travelStudio';
import {closeToPhoto,protectedCover} from './tripCardCovers';

const pins=new Map(Object.entries(refs.pins));
const views=new Map(Object.entries(refs.views));
const reviewed=new Map(refs.covers.map(item=>[item.ref,item]));
const osm='https://www.openstreetmap.org/';
const images=new Map(refs.images.map(item=>[item.name,item]));
const originals=new Map<TravelPhotoRef,string>(refs.images.map(item=>[item.photo,item.preview]));
for(const {jpeg,photo} of reviewed.values())if(jpeg)originals.set(photo,jpeg);
// Only objects from this build's attribution index can select a bundled file.
// An incoming profile, URL or note cannot choose a path on the user's disk.
export function cardImageFile(photo:TravelPhotoRef){
  const id=originals.get(photo);
  return id?'travel/open-images/'+id+'.jpg':undefined;
}

// A translated map label is sometimes neither the guide's title nor one
// of its aliases. This binding is specific to the reviewed map object.
// The lookup must not rename a card or change any subsequent search.
function photoView(place:StudioPlace){
  const ref=place.point.openSource;
  if(!ref?.startsWith(osm)||!place.profile.catalogAt||protectedCover(place))return;
  const view=views.get(ref.slice(osm.length));
  if(view&&view.local===place.local&&view.label===place.name&&view.kind===place.kind&&
    view.area===place.region&&closeToPhoto(place,view.point[0],view.point[1],40))return view;
}
export function cardPhotoSubject(place:StudioPlace){
  const view=photoView(place);
  return view?namedSubject(view.name,view.region):placeSubject(place);
}

export function guideSourceMatches(place:StudioPlace,article:string){
  const {openSource}=place.point;
  if(!openSource||openSource===article)return true;
  if(!openSource.startsWith(osm))return false;
  const key=openSource.slice(osm.length);
  // An individually reviewed view must never fall through to the whole
  // album. Some old labels describe a shop or a facility on the grounds.
  if(reviewed.has(key))return false;
  if(views.has(key))return photoView(place)?.source===article;
  const pin=pins.get(key);
  return pin?.[0]===article&&closeToPhoto(place,Number(pin[1]),Number(pin[2]));
}

// Some old catalogue selections kept the OSM ID in sources only. Recover
// it for photo verification, without changing the saved point or its URL.
export function photoSubjectPlace(place:StudioPlace){
  if(!place.profile.catalogAt||place.point.openSource||protectedCover(place))return place;
  const ids=place.sources.filter(s=>/^https:\/\/www\.openstreetmap\.org\/(?:node|way|relation)\/[1-9]\d*$/u.test(s[2]));
  if(ids.length!==1)return place;
  return {...place,point:{...place.point,openSource:ids[0][2]}};
}

const locality=(region:string)=>foldedName(region).replace(/^日本/u,'').replace(/県/gu,'县');
function matchesArea(name:string,region:string){
  const city=locality(region);
  if(name==='小牧港')return /^(?:富山县?|(?:富山县?)?砺波市?)$/u.test(city);
  if(name==='大牧温泉')return /^(?:富山县?|(?:富山县?)?南砺市?)$/u.test(city);
  return /^(?:京都(?:府|市)?|京都府京都市?)$/u.test(city);
}
function publicName(label:string,region:string){
  const subject=namedSubject(label,region);
  if(subject)return subject.name;
  const single=nameIdentity(label,region);
  if(images.has(single)||single==='三年坂与二年坂')return single;
  const parts=label.normalize('NFKC').replace(/\)$/u,'').split(/\s*(?:[、,和与及/(]| · )\s*/u);
  if(parts.length<2||parts.length>4)return single;
  const names=parts.map(part=>nameIdentity(part,region));
  if(names.every(n=>n==='三年坂'||n==='二年坂'||n==='三年坂与二年坂'))
    return new Set(names).size===1?names[0]:'三年坂与二年坂';
  if(names.every(n=>n==='大牧温泉'||n==='小牧港')&&new Set(names).size===2)return '小牧港至大牧温泉';
  return single;
}

// Old cards can predate both the map ID and the cover field. Only full,
// reviewed names in the expected locality qualify. No fuzzy link, ordering
// decision, pin, or photo is ever written back to the original note.
export function bundledCardPhotos(place:StudioPlace):TravelPhotoRef[]{
  if(protectedCover(place)||!place.region||!place.name)return [];
  const {name,kind,region,local,point}=place;
  const binding=point.openSource?.startsWith(osm)?reviewed.get(point.openSource.slice(osm.length)):undefined;
  if(binding){
    return place.profile.catalogAt&&binding.label===name&&binding.local===local&&binding.kind===kind&&
      binding.area===region&&closeToPhoto(place,binding.point[0],binding.point[1],8)?[binding.photo]:[];
  }
  const pinned=point.lat!=null||point.lon!=null;
  if(/分店|支店|别馆|別館|本店|商户|酒吧|餐厅|餐饮|咖啡|商店|restaurant|branch|cafe/iu.test(kind))return [];
  const main=publicName(name,region);
  const walk=main==='三年坂与二年坂';
  const boat=main==='小牧港至大牧温泉';
  if(boat?!/^富山县?$/u.test(locality(region)):!matchesArea(main,region)||!walk&&!images.has(main))return [];
  if(/酒店|旅馆|民宿|住宿|hotel/iu.test(kind)&&main!=='大牧温泉'&&!boat)return [];
  const companion=local&&local!==name?publicName(local,region):main;
  const options=walk?['三年坂','二年坂']:boat?['小牧港','大牧温泉']:[main];
  if(companion!==main&&!options.includes(companion))return [];
  return options.flatMap(label=>{
    const row=images.get(label);
    if(!row)return [];
    if(point.openSource&&point.openSource!==row.osm&&point.openSource!==row.source)return [];
    if(pinned&&(!row.point||!closeToPhoto(place,row.point[0],row.point[1])))return [];
    if(place.added&&!place.added.lookup&&!point.openSource&&!place.profile.catalogAt&&!place.fromAnswer)return [];
    return [row.photo];
  });
}
