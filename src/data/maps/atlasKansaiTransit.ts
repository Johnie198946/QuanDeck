import raw from './illustratedRoutes/kansai-transit.json';
import type { AtlasService } from './confirmedRoute';
import type { LonLat } from './atlasProjection';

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
