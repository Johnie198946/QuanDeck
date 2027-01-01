import subjects from './atlasSubjects.json';
import {type publicAreas,stopName} from '../../desktop/app/travel-query.mjs';
import type {StudioPlace} from './travelStudio';

// A read-only index of the photos already shipped with the client. An
// empty bucket refers to the map's landmark catalogue, not a cloud hit.
export type PhotoSubject={name:string;region:string;bucket:string;labels:string[]};
const forms:Record<string,string[]>={
  '天龙寺':['天龍寺'],
  '兼六园':['兼六園','Kenrokuen'],
  '金泽21世纪美术馆':['金沢21世紀美術館','金澤21世紀美術館','金泽二十一世纪美术馆'],
};
const subjectKey=(name:string)=>stopName(name).replace(/[・･]/gu,'');
// The same public subject must retain its identity across aliases and areas.
// Defer normalization until the first local photo lookup in this window.
let catalog:PhotoSubject[]|undefined;
function photoIndex(keys:(row:PhotoSubject)=>string[]){
  let index:Map<string,PhotoSubject[]>|undefined;
  return (key:string)=>{
    if(!index){
      catalog??=subjects.map(([name,region,bucket,...aliases])=>
        ({name,region,bucket,labels:[name,...aliases,...(forms[name]??[])]}));
      const groups=new Map<string,PhotoSubject[]>();
      for(const row of catalog)for(const id of keys(row)){
        const group=groups.get(id);
        if(!group)groups.set(id,[row]);
        else if(group.at(-1)!==row)group.push(row);
      }
      index=groups;
    }
    return index.get(key);
  }
}
const byName=photoIndex(row=>row.labels.map(subjectKey));
const byArea=photoIndex(({region})=>{
  const [country,...cities]=region.split('·');
  return cities.map(city=>country+'·'+city);
});

const regionKey=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s・･·，,、/]/gu,'')
  .replace(/金[沢澤]/gu,'金泽').replace(/石川[県縣]/gu,'石川县').replace(/市$/u,'');
function sameLocality(subject:PhotoSubject,region:string){
  const [country,...places]=subject.region.split('·');
  const city=places.at(-1);
  if(!city||!region)return false;
  const key=regionKey(region);
  if(key===regionKey(subject.region)||key===regionKey(places.join('')))return true;
  const local=key.startsWith(country)?key.slice(country.length):key;
  // Reject an unrelated municipality in the same prefecture. These forms
  // describe one locality, not a search across all cities in the region.
  if(local===city||local===city+'府'+city||local===city+'县'+city)return true;
  if(country==='日本'){
    if(city==='金泽'&&/^石川县?金泽$/u.test(local))return true;
    if((city==='飞驒高山'||subject.name==='高山阵屋')&&/^(?:岐阜[县県縣]?)?(?:飞驒|飛騨)?高山$/u.test(local))return true;
    if(subject.name==='关西国际机场'&&/^(?:大阪府?)?泉佐野$/u.test(local))return true;
    if(places.length===2&&/^[县県縣府]$/u.test(local.slice(places[0].length,-city.length))&&
      local.startsWith(places[0])&&local.endsWith(city))return true;
    if(city==='京都'||city==='大阪')return local===city+'府';
  }
  return false;
}

export function registeredSubject(label:string){
  return !!byName(subjectKey(label));
}

export function namedSubject(label:string,region:string){
  const rows=byName(subjectKey(label))?.filter(s=>sameLocality(s,region));
  return rows?.length===1?rows[0]:undefined;
}

// No pins, merchant branches, corrected locations or removed pictures
// are inferred from a city name. Existing photos and sources win in the UI.
export function placeSubject(place:StudioPlace){
  const {capture,point,region,name,local}=place;
  if(!region||capture?.pin||capture?.fields.includes('address')||capture?.album?.hidden.length||
    point.personalPin||point.placeId||place.added&&!place.added.lookup&&!(point.openSource&&place.profile.catalogAt)||
    /住宿|餐厅|门店|酒店|旅馆|民宿|分店|商户|restaurant|hotel/iu.test(place.kind))return;
  const matched=namedSubject(name,region);
  if(!matched)return;
  if(local&&local!==name){
    if(registeredSubject(local)&&namedSubject(local,region)!==matched)return;
  }
  if(point.lat!=null||point.lon!=null){
    // The landmark reader checks the actual point. A guide has no
    // coordinates of its own, so require its source when a pin is present.
    if(matched.bucket&&!point.openSource)return;
  }
  return matched;
}

// Only a complete public label from the local index can fill a gap in
// an answer. A unique destination in this trip must independently agree.
export function routeSubjects(areas:ReturnType<typeof publicAreas>){
  return new Set(areas.flatMap(a=>byArea(a.country+'·'+a.city)??[]));
}
