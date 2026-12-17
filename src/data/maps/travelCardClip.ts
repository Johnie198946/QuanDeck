import {hashText} from '../contentHash';
import {routeLegs,routeStops,type GoogleNoteRoute} from '../noteMap';
import {atlasDisplayMode,atlasModeNames,atlasNoteMap,type AtlasRouteInput} from './confirmedRoute';
import {providerMapUrl} from './readingPlace';
import {receiptPlacePoint,type ReceiptPlace,type ReceiptPlaces} from './receiptPlaces';
import type {NoteRecord} from '../knowledgeNotes';
import type {TravelReply} from '../noteFlightReferences';

export type TravelMapCard=ReceiptPlaces|(AtlasRouteInput&{kind:'route'});
export function mapCardForRoute(route:GoogleNoteRoute,title:string,sourceUrl?:string):TravelMapCard{
  const stops=routeStops(route);
  const legs=routeLegs(route);
  if(!legs.length)return {kind:'places',title,places:stops.map(p=>({
    name:p.label,address:p.address,placeId:p.placeId,lat:p.lat,lon:p.lon,
    photoUrl:p.receiptPhotos?.[0]||p.photo?.url||p.photoUrl,sourceUrl:p.photo?.source,
    category:(['attraction','restaurant','cafe','hotel','shopping','station'].includes(p.kind??'')?p.kind:undefined) as ReceiptPlace['category'],
  }))};
  return {kind:'route',title,stops:stops.map(({label,address,lat,lon,placeId,kind},i)=>({
    id:String(i),label,address,lat,lon,placeId,kind})),legs:legs.map(({from,to,coordinates,mode,label})=>({
      from:String(from),to:String(to),mode:mode==='bicycling'?'cycling':mode,label,coordinates})),sourceUrl};
}
export function mapForPlaces(card:ReceiptPlaces,region?:string):GoogleNoteRoute{
  const stops=card.places.map(p=>receiptPlacePoint(p,region));
  return {from:stops[0],stops,legs:[],mode:'walking',showSequence:true};
}
const escape=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function publicUrl(raw?:string){
  try{
    const value=new URL(raw||'');
    if(/^https?:$/.test(value.protocol)&&!value.username&&!value.password&&
      ![...value.searchParams.keys()].some(k=>/^(?:key|token|secret|password|session|signature|auth|access_token|x-amz-.*)$/i.test(k)))return value.href;
  }catch{/* Unavailable source. */}
}
export function travelCardClip(card:TravelMapCard,region?:string,snapshot?:GoogleNoteRoute){
  const map=snapshot??(card.kind==='route'?atlasNoteMap(card):mapForPlaces(card,region));
  const points=routeStops(map);
  const title=card.title||points.map(p=>p.label).join('、').slice(0,100);
  const rows=points.map((point,i)=>{
    const p=card.kind==='places'?card.places[i]:undefined;
    const leg=card.kind==='route'?card.legs.find(l=>l.from===card.stops[i]?.id):undefined;
    const stay=p?.stay;
    const info=[p?.description,point.address,stay?.room,stay?.roomBath,stay?.bath,stay?.meals,stay?.access,
      stay?.amenities?.join('、'),stay?.price,stay?.checkedAt,leg&&[leg.label||atlasModeNames[atlasDisplayMode(leg)],
        leg.minutes!=null&&leg.minutes+' 分钟',leg.distanceMeters!=null&&leg.distanceMeters+' 米',leg.detail].filter(Boolean).join(' · ')]
      .filter(Boolean).join(' · ');
    const url=providerMapUrl('google',point),source=publicUrl(p?.sourceUrl??stay?.bookingUrl);
    return {label:point.label,info,url,source};
  });
  const source=card.kind==='route'?publicUrl(card.sourceUrl):undefined;
  const body=[title,...rows.map((row,i)=>[(i+1)+'. '+row.label,row.info,row.url,row.source].filter(Boolean).join('\n')),source].filter(Boolean).join('\n\n');
  const html='<section><h3>'+escape(title)+'</h3><ol>'+rows.map(({url,label,info,source})=>
    '<li><a href="'+escape(url)+'">'+escape(label)+'</a>'+(info?'<p>'+escape(info)+'</p>':'')+
    (source?'<a href="'+escape(source)+'">来源</a>':'')+'</li>').join('')+'</ol>'+
    (source?'<a href="'+escape(source)+'">路线来源</a>':'')+'</section>';
  return {title,body,html,map,card};
}
export type TravelClip=ReturnType<typeof travelCardClip>;
export function clipId(project:string,reply:Pick<TravelReply,'id'>,clip:TravelClip){
  return 'map-'+hashText(JSON.stringify([project,reply.id,clip.card,clip.map.stops?.map(p=>p.address)]));
}
function withResolvedPlaces({map,card}:TravelClip){
  const stops=routeStops(map);
  const pin=(i:number)=>{
    const point=stops[i];
    return point?{...(point.lat!=null&&point.lon!=null&&{lat:point.lat,lon:point.lon}),
      ...(point.address&&{address:point.address}),...(point.placeId&&{placeId:point.placeId})}:{};
  };
  return card.kind==='route'?{...card,stops:card.stops.map((p,i)=>({...p,...pin(i)}))}:
    {...card,places:card.places.map((p,i)=>({...p,...pin(i)}))};
}
export function mapRecord(project:{id:string;name:string},reply:TravelReply,clip:TravelClip):NoteRecord{
  return {id:clipId(project.id,reply,clip),title:clip.title,body:clip.body,tripMap:clip.map,
    createdAt:new Date().toISOString(),project:{id:project.id,name:project.name},
    answerSnapshot:{id:reply.id,cards:[withResolvedPlaces(clip)]},
    ...(reply.projectId&&reply.taskId&&{receiptSource:{receiptId:reply.id,projectId:reply.projectId,taskId:reply.taskId,
      quote:clip.title,offset:0}})};
}
