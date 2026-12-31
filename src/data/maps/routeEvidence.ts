import type {GoogleNoteLeg,GoogleNotePoint} from '../noteMap';
import type {JourneyReply} from '../noteTimetable';
import type {LonLat} from './atlasProjection';
import {isAreaPoint} from './areaReference';
import {routeShape} from './publicTrip';

export function position(point?:GoogleNotePoint):LonLat|undefined{
  if(point&&Number.isFinite(point.lon)&&Math.abs(point.lon!)<=180&&Number.isFinite(point.lat)&&Math.abs(point.lat!)<=85.052)
    return [point.lon!,point.lat!];
}

// An itinerary can include several modes and a return on the same line.
// Routing services can respond with alternatives, a different vehicle or
// just two endpoints. Only accept a matching shape in the right direction.
export function itineraryJourney(reply:JourneyReply,leg:GoogleNoteLeg,stops:GoogleNotePoint[]):JourneyReply{
  const missing={routes:[],issue:reply.issue||'暂无对应轨迹'};
  const origin=stops[leg.from],destination=stops[leg.to];
  if(!origin||!destination||reply.roadReference||leg.crossing==='flight'||
    [reply.geocodingResults?.origin,reply.geocodingResults?.destination].some(r=>r?.partialMatch||r?.geocoderStatus?.code))return missing;
  const a=isAreaPoint(origin)?undefined:position(origin),b=isAreaPoint(destination)?undefined:position(destination);
  const ordered=[...reply.routes].sort((x,y)=>Number(!!y.routeLabels?.includes('DEFAULT_ROUTE'))-Number(!!x.routeLabels?.includes('DEFAULT_ROUTE')));
  for(const route of ordered){
    const steps=route.legs?.flatMap(l=>l.steps??[])??[];
    const vehicles=steps.flatMap(s=>s.transitDetails?.transitLine?.vehicle?.type??[]);
    if(leg.crossing==='ferry'&&(!vehicles.length||vehicles.some(v=>v!=='FERRY'))||
       leg.transitMode==='BUS'&&(!vehicles.length||vehicles.some(v=>!/BUS|COACH/.test(v)))||
       leg.transitMode==='RAIL'&&(!vehicles.length||vehicles.some(v=>!/RAIL|TRAIN|METRO|SUBWAY|TRAM|FUNICULAR/.test(v))))continue;
    if((leg.transitMode||leg.crossing)&&steps.length&&!steps.some(s=>s.travelMode==='TRANSIT'||s.transitDetails))continue;
    if(steps.length&&steps.some(s=>s.travelMode&&!({
      transit:['WALK','TRANSIT'],walking:['WALK'],driving:['DRIVE'],bicycling:['BICYCLE']
    })[leg.mode].includes(s.travelMode)))continue;
    const main=route.polyline?.geoJsonLinestring?.coordinates;
    if(routeShape(main,a,b))return {source:reply.source,routes:[route]};
    // A missing step stays a gap. Never join the end of one piece to the
    // start of another, even when the two stations have the same name.
    if(!main&&steps.length){
      const parts=steps.flatMap(s=>(s as {geometryPaths?:number[][][]}).geometryPaths??[s.polyline?.geoJsonLinestring?.coordinates]);
      if(parts.length&&parts.every((path,i)=>routeShape(path,i===0?a:undefined,i===parts.length-1?b:undefined)))return {source:reply.source,routes:[route]};
    }
  }
  return missing;
}
