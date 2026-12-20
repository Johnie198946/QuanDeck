import type {KnowledgeNote} from './knowledgeNotes';
import type {Snapshot} from './types';
import type {WorkdeckDataSource} from './repository';
import {readKnowledge} from './knowledgeStore';
import {tripBrief,type TripBrief} from './tripBrief';
import {linkStudioProject} from './studioStore';
import {hasSecret} from './chat/privacy';
import {analysisNoteId} from './projectAnalysisIdentity';

const normalized=(s:string)=>s.normalize('NFKC').replace(/[\s·•-]/gu,'').toLowerCase();
const titleRoot=(s:string)=>normalized(s).replace(/(?:旅行计划|旅游计划|旅行规划|旅行攻略|旅行|行程|之旅|旅游|自由行|攻略)$/u,'');
export const tripProjectName=(destination:string)=>(destination&&destination!=='一起找目的地'?destination.slice(0,45):'我的')+'旅行计划';

// Only an exact travel project can be reused. A previously dated journey
// requires the same dates. Two matches stay separate until the user chooses.
export function matchingTrip(trip:TripBrief,projects:Snapshot[],notes:KnowledgeNote[]){
  const place=normalized(trip.destination);
  if(!place)return;
  const candidates=projects.filter(({project:p})=>{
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
  return candidates.length===1?candidates[0].project:undefined;
}

export async function chooseTripProject(api:Pick<WorkdeckDataSource,'listProjects'|'createProject'>,trip:TripBrief,requestId:string,fresh=false){
  const found=!fresh&&matchingTrip(trip,await api.listProjects(),(await readKnowledge()).notes);
  if(found)return found.id;
  const result=await api.createProject({name:tripProjectName(trip.destination),outcomeNoteTemplate:'travel',requestId});
  if(!result.ok||!result.projectId)throw Error(result.message||'项目未创建。');
  return result.projectId;
}

// Old notebooks are linked only on an explicit new trip interaction. Leaving
// the owner empty in the picker is a choice: never fill it back in on reopen.
export async function ensureTripProject(note:KnowledgeNote,api:WorkdeckDataSource,refresh:()=>Promise<unknown>){
  const s=note.studio;
  if(s?.kind!=='travel'||s.work||s.fromExisting||note.specProjectId||hasSecret(s.seed)||
    !/^[a-f0-9-]{36}$/i.test(note.id))return note;
  const trip=tripBrief(s,note.projectTripPlan);
  if(!trip.destination||/还没|待定|不确定|一起找|未定|哪里|什么|^(?:我的|一份|一趟|生成|排|计划|做|帮我|推荐|几个|这次|怎么|这个|有没有|哪儿|想去)$|^(?:看|吃|逛|做|找|订|查|规划|排一|排个|帮我|推荐|选择|挑选)/.test(trip.destination))return note;
  const id=await chooseTripProject(api,trip,note.id,/新建|另开|另一次|新一趟|新的一趟|新的旅行|重新开始/.test(s.seed));
  const saved=await linkStudioProject(note,{owner:{project:id},refs:[]});
  await refresh().catch(()=>{ /* The next projection refresh will pick up the saved owner. */ });
  return saved;
}
