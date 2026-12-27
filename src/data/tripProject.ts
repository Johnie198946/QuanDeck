import type {KnowledgeNote} from './knowledgeNotes';
import type {Snapshot} from './types';
import {tripBrief,type TripBrief} from './tripBrief';
import {analysisNoteId} from './projectAnalysisIdentity';

const normalized=(s:string)=>s.normalize('NFKC').replace(/[\s·•-]/gu,'').toLowerCase();
export const titleRoot=(s:string)=>normalized(s).replace(/(?:旅行计划|旅游计划|旅行规划|旅行攻略|旅行|行程|之旅|旅游|自由行|攻略)$/u,'');
export const tripProjectName=(destination:string)=>(destination&&destination!=='一起找目的地'?destination.slice(0,45):'我的')+'旅行计划';

// Discovery is read only. Existing plans and dated trips may be opened, but
// must never be replaced by a new conversation just because the names match.
export function compatibleTrips(trip:TripBrief,projects:Snapshot[],notes:KnowledgeNote[]){
  const place=normalized(trip.destination);
  if(!place)return [];
  return projects.filter(({project:p})=>{
    if(p.deletedAt||p.outcomeNoteTemplate&&p.outcomeNoteTemplate!=='travel'||
      p.outcomeNoteTemplate!=='travel'&&!/旅行计划|旅行攻略|旅行规划|行程|之旅/.test(p.name)||
      titleRoot(p.name)!==place)return false;
    const legacy=notes.find(n=>n.id===analysisNoteId(p.id));
    if(legacy?.archivedAt||legacy?.projectTripPlan)return false;
    const linked=notes.filter(n=>!n.archivedAt&&n.studio?.kind==='travel'&&n.studio.work?.owner?.project===p.id);
    if(linked.length>1||linked.some(n=>n.studio?.work?.owner?.sub||n.projectTripPlan))return false;
    return linked.every(n=>{
      const prior=tripBrief(n.studio!,n.projectTripPlan);
      return normalized(prior.destination)===place&&(!prior.start||prior.start===trip.start)&&
        (!prior.days||!trip.days||prior.days===trip.days);
    });
  });
}

export function matchingTrip(trip:TripBrief,projects:Snapshot[],notes:KnowledgeNote[]){
  const candidates=compatibleTrips(trip,projects,notes);
  return candidates.length===1?candidates[0].project:undefined;
}
