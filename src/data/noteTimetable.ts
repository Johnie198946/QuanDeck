import type { GoogleNoteMode, GoogleNotePoint } from '../integration/desktop';
import type { PublishedRide } from './travelRoute';

export type JourneyQuery = {from:GoogleNotePoint; to:GoogleNotePoint; mode:GoogleNoteMode; departure?:string; googleOnly?:boolean; transitMode?:'RAIL'|'BUS'};
type LocalTime = {time?:{text?:string};timeZone?:string};
type TransitStep = {
  stopDetails?:{departureStop?:{name?:string};arrivalStop?:{name?:string};departureTime?:string;arrivalTime?:string};
  localizedValues?:{departureTime?:LocalTime;arrivalTime?:LocalTime};
  transitLine?:{vehicle?:{type?:string};name?:string;nameShort?:string;color?:string;agencies?:{name?:string;uri?:string}[]};
};
type RoutePolyline = {geoJsonLinestring?:{coordinates?:number[][]}};
type RouteOption = {polyline?:RoutePolyline;duration?:string;distanceMeters?:number;routeLabels?:string[];
  localizedValues?:{transitFare?:{text?:string}};
  legs?:{steps?:{polyline?:RoutePolyline;navigationInstruction?:{instructions?:string};travelMode?:string;transitDetails?:TransitStep;staticDuration?:string}[]}[]};
type GeocodedEndpoint = {placeId?:string;partialMatch?:boolean;geocoderStatus?:{code?:number}};
export type JourneyReply = {roadReference?:boolean;geocodingResults?:{origin?:GeocodedEndpoint;destination?:GeocodedEndpoint};routes:RouteOption[];source?:string;issue?:string;referenceId?:string};
export type TimedStop = {clock:string;date:string;zone?:string;timestamp?:number};
export type Ride = {line:string;vehicle?:string;board?:string;alight?:string;start?:TimedStop;end?:TimedStop;color?:string;source?:string;agencyUrl?:string};
export type JourneyPlan = {rides:Ride[];duration?:number;distance?:number;fare?:string;walking?:number; walkAfter?:number};

function routeTime(stamp?:string, local?:LocalTime):TimedStop|undefined {
  if (!stamp || !Number.isFinite(Date.parse(stamp))) return;
  const date=new Date(stamp);
  const zone=local?.timeZone || 'UTC';
  try {
    return {timestamp:date.valueOf(),date:date.toLocaleDateString('sv-SE',{timeZone:zone}),clock:local?.time?.text ||
      date.toLocaleTimeString('zh-CN',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),zone};
  } catch { return {timestamp:date.valueOf(),date:date.toISOString().slice(0,10),clock:date.toISOString().slice(11,16),zone:'UTC'}; }
}
function minutes(seconds:string|undefined) {
  if (!seconds || !/^\d+(\.\d+)?s$/.test(seconds)) return;
  return Math.round(parseFloat(seconds)/60);
}
export function readJourneyPlans(reply:JourneyReply):JourneyPlan[] {
  if(reply.roadReference)return [];
  const routes=[...reply.routes].sort((a,b)=>Number(!!b.routeLabels?.includes('DEFAULT_ROUTE'))-Number(!!a.routeLabels?.includes('DEFAULT_ROUTE')));
  return routes.map(route=>{
    const steps=route.legs?.flatMap(leg=>leg.steps ?? []) ?? [];
    const rides=steps.flatMap(step=>{
      const t=step.transitDetails;
      if (!t) return [];
      return [{line:t.transitLine?.nameShort || t.transitLine?.name || '公共交通',
        board:t.stopDetails?.departureStop?.name,alight:t.stopDetails?.arrivalStop?.name,
        start:routeTime(t.stopDetails?.departureTime,t.localizedValues?.departureTime),
        end:routeTime(t.stopDetails?.arrivalTime,t.localizedValues?.arrivalTime),
        ...(t.transitLine?.vehicle?.type ? {vehicle:t.transitLine.vehicle.type} : {}),
        agencyUrl:t.transitLine?.agencies?.find(agency=>agency.uri?.startsWith('https://'))?.uri,
        color:t.transitLine?.color && /^#[0-9a-f]{6}$/i.test(t.transitLine.color)?t.transitLine.color:undefined}];
    });
    const finalTransit=steps.reduce((last,step,index)=>step.transitDetails ? index : last,-1);
    const walkAfter=finalTransit>=0 ? steps.slice(finalTransit+1).reduce((sum,step)=>sum+(step.travelMode==='WALK' ? minutes(step.staticDuration)??0 : 0),0) : undefined;
    return {rides,walkAfter,duration:minutes(route.duration),distance:route.distanceMeters,fare:route.localizedValues?.transitFare?.text,
      walking:steps.filter(step=>step.travelMode==='WALK').reduce((sum,step)=>sum+(minutes(step.staticDuration)??0),0)};
  });
}
export function readPublishedPlan(rows:PublishedRide[]):JourneyPlan {
  const local=(stamp:string)=>({timestamp:Date.parse(stamp),clock:stamp.slice(11,16),date:stamp.slice(0,10),zone:stamp.endsWith('Z')?'UTC':stamp.slice(-6)});
  return {rides:rows.map(row=>({line:row.line,board:row.board,alight:row.alight,
    start:local(row.departure),end:local(row.arrival),source:row.source}))};
}
