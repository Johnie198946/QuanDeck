import {atlasFileIds} from '../../src/data/maps/routeAtlasTypes';
import {readKnowledge,mutateKnowledge} from '../../src/data/knowledgeStore';
import {analysisNoteId} from '../../src/data/projectAnalysisIdentity';
import {projectTripNote} from '../../src/data/projections/projectSpaceCollection';
import {resolveGoogleAtlasRoute} from '../../src/data/maps/googleAtlasRoute';
import {ensureRouteAtlas} from '../../src/data/maps/routeAtlasArtwork';
import {scheduledDayRoute,reconcileDayRoutes,type DayRouteCard} from '../../src/data/maps/dayRoute';
import {inferAtlasRoute} from '../../src/data/maps/confirmedRoute';
import {tripItemMap} from '../../src/data/maps/tripMapData';
import type {TripDay,TripItem} from '../../src/data/tripPlan';

const running=new Map<string,Promise<void>>();
const lanes=[Promise.resolve(),Promise.resolve()];
let nextLane=0;
function schedule(run:()=>Promise<void>) {
  const index=nextLane++ % lanes.length;
  const work=lanes[index].then(run);
  lanes[index]=work.catch(()=>{});
  return work;
}
async function currentDaySignature(project:string,id:string) {
  return projectTripNote(await readKnowledge(),project)?.projectTripPlan?.days.find(day=>day.id===id)?.routeCard?.signature;
}

async function generate(project:string,dayId:string,card:DayRouteCard,force:boolean) {
  if(await currentDaySignature(project,dayId)!==card.signature)return;
  let result:DayRouteCard;
  try {
    const route=await resolveGoogleAtlasRoute(card.route,{force});
    if(await currentDaySignature(project,dayId)!==card.signature)return;
    const artwork=await ensureRouteAtlas(analysisNoteId(project),route,card.artwork);
    result={signature:card.signature,route,artwork,status:'ready'};
  } catch(error) {
    result={...card,status:'error',issue:error instanceof Error?error.message:'路线生成失败'};
  }
  await mutateKnowledge(library=>{
    const day=projectTripNote(library,project)?.projectTripPlan?.days.find(day=>day.id===dayId);
    // A slower response for yesterday’s arrangement must never replace the new one.
    if(day?.routeCard?.signature===card.signature && (force || day.routeCard.status==='pending')){
      day.routeCard=result;
    } else if(result.artwork){
      const retained=day?.routeCard?.artwork ? atlasFileIds(day.routeCard.artwork) : [];
      library.orphanedNoteFiles=[...new Set([...(library.orphanedNoteFiles??[]),...atlasFileIds(result.artwork).filter(id=>!retained.includes(id))])];
    }
  });
}

const upgrading=new Map<string,Promise<void>>();
// If a provider or image service is temporarily offline, retain the previous artwork during this session.
const deferred=new Set<string>();
const visitSource=(item:TripItem)=>JSON.stringify([item.id,item.title,item.body,item.map,item.place]);

async function upgradeVisits(project:string,days:TripDay[]) {
  for(const item of days.flatMap(day=>day.items)){
    if(item.routeAtlas?.route.legs.every(leg=>leg.google?.checkedAt))continue;
    const requested=item.routeAtlas?.route ?? inferAtlasRoute(item.title,item.body,tripItemMap(item));
    if(!requested)continue;
    const source=visitSource(item),key=JSON.stringify([project,source]);
    if(deferred.has(key))continue;
    let job=upgrading.get(key);
    if(!job){
      job=(async()=>{
        const route=await resolveGoogleAtlasRoute(requested);
        const artwork=await ensureRouteAtlas(analysisNoteId(project),route,item.routeAtlas?.artwork);
        await mutateKnowledge(library=>{
          const plan=projectTripNote(library,project)?.projectTripPlan;
          const current=plan?.days.flatMap(day=>day.items).find(row=>row.id===item.id);
          if(current && visitSource(current)===source && !current.routeAtlas?.route.legs.every(l=>l.google?.checkedAt)){
            current.routeAtlas={route,artwork};
          }else{
            const retained=current?.routeAtlas?.artwork ? atlasFileIds(current.routeAtlas.artwork) : [];
            library.orphanedNoteFiles=[...new Set([...(library.orphanedNoteFiles??[]),...atlasFileIds(artwork).filter(id=>!retained.includes(id))])];
          }
        });
      })().catch(error=>{deferred.add(key);console.error('旧路线卡升级暂缓',error);}).finally(()=>upgrading.delete(key));
      upgrading.set(key,job);
    }
    await job;
  }
}

// Older saved plans acquire the derived card on first read, including after an interrupted generation.
export async function hydrateDayRoutes(project:string,days:TripDay[]) {
  const upgrade=upgradeVisits(project,days);
  if(!days.some(day=>scheduledDayRoute(day)?.signature!==day.routeCard?.signature)){
    await Promise.all([upgrade,resumeDayRoutes(project,days)]);
    return;
  }
  const library=await mutateKnowledge(library=>{
    const plan=projectTripNote(library,project)?.projectTripPlan;
    if(plan)plan.days=reconcileDayRoutes(plan.days,plan.days);
  });
  await Promise.all([upgrade,resumeDayRoutes(project,projectTripNote(library,project)?.projectTripPlan?.days ?? [])]);
}

export function resumeDayRoutes(project:string,days:TripDay[],retryId?:string):Promise<void> {
  const jobs:Promise<void>[]=[];
  for(const day of days) {
    const card=day.routeCard,force=day.id===retryId;
    if(!card || (!force && card.status!=='pending'))continue;
    const key=JSON.stringify([project,day.id,card.signature]);
    let job=running.get(key);
    if(!job){
      job=schedule(()=>generate(project,day.id,card,force)).finally(()=>running.delete(key));
      running.set(key,job);
    }
    jobs.push(job);
  }
  return Promise.all(jobs).then(()=>undefined);
}
