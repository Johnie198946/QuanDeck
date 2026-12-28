import {useEffect,useMemo,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import {lookupPlaces} from '../../../src/integration/placeLookup';
import {searchGoogleNotePlaces} from '../../../src/integration/googlePlacesFrame';
import {hasSecret,isLocalOnly} from '../../../src/data/chat/privacy';
import {selectedPlace} from '../../../src/data/tripEdits';
import {distanceKm,mapCandidates} from '../../../src/data/tripCatalog';
import {sameMapPlace} from '../../../src/data/maps/replyMapLayers';
import {placeIcon,symbolGroup} from '../../../src/data/maps/placeSymbol';
import type {AtlasRow} from '../../../src/data/tripAtlas';
import type {StudioPlace} from '../../../src/data/travelStudio';
import type {PlaceSearchResult} from '../../../src/data/noteMap';
import {directPlace,withDestination} from '../placeSuggestions';
import {areaKind,areaReference} from '../../../src/data/maps/areaReference';
import {publicImageLink} from '../../../src/data/publicImageLink';

type Result={key:string;rows:PlaceSearchResult[];failed?:boolean};
const none:PlaceSearchResult[]=[];
export function useMapSearch(query:string,places:StudioPlace[],center:StudioPlace|undefined,radius:number,composing:boolean,catalog:AtlasRow[],lookingUp=false){
  const term=query.trim(),host=desktopHost();
  const direct=useMemo(()=>directPlace(term),[term]);
  const local=useMemo(()=>{
    if(composing||!term&&!center)return [];
    if(direct.choice){
      try{return [selectedPlace(direct.choice.place,'',places,'direct')]}catch{return []}
    }
    return mapCandidates(term,places,center,radius,catalog);
  },[term,places,center,radius,direct,composing,catalog]);
  const lat=center?.point.lat,lon=center?.point.lon;
  const nearby=center&&!center.point.personalPin&&lat!=null&&lon!=null&&Number.isFinite(lat)&&Number.isFinite(lon);
  // Search only a typed place. Never attach the note, an address taken from
  // a private stop, or a share link. A radius query uses its own cache scope.
  // A matching server card already has reviewed coordinates. Avoid
  // starting a second service while the Atlas lookup is in progress.
  const allowed=!lookingUp&&!(catalog.length&&local.length)&&!composing&&term.length>=2&&term.length<=120&&!direct.choice&&!direct.error&&
    !isLocalOnly(term)&&!hasSecret(term)&&!/[@\r\n<>\/\\]|(?:www\.|https?:|file:|blob:|data:)|(?:\d[- ]?){7}/iu.test(term)&&
    !!(center?nearby&&host?.googleNoteMapFrame:host?.googleNoteMapFrame||host?.searchEgoNotePlaces);
  const key=allowed?JSON.stringify([term,center&&[lat,lon,radius]]):'';
  const [result,setResult]=useState<Result>();
  useEffect(()=>{
    if(!key)return;
    const show=(rows:PlaceSearchResult[])=>setResult({key,rows});
    const fail=()=>setResult({key,rows:[],failed:true});
    if(nearby&&host?.googleNoteMapFrame){
      const frame=host.googleNoteMapFrame;
      const controller=new AbortController();
      const timer=setTimeout(()=>{
        void searchGoogleNotePlaces(frame,term,controller.signal,()=>{},true,{lat,lon,radiusKm:radius},true)
          .then(rows=>{if(!controller.signal.aborted)show(rows)},()=>{if(!controller.signal.aborted)fail()});
      },320);
      return ()=>{clearTimeout(timer);controller.abort()};
    }
    return lookupPlaces(host,term,show,fail,{delay:320,limit:12500,google:(frame,q,signal,onMatches)=>searchGoogleNotePlaces(frame,q,signal,onMatches,true,undefined,true)});
  },[host,key,nearby,lat,lon,radius,term]);
  const current=key&&result?.key===key?result:undefined;
  const rows=current?.rows??none;
  const {matches,details}=useMemo(()=>{
    const found=[...local];
    const details=new Map<string,{priceTier?:number;rating?:number;reviews?:number;thumbnail?:PlaceSearchResult['thumbnail']}>();
    for(const hit of rows){
      if(typeof hit?.label!=='string'||!hit.label.trim()||hasSecret(hit.label)||/[\r\n<>]|https?:/i.test(hit.label)||
        hit.lat==null||hit.lon==null||!Number.isFinite(hit.lat)||!Number.isFinite(hit.lon)||Math.abs(hit.lat)>90||Math.abs(hit.lon)>180)continue;
      if(hit.address&&(typeof hit.address!=='string'||hasSecret(hit.address)||/[\r\n<>]|https?:/i.test(hit.address)))continue;
      const known=places.find(p=>sameMapPlace(p.point,hit));
      const place=known??selectedPlace(hit,hit.address||'',[],'online');
      if(!known){
        const kind=typeof hit.kind==='string'&&/^[\p{L}][\p{L}\p{M}_-]{0,63}$/u.test(hit.kind)?hit.kind:undefined;
        place.kind=symbolGroup[placeIcon(kind,hit.label)];
        place.point.kind=kind||place.kind;
      }
      if(center&&(sameMapPlace(center.point,place.point)||distanceKm(place,center)>radius))continue;
      const alias=found.find(p=>p.key===place.key||sameMapPlace(p.point,place.point));
      if(!alias)found.push(place);
      const {priceTier,rating,reviewCount,thumbnail}=hit;
      details.set((alias||place).key,{
        ...thumbnail&&publicImageLink(thumbnail.url)&&publicImageLink(thumbnail.source)&&{thumbnail},
        ...Number.isInteger(priceTier)&&priceTier!>=0&&priceTier!<=4&&{priceTier},
        ...Number.isFinite(rating)&&rating!>0&&rating!<=5&&{rating},
        ...Number.isInteger(reviewCount)&&reviewCount!>=0&&{reviews:reviewCount}
      });
    }
    const area=!center&&!composing&&!direct.choice&&areaReference(term);
    if(area){
      const index=found.findIndex(p=>areaKind(p.point.kind||p.kind)&&!p.point.personalPin&&areaReference(p.name)?.city===area.city);
      if(index>=0)found.unshift(...found.splice(index,1));
      else{
        const result=withDestination(term,[],catalog)[0];
        if(result){
          const place=selectedPlace(result.place,area.country,places,result.origin==='atlas'?'atlas':'local');
          if(!found.some(p=>p.key===place.key))found.unshift(place);
        }
      }
    }
    return {matches:found,details};
  },[rows,local,center,places,radius,term,composing,direct,catalog]);
  return {matches,details,loading:!!key&&!current,failed:current?.failed,localCount:matches.length-details.size,remoteCount:details.size};
}
