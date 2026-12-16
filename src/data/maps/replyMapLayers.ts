import {mapCoordinateQuery} from './readingPlace';
import {routeStops, routeLegs} from '../noteMap';
import type {GoogleNoteLeg,GoogleNotePoint,GoogleNoteRoute} from '../noteMap';
import {mapRequest,type DocumentMapRoute} from './documentMapRoutes';

const normalize=(value:string)=>value.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();

export function sameMapPlace(a:GoogleNotePoint,b:GoogleNotePoint) {
  if(a.placeId && b.placeId)return a.placeId===b.placeId;
  // A coordinate-only link is an alias for a named stop at that exact position.
  // Distinct named venues may legitimately share a building or station.
  const aQuery=mapCoordinateQuery(a.label),bQuery=mapCoordinateQuery(b.label);
  if(aQuery || bQuery) {
    const left=a.lat!==undefined && a.lon!==undefined ? a : aQuery;
    const right=b.lat!==undefined && b.lon!==undefined ? b : bQuery;
    if(left && right && left.lat===right.lat && left.lon===right.lon)return true;
  }
  if(normalize(a.label)!==normalize(b.label))return false;
  if(a.lat!==undefined && b.lat!==undefined && (a.lat!==b.lat || a.lon!==b.lon))return false;
  return !a.address || !b.address || normalize(a.address)===normalize(b.address);
}

// Standalone attractions share the canvas with journeys. Only a route can contribute a leg.
export function combinedMap(base:GoogleNoteRoute|undefined,places:readonly GoogleNotePoint[],routes:readonly GoogleNoteRoute[]) {
  const stops:GoogleNotePoint[]=[];
  const legs:GoogleNoteLeg[]=[];
  const seen=new Set<string>();
  function addStop(point:GoogleNotePoint) {
    const index=stops.findIndex(stop=>sameMapPlace(stop,point));
    if(index<0){stops.push({...point});return stops.length-1;}
    const known=stops[index];
    const receiptPhotos=[...new Set([...(known.receiptPhotos ?? []),...(point.receiptPhotos ?? [])])];
    stops[index]={...point,...known,label:mapCoordinateQuery(known.label) ? point.label : known.label,
      address:known.address || point.address,placeId:known.placeId || point.placeId,
      lat:known.lat ?? point.lat,lon:known.lon ?? point.lon,photo:known.photo ?? point.photo,
      ...(receiptPhotos.length && {receiptPhotos})};
    return index;
  }
  function addRoute(route:GoogleNoteRoute) {
    const indices=routeStops(route).map(addStop);
    const segments=routeLegs(route);
    for(const segment of segments) {
      const from=indices[segment.from],to=indices[segment.to];
      if(from===undefined || to===undefined || from===to)continue;
      const key=JSON.stringify([from,to,segment.mode,segment.departure ?? '']);
      if(seen.has(key))continue;
      seen.add(key);
      legs.push({...segment,from,to});
    }
  }
  // Selecting a comment can supply the same route again as focus. It must
  // not reorder an existing set of pins or invalidate its saved drawing.
  const baseKey=base && mapRequest(base);
  const distinct=base && !routes.some(route=>mapRequest(route)===baseKey) ? base : undefined;
  if(distinct)addRoute(distinct);
  for(const place of places)addStop(place);
  for(const route of routes)addRoute(route);
  return stops.length ? {from:stops[0],mode:distinct?.mode ?? routes[0]?.mode ?? 'walking',stops,legs} : undefined;
}

type MapOption=DocumentMapRoute & {key:string;originalKey:string};
const modeNames={driving:'驾车',walking:'步行',transit:'公共交通',bicycling:'骑行'};

export function documentMapOptions(rows:DocumentMapRoute[],focus:GoogleNoteRoute|undefined,places:readonly GoogleNotePoint[],routes:readonly GoogleNoteRoute[]) {
  const options:MapOption[]=[];
  const hasReplies=!!(places.length || routes.length);
  function add(row?:DocumentMapRoute) {
    const route=hasReplies && !row?.route.showSequence ? combinedMap(row?.route,places,routes) : row?.route;
    if(!route)return;
    const key=mapRequest(route);
    if(options.some(option=>option.key===key))return;
    options.push({title:row?.title ?? '任务回复',...row,route,key,originalKey:row ? mapRequest(row.route) : key});
  }
  for(const row of rows) {
    if(hasReplies && row.variants?.length) {
      for(const variant of row.variants) {
        const stops=variant.stops.map(label=>({label}));
        add({title:row.title+(row.variants.length>1?' · '+modeNames[variant.mode]:''),route:{from:stops[0],to:stops.at(-1),stops,mode:variant.mode}});
      }
    } else add(row);
  }
  // Separate reply itineraries keep their own selected frame, even when
  // this note also contains saved hotels or another day's route.
  for(const route of routes){
    if(!route.showSequence)continue;
    const key=mapRequest(route);
    if(!options.some(option=>option.key===key)){
      const stops=routeStops(route);
      options.push({key,originalKey:key,route,title:stops[0].label+' → '+stops.at(-1)!.label});
    }
  }
  if(hasReplies && (!rows.length || rows.every(row=>row.route.showSequence)) && (places.length || routes.length!==1))add();
  if(!options.length && hasReplies)add();
  if(focus) {
    const key=mapRequest(focus);
    if(!options.some(option=>option.key===key || option.originalKey===key))add({title:focus.from.label,route:focus});
  }
  return options;
}
