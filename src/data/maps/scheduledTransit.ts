import kansai from './illustratedRoutes/kansai-transit.json';
import central from './illustratedRoutes/central-japan-transit.json';
import {meters} from './networkGeometry';
import type {LonLat} from './atlasProjection';
import type {GoogleNoteLeg,GoogleNotePoint} from '../noteMap';

type Run={
  relation:number;version:number;mode:'rail'|'bus';service:string;
  boarding:string;alighting:string;board:LonLat;alight:LonLat;points:LonLat[];
};
type Stop={name:string;board:LonLat;cut:LonLat;at:number};
const runs=[...kansai,...central.runs] as Run[];
const intermediate=new Map(Object.entries(central.intermediate).map(([id,stops])=>[Number(id),stops as (Stop&{node:number})[]]));
const normalize=(s:string)=>s.normalize('NFKC').trim().toUpperCase();
const kyoto=/^京都市?$/u,osaka=/^大阪市?$/u;
const stations:Record<string,[RegExp,RegExp]>={
  関西空港:[/^(?:JR)?(?:関西空港駅|关西机场站|關西機場站)$/u,/^(?:大阪|田尻町|泉佐野|关西|関西)$/u],
  京都:[/^(?:JR)?(?:京都駅|京都站|京都车站|京都車站|KYOTO STATION)$/u,kyoto],
  天王寺:[/^(?:JR)?天王寺[駅站]$/u,osaka],
  大阪:[/^(?:JR)?大阪[駅站]$/u,osaka],
  新大阪:[/^(?:JR)?新大阪[駅站]$/u,osaka],
  敦賀:[/^(?:JR)?敦[賀贺][駅站]$/u,/^敦[賀贺]市?$/u],
  京都駅前:[/^(?:京都駅前|京都站前)(?:バス停|巴士站|公交站)?$/u,kyoto],
  祇園:[/^(?:祇園|祇园)(?:バス停|巴士站|公交站)$/u,kyoto],
  高山濃飛バスセンター:[/^(?:高山濃飛バス(?:センター|ターミナル)|高山(?:浓飞|濃飛)巴士(?:中心|总站|總站))$/u,/^(?:高山市?|飞驒高山|飛騨高山)$/u],
  白川郷バスターミナル:[/^(?:白川郷バスターミナル|白川乡巴士总站|白川鄉巴士總站)$/u,/^(?:白川[郷乡鄉村]|荻町)$/u],
};

function platform(point:GoogleNotePoint,stop:Stop,radius:number){
  const match=stations[stop.name];
  if(!match||!point||point.personalPin||point.placeId||point.venueRecord||!match[0].test(normalize(point.label)))return false;
  if(point.locality&&!match[1].test(normalize(point.locality)))return false;
  if(point.lat==null&&point.lon==null)return !point.address&&!point.openSource;
  return !!point.openSource&&point.lat!=null&&point.lon!=null&&meters([point.lon,point.lat],stop.board)<radius;
}

// A bus between the two named terminals has the same mapped road sequence
// across all 16 through and terminating runs checked in the OSM snapshot.
// An unrelated service, a village name or a railway station is insufficient.
function serviceName(leg:GoogleNoteLeg){
  const title=normalize(leg.label||'').replace(/\s+/gu,'').replace(/^(?:搭乘|乘坐?|搭)/u,'');
  if(leg.transitMode==='RAIL'){
    if(/^(?:JR)?(?:関空特急|关空特急|特急)?(?:HARUKA|はるか|遥号|遙號)(?:\d+[号號]?)?$/u.test(title))return 'Haruka';
    if(/^(?:JR)?(?:特急)?(?:THUNDERBIRD|サンダーバード|雷鸟号?|雷鳥號?)(?:\d+[号號]?)?$/u.test(title))return 'Thunderbird';
  }
  if(leg.transitMode==='BUS'){
    if(/^(?:京都市バス|京都市巴士|市バス|巴士|公交)?EX100(?:号线|路|系統)?$/u.test(title))return 'EX100';
    if(/^(?:(?:濃飛バス|浓飞巴士|濃飛巴士|NOU?HIBUS)(?:高速巴士|高速バス)?|高山[・·]白川[郷乡鄉][線线]|高速バス|高速巴士|巴士|去程|回程)?$/u.test(title))return '高山・白川郷線';
  }
}

// Stations on a directed OSM relation are ordered by member position. A
// fractional index cuts an existing segment at a surveyed platform's
// projection. Never draw from a platform to a track, or reverse one service
// to create a return journey.
function section(run:Run,from:GoogleNotePoint,to:GoogleNotePoint){
  const {points}=run;
  const stops:Stop[]=[
    {name:run.boarding,board:run.board,at:0,cut:points[0]},
    ...(intermediate.get(run.relation)??[]),
    {name:run.alighting,board:run.alight,at:points.length-1,cut:points.at(-1)!},
  ];
  const radius=run.mode==='rail'?480:100;
  const start=stops.find(stop=>platform(from,stop,radius));
  const end=stops.find(stop=>platform(to,stop,radius));
  if(!start||!end||start.at>=end.at)return;
  if(!start.at&&end.at===points.length-1)return run;
  return {...run,boarding:start.name,alighting:end.name,board:start.board,alight:end.board,
    points:[start.cut,...points.slice(Math.floor(start.at)+1,Math.ceil(end.at)),end.cut]};
}

export function scheduledTransit(leg:GoogleNoteLeg,from:GoogleNotePoint,to:GoogleNotePoint){
  if(leg.mode!=='transit'||leg.suggested||leg.crossing||leg.googleOnly||leg.railway)return;
  const service=serviceName(leg);
  if(!service)return;
  const matches=runs.filter(run=>run.service===service).map(run=>section(run,from,to)).filter(Boolean);
  return matches.length===1?matches[0]:undefined;
}
