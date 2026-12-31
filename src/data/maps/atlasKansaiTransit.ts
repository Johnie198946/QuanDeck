import raw from './illustratedRoutes/kansai-transit.json';
import type { AtlasService } from './confirmedRoute';
import type { LonLat } from './atlasProjection';
import type {GoogleNoteLeg,GoogleNotePoint} from '../noteMap';

interface PublicRun {
  relation:number;
  version:number;
  mode:'rail'|'bus';
  service:string;
  boarding:string;
  alighting:string;
  board:LonLat;
  alight:LonLat;
  points:LonLat[];
}

// © OpenStreetMap contributors, ODbL. Public route relation versions are stored with
// the geometry. Each shape follows ordered member ways joined by identical OSM node
// IDs, clipped at the platforms and simplified to 8 m for rail and 2 m for bus.
const runs=raw as PublicRun[];
const placeKey:Record<string,string>={'関西空港':'kansai-airport','京都':'kyoto-station','京都駅前':'kyoto-station','祇園':'gion'};
const normalized=(value:string)=>value.normalize('NFKC').toUpperCase();
function serviceMatches(service:string,run:PublicRun) {
  return run.mode==='rail' ? /HARUKA|はるか|関空特急はるか|遥号|遙號/.test(normalized(service))
    : /(?:^|[^A-Z0-9])EX\s*100(?:$|[^A-Z0-9])/.test(normalized(service));
}
function nearPlace(point:LonLat,platform:LonLat){
  return Math.hypot((point[0]-platform[0])*91000,(point[1]-platform[1])*111220)<480;
}

/** A locally checked service identity selects independent public geometry and platforms.
 * No Google geometry, coordinates or stop names are sent to an independent provider. */
export function kansaiTransitReference(from:LonLat|undefined,to:LonLat|undefined,service:AtlasService,fromKey?:string,toKey?:string) {
  if(!from||!to||!service.google||!['verified','summary'].includes(service.google.status))return;
  const rides=service.google.steps.filter(step=>step.service && step.mode!=='walking');
  if(!rides.length)return;
  return runs.find(run=>service.mode===run.mode && fromKey===placeKey[run.boarding] && toKey===placeKey[run.alighting]
    && nearPlace(from,run.board) && nearPlace(to,run.alight)
    && rides.every(ride=>(!ride.mode||ride.mode===run.mode||ride.mode==='transit')&&serviceMatches(ride.service!,run)));
}

// A scheduled service can also identify these directed OSM relations without
// a map provider. Do not infer a train from the cities or a bus from a district.
const platforms:Record<string,RegExp>={
  関西空港:/^(?:JR)?(?:関西空港駅|关西机场站|關西機場站)$/u,
  京都:/^(?:JR)?(?:京都駅|京都站|京都车站|京都車站|KYOTO STATION)$/u,
  京都駅前:/^(?:京都駅前|京都站前)(?:バス停|巴士站|公交站)?$/u,
  祇園:/^(?:祇園|祇园)(?:バス停|巴士站|公交站)$/u,
};
function platform(point:GoogleNotePoint,label:string,anchor:LonLat){
  if(!point||point.personalPin||point.placeId||!platforms[label].test(normalized(point.label.trim())))return false;
  if(point.locality&&!(label==='関西空港'?/^(?:大阪|田尻町|泉佐野|关西|関西)$/:/^京都市?$/).test(point.locality))return false;
  if(point.lat==null&&point.lon==null)return !point.address&&!point.openSource;
  return !!point.openSource&&point.lat!=null&&point.lon!=null&&nearPlace([point.lon,point.lat],anchor);
}
export function scheduledTransit(leg:GoogleNoteLeg,from:GoogleNotePoint,to:GoogleNotePoint){
  if(!leg.label||leg.mode!=='transit'||leg.suggested||leg.crossing||leg.googleOnly||leg.railway)return;
  const title=normalized(leg.label).replace(/\s+/gu,'');
  const mode=leg.transitMode==='RAIL'&&/^(?:搭乘|乘坐?|搭)?(?:JR)?(?:関空特急|关空特急|特急)?(?:HARUKA|はるか|遥号|遙號)(?:\d+[号號]?)?$/u.test(title)?'rail':
    leg.transitMode==='BUS'&&/^(?:京都市バス|京都市巴士|市バス|巴士|公交)?EX100(?:号线|路|系統)?$/u.test(title)?'bus':undefined;
  if(!mode)return;
  const matches=runs.filter(run=>run.mode===mode&&serviceMatches(title,run)&&
    platform(from,run.boarding,run.board)&&platform(to,run.alighting,run.alight));
  return matches.length===1?matches[0]:undefined;
}
