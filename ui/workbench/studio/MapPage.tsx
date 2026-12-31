import {travelDropCue} from './travelDrop';
import {useSidebar} from './StudioInspector';
import {routeQuery} from '../../../desktop/app/travel-query.mjs';
import {PlaceTime} from './TimeRail';
import {useTripPlaces} from '../useTripPlaces';
import {VisitRoute} from './VisitRoute';
import {desktopHost} from '../../../src/integration/desktop';
import {mayPin,personalStops,pinMode} from '../../../src/data/maps/personalPin';
import {CheckStations,japanRail} from './CheckStations';
import {PersonalPin} from './PersonalPin';
import {useMemo,useState,useRef,useLayoutEffect,useEffect,useEffectEvent} from 'react';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {revealSurface} from '../../../src/components/ui/surfaceMotion';
import {useReducedEffects} from '../../../src/components/ui/useReducedEffects';
import {TravelDates} from './TravelDates';
import {TripMap} from '../TripMap';
import {sameMapPlace} from '../../../src/data/maps/replyMapLayers';
import {recommendedPlaces} from '../../../src/data/tripBookings';
import {mapRequest} from '../../../src/data/maps/documentMapRoutes';
import {hashText} from '../../../src/data/contentHash';
import {mappedVisits} from '../../../src/data/studioSchedule';
import {overviewDrawing,routeOptions} from '../../../src/data/maps/itineraryMap';
import {dayMapRoute,dailyJourney,pendingLocations,visitWindow,walkSteps,walkingMap,directions} from '../../../src/data/maps/studioRoute';
import {usableTripPoint,singlePinJourney,stopSequence} from '../../../src/data/maps/publicTrip';
import type {GoogleNoteRoute,GoogleNotePoint} from '../../../src/data/noteMap';
import {modeName,pointUrl,tripPhotos,placeItem,recommendationPoint,travelDay,type StudioPlace} from '../../../src/data/travelStudio';
import type {TripItem} from '../../../src/data/tripPlan';
import {Picture,PlaceCover} from './Pictures';
import {useStudio,useTripSearch,tabs,type Tab,type MapRouteTarget} from './context';
import {PlanRecheck} from './TripUpdate';
import {compactDate} from './Schedule';
import {Favorite} from './PlaceFavorite';
import {distanceKm,searchRound} from '../../../src/data/tripCatalog';
import {tripSearchArea} from '../../../src/data/tripPlaceScope';
import {unappliedOutline} from '../../../src/data/tripOutline';
import {useMapSearch} from './useMapSearch';
import {selectedPlace} from '../../../src/data/tripEdits';
import {placeIcon,symbolGroup,type PlaceSymbol} from '../../../src/data/maps/placeSymbol';
import {destinationMap,listedDestinations,pickerPlace} from '../../../src/data/maps/tripDestinations';
import {DestinationTools} from './DestinationRoute';
import {TripPlaceThumb} from './TripPlaceThumb';
import {PlaceCredits} from '../ReadingPlaceSearch';
import {catalogVisual,areaLandmark} from '../map/placeSearchPhotos';
import {isAreaPoint} from '../../../src/data/maps/areaReference';
import {useNoteDeviceLocation} from '../map/useNoteDeviceLocation';
import {mapBatch,mapShareOnly,placeClip,placePin,placeTitle} from '../../../src/data/tripPlaceCapture';
import {importedRoute,routeTitle,type SavedMapRoute} from '../../../src/data/tripMapImport';
import {MapBatchTabs,MapImportPanel,MapImportWait,MapRouteShelf} from './MapImportPanel';
import {useMapImport} from './useMapImport';
import {CreatePlaceButton,PlaceCapture,dropText} from './PlaceCapture';
import {droppedPictures} from './CapturePhotos';
import './map-query.css';

interface Option {day:number;item:TripItem}
interface Stop {hub?:string;mapIndex?:number;when?:string;point:GoogleNotePoint;day?:number;item?:TripItem;place?:StudioPlace;options?:Option[]}
type Scope='overview'|'all'|'places'|'picks'|'where'|number;
// Map labels avoid the card's measured rectangle. Keep that box and its
// focused controls still, moving just the new thumbnail and caption.
function useStopChange(scope:Scope,stop:Stop|undefined,direction=0){
  const link=useRef<HTMLButtonElement>(null);
  const reduced=useReducedEffects();
  const identity=stop&&JSON.stringify([scope,stop.item?.id,stop.place?.key??stop.point.label]);
  const previous=useRef(identity);
  useLayoutEffect(()=>{
    const from=previous.current;
    previous.current=identity;
    if(reduced||!link.current||!from||identity===from)return;
    const effects=Array.from(link.current.querySelectorAll<HTMLElement>(':scope > span'),
      child=>revealSurface(child,'step',direction));
    return ()=>effects.forEach(effect=>effect?.cancel());
  },[identity,direction,reduced]);
  return link;
}
const filters:[string,PlaceSymbol][]=[['餐饮','fork-knife'],['游玩','camera'],['住宿','bed'],['交通','train'],['购物','shopping-bag'],['地点','map-pin']];
const category=(p:StudioPlace)=>symbolGroup[placeIcon(p.point.kind||p.kind,p.name)];
function navigate(point:GoogleNotePoint){
  // A public landmark coordinate can fall inside a neighbouring building.
  // Route to the named venue; an explicit pin or a Google ID wins instead.
  const address=point.address?.trim().replace(/[·•]/g,' ');
  const venue=address?.includes(point.label)?address:[point.label,address].filter(Boolean).join(' ');
  const named=isAreaPoint(point)||point.openSource&&address&&!point.personalPin&&!point.placeId;
  const destination=!named&&point.lat!=null&&point.lon!=null?[point.lat,point.lon].join(','):venue;
  const query=new URLSearchParams({api:'1',destination});
  if(point.placeId)query.set('destination_place_id',point.placeId);
  return 'https://www.google.com/maps/dir/?'+query;
}
const mapPoint=(p:StudioPlace):GoogleNotePoint=>({...recommendationPoint(p),kind:p.point.kind||p.kind});
function ratingLine(detail?:{rating?:number;reviews?:number;priceTier?:number}){
  if(!detail)return '';
  const {rating,reviews,priceTier}=detail;
  return [rating&&'★ '+rating.toFixed(1)+(reviews?' ('+reviews.toLocaleString()+')':''),priceTier!=null&&(priceTier?'¥'.repeat(priceTier):'免费')].filter(Boolean).join(' · ');
}
export function MapPage({located,origin,single,keys,subset,routeTarget}:{routeTarget?:MapRouteTarget;located?:StudioPlace;origin:Tab;single:boolean|'overview';keys?:string[];subset?:boolean}){
  const {travelPrompt,plan,day,selectDay,places,note,go,arrange,open,studio,entries:byItem,collectText,busy,notify,capturePlace,locate,brief}=useStudio();
  const suggestions=useMemo(()=>recommendedPlaces(studio,places).all,[studio,places]);
  const side=useSidebar();
  const draft=useMemo(()=>unappliedOutline(studio,plan),[studio,plan]);
  const where=useMemo(()=>listedDestinations(studio.trip),[studio.trip]);
  const {entries:destinations,route:whereRoute}=useMemo(()=>destinationMap(where,places,plan),[where,places,plan]);
  const wherePhotos=useMemo(()=>destinations.map(row=>row.stop),[destinations]);
  const [scope,show]=useState<Scope>(()=>{
    if(plan&&single&&!located)return single==='overview'?'overview':day;
    if(!plan&&!located&&!places.length&&destinations.length)return 'where';
    if(keys&&!located)return 'places';
    if(located&&['schedule','calendar','guide','body','traffic'].includes(origin)){
      const {focusDay}=mappedVisits(plan,located.key,day);
      if(focusDay!==undefined)return focusDay;
    }
    if(located||!plan||origin==='explore'||origin==='saved')return 'places';
    return suggestions.length&&['ideas','bookings'].includes(origin)?'picks':'overview';
  });
  const [cursor,setCursor]=useState<{index:number;key?:string;direction?:number}>();
  useEffect(()=>{
    if(scope==='where'&&!destinations.length){show(plan?'all':'places');setCursor(undefined)}
  },[scope,destinations.length,plan]);
  const savedRoute=typeof routeTarget==='string'?studio.mapRoutes?.find(row=>row.version===routeTarget):undefined;
  const incoming=typeof routeTarget==='object'?routeTarget:undefined;
  const [query,type]=useState(savedRoute?.url||incoming?.batch?.join('\n')||incoming?.route.url||'');
  const [editingQuery,editQuery]=useState(false);
  const [center,near]=useState<StudioPlace>();
  const [radius,within]=useState(5);
  const [expanded,expand]=useState(!!savedRoute||!!incoming);
  const atlas=useRef<HTMLElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const creation=useRef<HTMLFormElement>(null);
  const [creating,create]=useState(false);
  const [shelf,showShelf]=useState(false);
  const [replay,openSaved]=useState<SavedMapRoute|undefined>(savedRoute);
  const [option,selectOption]=useState(savedRoute?.selected??incoming?.selected??0);
  const [part,setPart]=useState(()=>incoming?.batch?Math.max(0,incoming.batch.indexOf(incoming.route.url)):0);
  const [editingLink,editLink]=useState(false);
  const batch=useMemo(()=>mapBatch(query),[query]);
  const activeText=batch[part]||query;
  const search=!!query.trim()||!!center||shelf;
  const clip=useMemo(()=>placeClip(activeText,batch),[activeText,batch]);
  const reading=useMapImport(replay||shelf?undefined:clip.link,incoming?.route);
  const journey=replay||(reading.preview?.kind==='route'?reading.preview:undefined);
  const linkLabel=clip.link&&(batch.length>1?batch.length+' 条地图链接':journey?expanded?'':routeTitle(journey):
    reading.preview?.kind==='place'?reading.preview.fields.name:expanded&&clip.link.kind!=='place'?'':clip.fields.name||'正在识别地图链接…');
  const routePending=!journey&&(clip.link?.kind==='route'||clip.link?.kind==='short'&&!reading.preview);
  const preview=useMemo(():GoogleNoteRoute|undefined=>{
    if(journey)return importedRoute(journey,option);
    if(clip.link?.kind==='route'&&clip.link.provider==='amap'&&clip.link.mode&&clip.link.stops.every(s=>s.gcj))
      return importedRoute({...clip.link,mode:clip.link.mode,options:[]},0);
    const data=reading.preview?.kind==='place'?reading.preview.fields:undefined;
    if(!clip.link)return;
    const verified=reading.preview?.kind==='place'&&reading.preview.verifiedPoi;
    const pin=placePin(verified?data?.coordinates:clip.fields.coordinates||data?.coordinates);
    const label=verified?data?.name:clip.fields.name||data?.name;
    if(!pin||!label)return;
    const point={label,...pin,placeId:clip.fields.placeId||data?.placeId};
    return {from:point,stops:[point],mode:'walking',legs:[]};
  },[journey,option,reading.preview,clip]);
  const link=clip.fields.url;
  const block=shelf||!!link||!!clip.warning||/[\r\n]/u.test(query);
  const [composing,compose]=useState(false);
  const [filter,filterBy]=useState('');
  const [browse,browseList]=useState(false);
  const [pendingOnly,limitPending]=useState(false);
  const [nearMe,requestPosition]=useState(false);
  const {position,refresh}=useNoteDeviceLocation(note.id,true);
  useEffect(()=>{
    if(!nearMe||position.status==='idle'||position.status==='locating')return;
    requestPosition(false);
    if(position.status==='ready'){
      const point=selectedPlace({label:'我的大致位置',lat:position.lat,lon:position.lon},'',[],'direct');
      near(point);within(5);type('');focus(undefined);expand(true);
    }else notify(position.status==='denied'?'未允许定位，可以选择地图上的地点查附近。':'暂时无法定位，请选择一个地点。',true);
  },[nearMe,position]);
  const [pinHit,hit]=useState<{key:string;point:GoogleNotePoint}>();
  const area=tripSearchArea(studio);
  const {route:along,submit}=useTripSearch(center||composing||block?'':query);
  const last=studio.turns.at(-1);
  const seen=useRef(located||subset||last?.updateView!=='map'?last?.id:undefined);
  const [projected,project]=useState<string>();
  // A question sent from the conversation is also the current map layer.
  // A new prompt cannot reuse an older layer's results, and a late Agent
  // reply cannot reopen a layer that the user has already closed.
  useLayoutEffect(()=>{
    if(!last||seen.current===last.id||last.dismissed||last.stopped||last.originalId)return;
    const explicit=last.updateView==='map'&&routeQuery(last.question);
    const result=last.result??last.candidates;
    if(!explicit&&(last.updateView||!result?.catalog?.search||last.expansion))return;
    near(undefined);change(last.question);project(last.id);
  },[last]);
  const round=projected&&studio.turns.find(t=>t.id===projected&&t.question===query.trim()&&!t.stopped&&!t.dismissed)||undefined;
  const projectedSearch=!!along||!!round;
  const lookup=useTripPlaces(center||composing||block||projectedSearch?'':query,area,center?'near':'suggest',center?.point.openSource);
  const {matches:hits,loading,failed,localCount,remoteCount,details}=useMapSearch(block||projectedSearch?'':query,places,center,radius,composing||block,lookup.rows,lookup.loading);
  const matches=useMemo(()=>{
    if(!projectedSearch)return hits;
    const batch=round?.result??round?.candidates;
    return batch?searchRound(places,batch):[];
  },[projectedSearch,hits,round,places]);
  const group=useMemo(()=>{
    const base=scope==='picks'?suggestions:
      (keys?keys.flatMap(key=>places.find(p=>p.key===key)??[]):places).filter(p=>subset||origin!=='saved'||studio.favorites.includes(p.key));
    const active=scope==='places'&&located&&(places.find(p=>p.key===located.key)??located);
    return active?[active,...base.filter(p=>p.key!==active.key)]:base;
  },[scope,places,suggestions,keys,subset,origin,studio.favorites,located]);
  const groups=filters.filter(([name])=>group.some(p=>category(p)===name));
  const applied=groups.some(([name])=>name===filter)?filter:'';
  function clearProjection(){seen.current=last?.id;project(undefined)}
  function clearImport(){editLink(false);setPart(0);showShelf(false);openSaved(undefined);selectOption(0)}
  function reset(){clearImport();clearProjection();browseList(false);requestPosition(false);near(undefined);type('');focus(undefined);expand(false);create(false)}
  function change(text:string){
    clearImport();
    if(mapBatch(text).length||placeClip(text).link)near(undefined);
    clearProjection();browseList(false);requestPosition(false);type(text);focus(undefined);expand(true);toggleRaw(false);create(false);
  }
  // A route, marker or tab may still have focus after a selection. Never
  // read the system clipboard or take a paste away from another editor.
  const pasteShare=useEffectEvent((e:ClipboardEvent)=>{
    const root=atlas.current,el=e.target;
    if(!root?.offsetWidth||e.defaultPrevented||!e.clipboardData||e.clipboardData.files.length||
      !(el instanceof HTMLElement)||el.isContentEditable||document.querySelector('dialog[open]')||
      el.closest('input,textarea,select,[contenteditable],[role=textbox],form[aria-label="地点资料"]')||
      el!==document.body&&!root.contains(el)&&!el.closest('#qds-tab-map,#qds-article'))return;
    const text=e.clipboardData.getData('text/plain').trim();
    if(!mapShareOnly(text))return;
    e.preventDefault();change(text);
  });
  useEffect(()=>{
    const paste=(e:ClipboardEvent)=>pasteShare(e);
    document.addEventListener('paste',paste);
    return ()=>document.removeEventListener('paste',paste);
  },[]);
  useLayoutEffect(()=>{
    const results=atlas.current?.querySelector('.qds-map-options');
    if(results&&clip.link)results.scrollTop=0;
  },[clip.link?.url,journey?.checkedAt]);
  function saved(place:StudioPlace){
    if(batch.length>1){change(batch.filter((_,i)=>i!==part).join('\n'));return}
    reset();show('places');locate(place);
  }
  function replaceMapLink(url:string){
    if(batch.length<2){change(url);return}
    const next=batch.map((v,i)=>i===part?url:v);
    change(next.join('\n'));setPart([...new Set(next)].indexOf(url));
  }
  function lookAround(place:StudioPlace){
    clearImport();clearProjection();create(false);browseList(false);near(place);within(5);type('');focus(undefined);expand(true);requestAnimationFrame(()=>input.current?.focus());
  }
  const [picking,pick]=useState(false);
  const [pin,setPin]=useState<{point:GoogleNotePoint;day:number}>();
  const [walking,guide]=useState(false);
  const [showRaw,toggleRaw]=useState(false);
  const list=useRef<HTMLDivElement>(null);
  const {entries,route,steps,walkUrl}=useMemo(()=>{
    let walkUrl:string|undefined;
    let steps:ReturnType<typeof walkSteps>=[];
    const entries:Stop[]=[];
    let route:GoogleNoteRoute|undefined;
    const add=(point:GoogleNotePoint,item:TripItem,i:number,activities:TripItem[])=>{
      const existing=scope==='all'?entries.find(e=>sameMapPlace(e.point,point)):undefined;
      const options=(activities.length?activities:[item]).map(item=>({day:i,item}));
      if(existing){
        const group=existing.options!;
        for(const row of options)if(!group.some(o=>o.item.id===row.item.id&&o.day===i))group.push(row);
        return;
      }
      const place=places.find(p=>p.key===item.journey?.placeKey&&sameMapPlace(p.point,point))??
        places.find(p=>sameMapPlace(p.point,point));
      entries.push({day:i,point,item,place,options});
    };
    if(search&&matches.length){
      for(const place of matches){
        const {options,onlyDay}=mappedVisits(plan,place.key);
        const priceTier=details.get(place.key)?.priceTier;
        const point={...mapPoint(place),...priceTier!=null&&{priceTier},...options.length&&{planned:true as const}};
        entries.push({place,point,options,item:options[0]?.item,day:onlyDay});
      }
    }else if(scope==='where'){
      route=whereRoute;
      for(const row of destinations){
        const {options,onlyDay}=mappedVisits(plan,row.place.key);
        entries.push({...row,options,item:options[0]?.item,day:onlyDay});
      }
    }else if(scope==='places'||scope==='picks'){
      for(const place of group){
        if(applied&&category(place)!==applied)continue;
        const {options,onlyDay}=mappedVisits(plan,place.key);
        entries.push({place,point:{...mapPoint(place),...options.length&&{planned:true as const}},options,item:options[0]?.item,day:onlyDay});
      }
    }else if(scope==='overview'&&plan){
      const paths=plan.days.map(d=>dailyJourney(d.items,places));
      route=overviewDrawing(plan.days,paths,places,routeOptions(plan,studio));
      const visits=paths.flatMap(path=>path.visitIds.map((id,k)=>({id,activities:path.activities[k]})));
      for(const {day,stop,label} of route?.itinerary?.nodes??[]){
        const {id,activities}=visits[stop];
        const point=route!.stops![stop];
        add(point,plan.days[day].items.find(item=>item.id===id)!,day,activities);
        Object.assign(entries.at(-1)!,{mapIndex:stop,hub:'D'+(day+1)+' · '+label,when:[point.label,visitWindow(entries.at(-1)!.item!)].filter(Boolean).join(' · ')});
      }
    }else plan?.days.forEach((d,i)=>{
      if(scope!=='all'&&scope!==i)return;
      const path=dailyJourney(d.items,places);
      if(scope!=='all'){route=dayMapRoute(d.items,i,routeOptions(plan,studio),path);steps=walkSteps(d.items,path);walkUrl=walkingMap(d.items,path)}
      path.stops.forEach((p,k)=>{
        add(route?.stops?.[k]??p,d.items.find(item=>item.id===path.visitIds[k])!,i,path.activities[k]);
        if(scope==='all')return;
        const incoming=d.items.find(item=>item.journey&&item.journey.mode!=='visit'&&path.stopByItem.get(item.id)===k);
        const row=entries.at(-1)!;
        const activity=path.activities[k][0];
        if(activity)row.when=visitWindow(activity)+' · '+activity.title;
        else if(incoming)row.when=visitWindow(incoming)+' · '+modeName[incoming.journey!.mode];
        else if(!k&&row.item?.visitTime)row.when=row.item.visitTime.start+' 出发';
      });
    });
    // Recommendations stay independent. Only scheduled routes or an explicit road trip have legs.
    if(!route&&entries.length)route={from:entries[0].point,mode:'transit',legs:[],stops:entries.map(e=>e.point),showSequence:true};
    return {entries,route,steps,walkUrl};
  },[scope,places,plan,studio,search,matches,details,destinations,whereRoute,group,applied]);
  const selected=located&&!search?entries.findIndex(e=>e.place?.key===located.key||
    e.options?.some(o=>o.item.journey?.placeKey===located.key)):-1;
  // New pages can insert a closer place. Keep the traveller's chosen
  // pin and its actions attached to the original key, never its old row.
  function focus(i?:number,direction?:number){setCursor(i==null?undefined:{index:i,key:search?entries[i]?.place?.key:undefined,direction})}
  const picked=search&&cursor?.key?entries.findIndex(e=>e.place?.key===cursor.key):-1;
  const index=picked>=0?picked:cursor?.index;
  const current=Math.max(0,Math.min(entries.length-1,index??selected));
  const target=preview?undefined:entries[current];
  const items=!search&&typeof scope==='number'?plan?.days[scope]?.items:undefined;
  const pos=items?.findIndex(t=>t.id===target?.item?.id)??-1;
  useLayoutEffect(()=>{
    const row=list.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    if(row?.offsetWidth)row.scrollIntoView({block:'nearest'});
  },[current,scope,showRaw,walking]);
  function choose(value:Scope){reset();filterBy('');toggleRaw(false);guide(false);show(value);focus(undefined);if(typeof value==='number')selectDay(value)}
  function step(by:number){focus((current+by+entries.length)%entries.length,by)}
  const pins=route&&!route.itinerary?note.travelSnapshots?.maps?.[hashText(mapRequest(route))]?.pins:undefined;
  const pinKey=(row:Stop)=>JSON.stringify([route?.itinerary?.version,row.place?.key,row.point.label,row.point.address,row.point.placeId]);
  const resolved=target&&(pinHit?.key===pinKey(target)?pinHit.point:pins?.[target.mapIndex??current]);
  const selectedPoint=target&&{...target.point,...resolved};
  const nearby=target?.place&&selectedPoint?.lat!=null&&selectedPoint.lon!=null?{...target.place,point:selectedPoint}:undefined;
  const distance=(place:StudioPlace)=>{
    if(!center)return place.region||place.point.address||'地图地点';
    const d=distanceKm(center,place);
    return '直线 '+(d<1?Math.round(d*1000)+' 米':d.toFixed(1)+' 公里');
  };
  function pickHit(i:number){focus(i);(input.current??searchButton.current)?.focus({preventScroll:true});expand(false);browseList(false)}
  const layer=search&&matches.length>0;
  const cardVisible=!search||layer||!expanded;
  const cardLink=useStopChange(scope,cardVisible?target:undefined,cursor?.direction);
  const openResults=expanded&&(search||creating);
  const newPlace=shelf||creating||!projectedSearch&&!composing&&(!!query.trim()&&!matches.length&&!center||block);
  const panel=!creating&&!search&&browse&&entries.length>0;
  const minimized=travelPrompt&&!search&&!creating&&!editingQuery&&!panel;
  const searchButton=useRef<HTMLButtonElement>(null);
  // Keep a conversation result on the map as a collapsible list, without
  // turning the question into a second editor or starting another lookup.
  const chatLayer=travelPrompt&&!!round&&!center&&!creating;
  const heading=along?along.join(' → '):'本次推荐';
  const summary=heading+' · '+(matches.length?matches.length+' 处':busy?'正在查找…':'暂无可定位的地点');
  function collapseSearch(){
    reset();editQuery(false);
    requestAnimationFrame(()=>searchButton.current?.focus());
  }
  const meter=target?.place&&layer?ratingLine(details.get(target.place.key)):'';

  const buttons:[Scope,string][]=[];
  if(plan)buttons.push(['overview','全程路线']);
  if(located||keys||origin==='explore'||origin==='saved'||!plan)buttons.push(['places',subset?'本次推荐':origin==='saved'&&!located?'想去':'地点']);
  if(destinations.length)buttons.push(['where',where?.roadTrip?'自驾路线':'目的地']);
  if((plan||subset)&&suggestions.length)buttons.push(['picks',subset?'全部推荐':'推荐']);
  plan?.days.forEach((_,i)=>buttons.push([i,compactDate(travelDay(plan.schedule?.startDate,i),i)]));
  if(plan)buttons.push(['all','全部']);
  const from=origin==='map'||origin==='body'&&plan&&!located&&!single?'schedule':origin;
  const rail=!!studio.mapRoutes?.length||buttons.length>1||!!draft||!!plan||scope==='where';
  const back=<button className={rail?'qds-btn':'qds-icon qds-map-back'} type="button" aria-label={tabs[from]}
    title={'返回'+tabs[from]} onClick={()=>go(from)}><Icon name="chevron-left" size={rail?14:17}/>{rail&&tabs[from]}</button>;
  // The traveller picked a specific marker, even if Google omitted its ID.
  // Do not convert it into an open-data point or a user-entered coordinate.
  const selectedMarker=(row:Stop)=>(row.place?.added||row.place?.capture?.pin||row.place?.profile.mapMarker)&&row.point.lat!=null&&row.point.lon!=null;
  const unknown=entries.filter((e,i)=>!usableTripPoint(e.point)&&!e.point.placeId&&!pins?.[e.mapIndex??i]&&pinHit?.key!==pinKey(e)&&!selectedMarker(e));
  const pending=pendingLocations(unknown.map(e=>e.point));
  const unresolved=entries.flatMap((entry,i)=>unknown.includes(entry)?[i]:[]);
  const filtering=!search&&!creating&&!editingQuery&&(scope==='places'||scope==='picks');
  const pendingList=panel&&pendingOnly&&pending.length>0;
  function browsePlaces(missing:boolean){
    const open=!panel||missing!==pendingList;
    limitPending(missing);browseList(open);
    if(open)editQuery(false);
  }
  const sequence=!preview&&!layer&&route&&typeof scope==='number'&&singlePinJourney(route)?stopSequence(route):[];
  const options=target?.options||[],multiple=options.length>1;
  const date=(i:number)=>compactDate(travelDay(plan?.schedule?.startDate,i),i);
  const timing=multiple?(options[0].day===options.at(-1)?.day?date(options[0].day)+'　'+
    (options[0].item.visitTime?.start||'')+' · ':'' )+options.length+' 项安排':undefined;
  const unlocated=target&&unknown.includes(target);
  const reminder=!multiple&&options[0]?.item.travelerNote;
  const cardLabel=target&&<><strong>{target.place&&<Icon name={placeIcon(target.point.kind||target.place.kind,target.place.name)} size={16}/>}{target.hub??(target.place?placeTitle(target.place):target.point.label)}</strong><small>
    {unlocated&&target.point.kind!=='公交站区'?'坐标待核 · ':null}
    {target.point.kind==='公交站区'?'站区参考 · 上车方向和站台待核实':timing||target.when||<>{target.day!==undefined?date(target.day)+'　'+(target.item?.visitTime?.start||'')+' · ':''}
    {target.place?.pinLabel||(!target.item&&target.place?.capture?.title&&target.place.name)||target.place?.kind||target.item?.title||target.point.kind}</>}</small>
    {target.place&&!target.item&&<PlaceTime place={target.place}/>}
    {meter&&<small>{meter}{!details.get(target.place!.key)?.thumbnail&&' · Google Maps'}</small>}
    {reminder&&<small className="qds-map-note" title={reminder}>{reminder}</small>}</>;
  const guidance=steps.length?<button type="button" className="qds-walk-link" onClick={()=>guide(true)} aria-haspopup="dialog">
    看步行指引 <Icon name="chevron-right" size={13}/></button>:null;
  const allWalk=walkUrl&&<a className="qds-whole-walk" target="_blank" rel="noreferrer" href={walkUrl}>Google 地图 · 全程步行 <Icon name="external" size={13}/></a>;
  function pinButton(row:Stop,compact=false){
    if(row.day===undefined||!mayPin(row.point))return null;
    const mode=pinMode(personalStops(plan?.days[row.day]?.items||[],row.point),row.point);
    if(!mode||mode==='rail'&&(!desktopHost()?.railStationPoint||!japanRail(studio)&&!row.point.label.endsWith('駅')))return null;
    const text=mode==='rail'?'查车站':row.point.personalPin?'我的坐标':'补坐标';
    return <button type="button" className="qds-action qds-pin-add" aria-label={text+' · '+row.point.label} title={text}
      onClick={()=>setPin({point:row.point,day:row.day!})}>{!compact&&<Icon name={placeIcon(row.point.kind,row.point.label)} size={14}/>}<span>{text}</span></button>;
  }
  function edit(){
    if(!target)return;
    if(multiple)pick(true);
    else if(target.item)arrange(target.item,target.day);
    else if(target.place)arrange(placeItem(target.place),day,undefined,undefined,target.place.added?target.place:undefined);
  }
  return <section className="qds-atlas" ref={atlas} aria-label="旅行地图" data-rail={rail||undefined}
    data-pending-stops={!preview&&!showRaw&&pending.length?unresolved.map(i=>entries[i].mapIndex??i).join(','):undefined}>
    {preview?<div className="qds-map" data-import={journey||routePending?'route':'place'} data-compare={expanded||undefined}>
      <TripMap scopeRoute={preview} amapPreview={(journey?.provider||clip.link?.provider)==='amap'} items={[]} camera={{revision:option+1}} onFocus={()=>expand(false)}/>
    </div>:target&&route?<div className="qds-map"><TripMap owner={layer?undefined:note.id} scopeRoute={route} items={!layer&&typeof scope==='number'?plan?.days[scope]?.items||[]:[]}
      camera={{point:index==null&&selected<0?undefined:target.point,revision:index==null?0:index+1}}
      onFocus={(p,point)=>{const n=entries.findIndex(e=>e.point===p);if(n!==-1){if(point)hit({key:pinKey(entries[n]),point});focus(n);expand(false)}}}/></div>:
      <div className="qds-empty"><Icon name="map" size={22}/>还没有可以定位的地点
        <button className="qds-action" type="button" onClick={()=>go('explore')}>去探索</button></div>}
    {rail&&<div className="qds-map-head">
      {back}
      {buttons.length>1&&<div className="qds-map-tabs" role="group" aria-label="选择地图日期" data-segment-motion="off"><TravelDates active={scope}>{buttons.map(([key,text])=>
        <button key={key} type="button" aria-pressed={!layer&&scope===key} onClick={()=>choose(key)}>{text}</button>)}</TravelDates></div>}
      {!!studio.mapRoutes?.length&&<button type="button" className="qds-btn qds-ride-toggle" aria-expanded={shelf&&expanded}
        onClick={()=>{reset();if(!shelf||!expanded){showShelf(true);expand(true)}}}>已存路线 {studio.mapRoutes.length}</button>}
      {draft&&side&&<button type="button" className="qds-btn" onClick={()=>side.locate(draft.id)}>
        查看路线建议<Icon name="chevron-right" size={13}/></button>}
      {typeof scope==='number'&&!!plan&&plan.days[scope]?.items.length>1&&<PlanRecheck day={scope}/>}
      {scope!=='places'&&scope!=='picks'&&scope!=='where'&&<CheckStations/>}
    </div>}
    <section className="qds-map-find" data-minimized={minimized||undefined} data-expanded={openResults||panel||undefined} aria-label="地图查找" onKeyDown={e=>{
      if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.preventDefault();(input.current??searchButton.current)?.focus({preventScroll:true});if(openResults)expand(false);else collapseSearch()}
    }}>
      <form onPaste={e=>{
        if(e.target instanceof HTMLInputElement)return;
        const text=e.clipboardData.getData('text/plain');
        if(!placeClip(text).fields.url&&!mapBatch(text).length)return;
        e.preventDefault();e.stopPropagation();change(text.trim());
      }} onSubmit={e=>{
        e.preventDefault();
        if(composing||chatLayer)return;
        if(journey||shelf||routePending){expand(true);return}
        if(along&&!matches.length){expand(true);submit();return}
        if(newPlace){
          if(!openResults)expand(true);
          else if(creation.current?.querySelector('button[type=submit]:enabled'))creation.current.requestSubmit();
          else creation.current?.querySelector<HTMLInputElement>('[role=combobox]')?.focus();
        }
        else if(lookup.loading)expand(true);
        else if(matches.length)pickHit(current);
        else if(query.trim())expand(true);
      }}>
        {!rail&&back}
        {chatLayer?<button type="button" ref={searchButton} className="qds-map-disclosure" aria-label={summary} aria-expanded={openResults}
          onClick={()=>expand(!openResults)}>
          <Icon name="map" size={15}/><span role="status">{summary}</span><Icon name="chevron-down" size={14}/>
        </button>:minimized?<button type="button" ref={searchButton} className="qds-icon qds-search-trigger" aria-label="搜索地图地点" title="搜索地图地点"
          onClick={()=>{editQuery(true);requestAnimationFrame(()=>input.current?.focus())}}><Icon name="search" size={16}/><span>搜索地点</span></button>:<>
        <Icon name="search" size={16}/>
        <input ref={input} {...travelDropCue('map')} type="search" aria-label="搜索地图地点" placeholder={shelf?'已存路线':center?'筛选附近地点':journey?'粘贴新路线，或搜索地点':'搜地点，或粘贴链接、介绍'} maxLength={32768}
          value={!editingLink&&linkLabel!=null?linkLabel:query} title={journey?routeTitle(journey):clip.link?.url} onClick={()=>expand(true)} onFocus={()=>{
            expand(true);
            if(clip.link){editLink(true);requestAnimationFrame(()=>input.current?.select())}
          }} onBlur={()=>editLink(false)}
          onCompositionStart={()=>compose(true)} onCompositionEnd={()=>compose(false)}
          onChange={e=>{change(e.target.value);editLink(true)}}
          onPaste={e=>{
            const files=droppedPictures(e.clipboardData.files);
            if(files.length){e.preventDefault();e.stopPropagation();capturePlace({text:query,files,saved});return}
            const text=e.clipboardData.getData('text/plain');
            if(/[\r\n]/u.test(text)||placeClip(text).fields.url||mapBatch(text).length){
              e.preventDefault();e.stopPropagation();change(text.trim());
              if(placeClip(text).link||mapBatch(text).length)e.currentTarget.blur();
            }
          }}
          onDrop={e=>{
            if(e.dataTransfer.files.length)e.preventDefault();
            const files=droppedPictures(e.dataTransfer.files);
            if(files.length){e.stopPropagation();capturePlace({text:query,files,saved});return}
            const text=dropText(e);if(text)change(text);
          }}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing||!matches.length||!['ArrowDown','ArrowUp'].includes(e.key))return;
            e.preventDefault();expand(true);
            const by=e.key==='ArrowDown'?1:-1;
            const next=(current+by+matches.length)%matches.length;
            focus(next,by);
            requestAnimationFrame(()=>document.getElementById('qds-map-option-'+next)?.scrollIntoView({block:'nearest'}));
          }}/>
        </>}
        {journey&&expanded&&<button type="button" className="qds-text" onClick={()=>expand(false)}>收起</button>}
        {!search&&!creating&&!!entries.length&&<button type="button" className="qds-icon qds-map-list" title={'地点列表 · '+entries.length+' 处'} aria-label="地点列表" aria-expanded={panel&&!pendingList}
          onClick={()=>browsePlaces(false)}><Icon name="list-bullets" size={17}/><span>{entries.length}</span></button>}
        {search||creating?<button type="button" className="qds-icon" aria-label="清除地图搜索" onClick={()=>{if(travelPrompt)collapseSearch();else{reset();input.current?.focus()}}}><Icon name="close" size={15}/></button>:
          <CreatePlaceButton inline onClick={()=>{
            browseList(false);create(true);expand(true);
            requestAnimationFrame(()=>creation.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus());
          }}/>}
        {!travelPrompt&&<button type="button" className="qds-text" onClick={()=>collectText(query.trim())}>随手记</button>}
        {travelPrompt&&editingQuery&&!search&&!creating&&<button type="button" className="qds-icon" aria-label="收起地图搜索" onClick={collapseSearch}><Icon name="close" size={15}/></button>}
      </form>
      {filtering&&(groups.length>1||pending.length>0)&&<div className="qds-map-refine">
        {groups.length>1&&<div className="qds-map-filters" role="group" aria-label="地点分类">
          {groups.map(([name,glyph])=><button key={name} type="button" aria-pressed={name===applied} onClick={()=>{
            filterBy(applied===name?'':name);focus(undefined);toggleRaw(false);browseList(false);
          }}><Icon name={glyph} size={14}/>{name}<span>{group.filter(p=>category(p)===name).length}</span></button>)}
        </div>}
        {!showRaw&&pending.length>0&&<button type="button" className="qds-map-pending" aria-expanded={pendingList}
          title="查看待定位的地点" onClick={()=>browsePlaces(true)}>待定位 {pending.length}</button>}
      </div>}
      {!search&&!creating&&!panel&&scope==='where'&&whereRoute&&
        <DestinationTools route={whereRoute} photos={wherePhotos} edit={brief} select={pickHit}/>}
      {center&&<div className="qds-near-label"><button type="button" onClick={()=>expand(!expanded)}>{center.name}附近 · {matches.length} 处</button>
        <select aria-label="附近距离" value={radius} onChange={e=>{within(+e.target.value);focus(undefined);expand(true)}}>
        {[1,5,20,50].map(n=><option key={n} value={n}>{n} 公里</option>)}</select></div>}
      {panel&&<div className="qds-map-options qds-browse" role="group" aria-label="地图地点列表">
        <div className="qds-near-label"><span>{pendingList?'待定位 · '+unknown.length+' 处':entries.length+' 个地点'}</span><button type="button" className="qds-text" onClick={()=>browseList(false)}>收起</button></div>
        {entries.map(({place,point,when,hub},i)=>pendingList&&!unresolved.includes(i)?null:<div key={i} data-active={current===i||undefined}>
          <button className="qds-map-option" type="button" aria-pressed={current===i} onClick={()=>pickHit(i)}>
            <TripPlaceThumb place={place} point={point}/>
            <span><b>{hub??(place?placeTitle(place):point.label)}</b><small>{[when||place?.kind||point.kind,place?.region||point.address].filter(Boolean).join(' · ')}</small></span>
          </button>
          {pendingList&&place?<button type="button" className="qds-text" onClick={()=>capturePlace({place})}><Icon name="map-pin" size={14}/>补位置</button>:
            place&&<Favorite place={place}/>}
          {pendingList&&<a href={pointUrl(point)} target="_blank" rel="noreferrer" aria-label={'在地图中查找'+point.label}><Icon name="external" size={14}/></a>}
        </div>)}
      </div>}
      {openResults&&(!chatLayer||!!matches.length)&&<div className="qds-map-options" data-creating={newPlace||undefined}>
        {!chatLayer&&!journey&&!routePending&&<div className="qds-near-label"><span role="status">{shelf?'已存路线':clip.link?(clip.link.provider==='amap'?'高德地图':'Google Maps')+' · 地点':round?summary:along?heading:link?new URL(link).hostname:creating?'创建地点':composing?'正在输入…':loading?(localCount?'地点库 · '+localCount+' 处，查找更多…':'正在查找地点…'):remoteCount?'Google Maps · '+remoteCount+' 处'+(localCount?'，本地 '+localCount+' 处':''):lookup.status|| (matches.length?(lookup.rows.length?'在线地点库':'本次旅行')+' · '+matches.length+' 处':failed?'地图服务暂不可用，可先记下地点':center?'附近暂无匹配，试试扩大范围':'本次旅行 · 可先存名字')}</span>
          <button type="button" className="qds-text" onClick={()=>expand(false)}>收起</button></div>}
        <MapBatchTabs batch={batch} part={part} choose={i=>{setPart(i);selectOption(0)}}/>
        {shelf?<MapRouteShelf rows={studio.mapRoutes||[]} choose={row=>{
          change(row.url);openSaved(row);selectOption(row.selected);
        }}/>:journey?<MapImportPanel key={journey.url+journey.checkedAt} route={journey} selected={option} select={selectOption}
          replace={replaceMapLink} close={reset}/>:
          routePending&&clip.link?<MapImportWait link={clip.link} reading={reading}/>:newPlace?<PlaceCapture key={activeText} text={activeText} inline full={creating} formRef={creation} done={saved}
            mapReading={reading} batch={batch} onMapPaste={change} onMapPick={replaceMapLink}/>:matches.map((p,i)=>
          <div key={p.key} data-active={current===i||undefined} id={'qds-map-option-'+i}>
            <button className="qds-map-option" type="button" aria-pressed={current===i} onClick={()=>pickHit(i)}>
              <TripPlaceThumb place={p} point={p.point} thumbnail={details.get(p.key)?.thumbnail}/><span><b>{p.name}</b><small>{p.kind}{ratingLine(details.get(p.key))&&' · '+ratingLine(details.get(p.key))} · {distance(p)}</small></span>
            </button><Favorite place={p}/>
          </div>)}
        {along&&!matches.length&&<button className="qds-map-option" type="button" disabled={busy} onClick={submit}>
          <Icon name="search" size={15}/>沿线找地点</button>}
        {!newPlace&&<PlaceCredits compact google={matches.some(p=>details.get(p.key)?.thumbnail)} photos={matches.map(p=>{
          const item=pickerPlace(p),photo=details.get(p.key)?.thumbnail;
          return catalogVisual(item)||(photo&&{...photo,caption:p.name})||areaLandmark(item);
        })}/>}
        {!clip.link&&!projectedSearch&&query.trim()&&<div className="qds-near-label">
          <button className="qds-text" type="button" onClick={()=>collectText(query.trim())}>{link?'从整页提取多个地点':'先记下原文'}</button>
          {!newPlace&&<button className="qds-text" type="button" onClick={()=>create(true)}>新建地点</button>}
          {!block&&<button className="qds-text" type="button" disabled={busy||query.length>260} onClick={submit}>去探索更多</button>}
        </div>}
      </div>}
    </section>
    {desktopHost()?.noteDeviceLocation&&<button className="qds-position" data-qd-press="off" type="button" aria-label="定位并查附近" title="定位并查附近（约 1 公里精度）" disabled={nearMe}
      onClick={()=>{browseList(false);refresh();requestPosition(true)}}>
      <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7}><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.3" fill="currentColor"/></svg>
    </button>}
    {target&&!route?.itinerary&&entries.length===unknown.length&&!showRaw&&<div className="qds-unmapped" ref={list}>
      <div>
        <header><strong>{typeof scope==='number'?date(scope)+' · 路线顺序':scope==='overview'?'全程路线':'地点清单'}</strong>
          <button type="button" onClick={()=>toggleRaw(true)}>查看底图 <Icon name="map" size={14}/></button>
        </header>
        <p>位置待核，可按名称查找。{allWalk}{guidance}</p>
        <ol>{entries.map(({point,place,when,item,hub},i)=><li key={i} data-selected={i===current||undefined}>
          <button type="button" aria-pressed={i===current} onClick={()=>focus(i)}>
            <b>{i+1}</b>
            <span><strong>{hub??point.label}</strong><small>{when||place?.kind||item?.title||point.kind}</small></span>
          </button>
          <a href={pointUrl(point)} target="_blank" rel="noreferrer" aria-label={'在地图中查找'+point.label}>
            <Icon name="external" size={15}/></a>
        </li>)}</ol>
      </div>
    </div>}
    {showRaw&&<button type="button" className="qds-btn qds-raw-back" onClick={()=>toggleRaw(false)}>返回清单</button>}
    {sequence.length>0?<details className="qds-unknown qds-single-pin" key={scope} open>
      <summary>当天路线 · {pending.length} 处坐标待核</summary>
      {allWalk}{guidance}
      <div>{sequence.map(({label,via,index:i})=>{
        const missing=unknown.includes(entries[i]);
        return <div key={i}>
          <button type="button" onClick={()=>focus(i)} aria-pressed={i===current}>
            <b>{i+1}</b><span><strong>{label}</strong><small>{[via,missing?'坐标待核':'已定位'].filter(Boolean).join(' · ')}</small></span>
          </button>
          {missing&&pinButton(entries[i],true)}
          {missing&&<a href={pointUrl(entries[i].point)} target="_blank" title="在地图中查找" aria-label={'在地图中查找'+label} rel="noreferrer">↗</a>}
        </div>;
      })}</div>
    </details>:!preview&&!filtering&&!showRaw&&!creating&&pending.length>0&&<details className="qds-unknown" key={scope}>
      <summary>{pending.length} 处坐标待核{unknown.length>pending.length?' · '+unknown.length+' 次停靠':''}</summary>
      <div>{unknown.map(e=>{
        const i=entries.indexOf(e);
        return <div className="qds-unknown-choice" key={i}>
          <button type="button" aria-pressed={current===i} onClick={()=>focus(i)}>{i+1}　{e.point.label}</button>
          {pinButton(e,true)}
          {e.place&&<button type="button" className="qds-text" onClick={()=>capturePlace({place:e.place})}>补资料</button>}
          <a href={pointUrl(e.point)} target="_blank" rel="noreferrer" aria-label={'在地图中查找'+e.point.label}>↗</a>
        </div>
      })}</div>
    </details>}
    {!showRaw&&(guidance||walkUrl)&&!sequence.length&&entries.length!==unknown.length&&<div className="qds-walk-shortcut">{allWalk}{guidance}</div>}
    {target&&cardVisible&&<div className="qds-map-card" aria-live="polite" onKeyDown={e=>{
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1)}
    }}>
      <button className="qds-card-link" ref={cardLink} data-qd-press="off" type="button" onClick={()=>target.place?open(target.place):edit()}>
        {target.place?<PlaceCover key={target.place.key} place={target.place} preview={details.get(target.place.key)?.thumbnail} compact placeArt>{cardLabel}</PlaceCover>:
          <><TripPlaceThumb point={target.point}/><span>{cardLabel}</span></>}
      </button>
      <div className="qds-map-step">
        {entries.length>1&&<div className="qds-pager">
          <button type="button" className="qds-icon" aria-label="上一站" onClick={()=>step(-1)}><Icon name="chevron-left" size={15}/></button>
          <span>{current+1}/{entries.length}</span>
          <button type="button" className="qds-icon" aria-label="下一站" onClick={()=>step(1)}><Icon name="chevron-right" size={15}/></button>
        </div>}
        {target.place&&<Favorite place={target.place}/>}
      </div>
      <div className="qds-map-actions">
        {target.hub&&target.day!=null&&<button className="qds-text" type="button" onClick={()=>choose(target.day!)}>当天路线</button>}
        {items&&pos>0&&<VisitRoute compact before={items[pos-1]} item={items[pos]}/>}
        {target.place&&<button type="button" className="qds-text" title="编辑地点卡片" aria-label="补资料" onClick={()=>capturePlace({place:target.place})}>
          <Icon name="pencil" size={14}/><span>{target.place.capture?'编辑':'补资料'}</span></button>}
        {nearby&&<button type="button" className="qds-text" title="查附近" aria-label="查附近" onClick={()=>lookAround(nearby)}>
          <Icon name="search" size={14}/><span>查附近</span></button>}
        {selectedPoint&&<a className="qds-text qds-open-map" aria-label={'用 Google 地图导航到'+target.point.label} title="在 Google 地图中导航" target="_blank" rel="noreferrer" href={navigate(selectedPoint)}>
          <Icon name="external" size={14}/><span>导航</span></a>}
        {pinButton(target)}
        <button type="button" className="qr-primary-action" aria-label={multiple?'选择要调整的安排':target.item?'调整当天安排':'安排到日程'} onClick={edit} aria-haspopup={multiple?'dialog':undefined}><Icon name="calendar" size={14}/><span>{target.item?'改排':'安排'}</span></button>
      </div>
    </div>}
    {pin&&<PersonalPin point={pin.point} day={pin.day} close={()=>setPin(undefined)}/>}
    {walking&&typeof scope==='number'&&steps.length>0&&<ModalDialog className="qds-modal qds-walk-sheet" aria-label="步行指引" onDismiss={()=>guide(false)} dismissOnBackdrop>
      <header><strong>{date(scope)} · 步行指引</strong><DialogCloseButton label="返回地图" onClick={()=>guide(false)}/></header>
      <div className="qds-dialog-scroll">
        <p>部分地点还没有准确坐标。按当天安排和沿途标志辨认，遇到封路请折返。</p>{allWalk}
        <ol>{steps.map(({item,from,to,stop})=>{
          const place=entries[stop]?.place,photo=tripPhotos(place,item)[0];
          const href=from&&directions(item);
          const info=place?.profile,source=place?.sources.find(s=>/^https:\/\/[^\s/]+\//.test(s[2]));
          const details=[item.travelerNote,byItem.get(item)?.body??item.body,!from&&info?.tips].filter((v,i,a)=>v&&a.indexOf(v)===i);
          return <li key={item.id}>
            <small>{visitWindow(item)}</small>
            <button type="button" onClick={()=>{focus(stop);guide(false)}}>
              {photo&&from&&<span className="qds-visual"><Picture photos={[photo]} alt={photo.caption||to.label}/></span>}
              <strong>{from?from.label+' → '+to.label:item.title}</strong><Icon name={placeIcon(to.kind,to.label)} size={15}/>
            </button>
            {details.map((v,i)=><p key={i}>{v}</p>)}
            {href&&<a className="qds-leg-walk" target="_blank" rel="noreferrer" href={href}>查这段步行路线 ↗</a>}
            {source&&<a target="_blank" rel="noreferrer" href={source[2]}>{source[1]||'查看当地导览'} ↗</a>}
          </li>
        })}</ol>
      </div>
    </ModalDialog>}
    {picking&&target&&multiple&&<ModalDialog className="qds-modal qds-stop-editor" aria-label="选择要调整的安排" onDismiss={()=>pick(false)} dismissOnBackdrop>
      <header><strong>{target.place?.name||target.point.label}</strong><DialogCloseButton label="返回地图" onClick={()=>pick(false)}/></header>
      <div className="qds-dialog-scroll">
        <p>选择要调整的安排</p>
        {options.map(({day:i,item},n)=><button type="button" key={i+':'+item.id} onClick={()=>{pick(false);arrange(item,i)}}>
          <span>{!n||i!==options[n-1].day?date(i):<span className="qd-sr-only">{date(i)}</span>}</span>
          <span><small>{visitWindow(item)}</small><strong>{item.title}</strong>{item.travelerNote&&<small>{item.travelerNote}</small>}</span>
          <Icon name="chevron-right" size={15}/>
        </button>)}
      </div>
    </ModalDialog>}
  </section>;
}
