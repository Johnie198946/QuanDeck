import type {KnowledgeLibrary,KnowledgeNote} from './knowledgeNotes';
import type {ChatNote,ChatReply,ProjectChatTurn} from './projectChatRecords';
import {hashText} from './contentHash';
import {linkedTripNote} from './projections/projectSpaceCollection';
import {changeProjectTrip} from './projectTripCommands';
import {itineraryAction} from './tripContinuity';
import {tripSection} from './tripPlanScope';
import {intentText,travelRouteOutput} from './requestRouting';
import {hasSecret,isLocalOnly} from './chat/privacy';
import {localTripOnly} from './tripTimetable';
import {checkProposal,suggestBrief} from './tripBrief';
import {newStudio,planFromResult,modeName,type JourneyRow,type StudioResult} from './travelStudio';
import {routeAudit} from '../../desktop/app/travel-route-policy.mjs';

type Turn=ProjectChatTurn;
const version=(n:KnowledgeNote)=>hashText(JSON.stringify([n.id,n.revision,n.projectTripPlan,n.studio?.trip,
  n.studio?.briefRevision,n.studio?.membershipRevision,n.studio?.work?.owner,n.studio?.turns.at(-1)?.id,n.studio?.favorites]));
function owner(lib:KnowledgeLibrary,project:string,root:ChatNote){
  if(lib.deletedNoteIds?.includes(root.id)||root.archivedAt)return;
  const linked=linkedTripNote(lib,project);
  if(linked)return linked;
  if(!root.projectTripPlan&&lib.notes.some(n=>n.id!==root.id&&!n.archivedAt&&n.studio?.kind==='travel'&&
    n.studio.work?.owner?.project===project&&!lib.deletedNoteIds?.includes(n.id)))return;
  return root;
}

function asksForRoute(t:Turn){
  return t.tripMode&&t.status==='working'&&!t.workspace&&!t.execution&&!t.scope&&!t.quote&&!t.materials?.length&&
    !t.resourceKey&&!t.passage&&!t.compareKey&&!t.briefMode&&!hasSecret(t.question)&&!isLocalOnly(t.question)&&
    travelRouteOutput(intentText(t.question),true)&&itineraryAction(t.question,true);
}

// A populated calendar stays authoritative. Pin the owner at submission
// so a later project move cannot expose a different trip in this answer.
export function projectRouteView(lib:KnowledgeLibrary,project:string,root:ChatNote,t:Turn):Turn['itineraryView']{
  if(!asksForRoute(t))return;
  const n=owner(lib,project,root);
  if(!n||n.studio?.work?.owner?.sub||!n.projectTripPlan?.days.some(d=>d.items.length))return;
  return {owner:n.id,revision:n.projectTripPlan.revision,...localTripOnly(t.question)&&{localOnly:true}};
}

// Only the submitted project command can enable empty-plan writeback. No file,
// quote, local answer, saved suggestion or text embedded in a reply can do so.
export function projectRouteTarget(lib:KnowledgeLibrary,project:string,root:ChatNote,t:Turn):Turn['itineraryRequest']{
  if(asksForRoute(t)!=='fill')return;
  const n=owner(lib,project,root);
  if(!n||n.studio?.activePlanId||n.studio?.generated||n.studio?.localGuide||
    n.studio?.work?.owner?.sub||n.studio?.turns.some(r=>!r.result&&!r.stopped&&!r.dismissed&&!r.error))return;
  const plan=n.projectTripPlan;
  if(plan?.days.some(d=>d.items.length||d.title||d.allowance||d.advice||d.routeCard))return;
  const request=suggestBrief(intentText(t.question));
  const days=plan?.schedule?.dayCount??(plan&&plan.days.length>1?plan.days.length:n.studio?.trip?.days);
  const start=plan?.schedule?.startDate||n.studio?.trip?.start;
  if(days&&request.days&&days!==request.days||start&&request.start&&start!==request.start)return;
  // The project answer protocol starts at D1 and replaces an empty trip.
  // A request scoped to a city or date range must stay a proposal here.
  const trip={...request,...n.studio?.trip,days:days??request.days,start:start||request.start};
  if(tripSection(t.question,trip,[],plan))return;
  return {owner:n.id,version:version(n),revision:plan?.revision??0,days:trip.days,start:trip.start,
    ...localTripOnly(t.question)&&{localOnly:true}};
}

const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const blocked=/[<>\n\r\x60]|https?:|待定|待确认|^\s*[-—]\s*$/iu;
const fenced=/(?:^|\n)\x60{3}quandeck-itinerary[ \t]*\r?\n([\s\S]+?)\r?\n\x60{3}[ \t]*$/u;
function parse(text:string,target:NonNullable<Turn['itineraryRequest']>,t:Turn,root:ChatNote){
  const block=fenced.exec(text.trim());
  if(!block||text.length>50000||text.split('quandeck-itinerary').length!==2||hasSecret(block[1]))return;
  let data;
  try{data=JSON.parse(block[1]);}catch{return}
  if(!Array.isArray(data?.days)||!data.days.length||data.days.length>60||target.days&&data.days.length!==target.days)return;
  const days:StudioResult['shape']['days']=[];
  for(const [i,day] of data.days.entries()){
    if(day?.n!==i+1||typeof day.name!=='string'||day.name.length>120||!Array.isArray(day.events)||
      !day.events.length||day.events.length>24)return;
    const events:JourneyRow[]=[];
    for(const e of day.events){
      if(!Array.isArray(e)||e.length!==9||e.some(v=>typeof v!=='string'||v.length>300))return;
      const [start,end,mode,title,from,to,detail,a,b]=e.map(v=>v.trim());
      if(!clock.test(start)||!clock.test(end)||start>=end||!Object.prototype.hasOwnProperty.call(modeName,mode)||
        !title||!to||blocked.test(to)||to.length>160||from.length>160||a.length>40||b.length>40||
        mode!=='visit'&&(!from||blocked.test(from)||from===to))return;
      events.push([start,end,mode,title,mode==='visit'?'':from,to,detail,'','','plan','','',a,b]);
    }
    days.push({name:day.name,events,base:'',food:'',tip:''});
  }
  if(routeAudit(days.map(d=>({events:d.events.map(row=>row.map(v=>v??''))}))).some(issue=>issue.level>=40))return;
  const result:StudioResult={mode:'plan',noteId:target.owner,requestId:t.id,revision:root.revision,
    at:t.at,sourceIds:[],stats:[],raw:'',shape:{answer:'',document:'',title:root.title,area:'',start:target.start||'',
      days,check:[],assumptions:[],places:[],profiles:[],sources:[],legs:[],tables:[],flights:[]}};
  const rows=days.map((d,i)=>'## Day '+(i+1)+' '+d.name+'\n'+d.events.map(([from,until,mode,title,start,end,detail])=>
    '- '+from+'–'+until+'　'+title+' · '+(mode==='visit'?end:modeName[mode]+' '+start+' → '+end)+(detail?'　'+detail:'')).join('\n'));
  return {result,text:[text.slice(0,block.index).trim(),...rows].filter(Boolean).join('\n\n')};
}

// Runs inside the same CAS as the terminal answer. Never changes a non-empty
// itinerary or restores a draft after an edit, project move, stop or retry.
export function finishProjectRoute(lib:KnowledgeLibrary,project:string,root:ChatNote,t:Turn,reply:ChatReply){
  const target=t.itineraryRequest;
  if(!target||t.status!=='working'||t.itineraryResult||reply.source==='local'||reply.workspace)return reply;
  const current=owner(lib,project,root);
  if(!current||current.id!==target.owner||root.projectAnalysisChat?.at(-1)!==t||
     target.version!==version(current)||projectRouteTarget(lib,project,root,t)?.version!==target.version){
    t.itineraryResult={state:'changed'};
    return reply;
  }
  const parsed=parse(reply.text,target,t,root);
  const plan=current.projectTripPlan;
  const studio=newStudio(t.question,true);
  if(!parsed||checkProposal(studio,plan,{id:t.id,question:t.question,at:t.at,mode:'plan',basedOnPlan:target.revision,result:parsed.result},'adopt')){
    t.itineraryResult={state:'incomplete'};
    return reply;
  }
  const draft=planFromResult(parsed.result,plan);
  const saved=changeProjectTrip(current,root.title,base=>({...base,days:draft.days,...target.localOnly&&{mapLocalOnly:true},
    schedule:{...draft.schedule!,...base.schedule,dayCount:draft.days.length,startDate:target.start}}))!;
  t.itineraryResult={state:'filled',revision:saved.revision,signature:hashText(JSON.stringify(saved)),
    prior:plan&&{dayIds:plan.days.map(d=>d.id),schedule:plan.schedule,mapLocalOnly:plan.mapLocalOnly},wasPlanning:current.studio?.planning};
  if(current.studio?.kind==='travel')current.studio.planning=true;
  return {...reply,text:parsed.text};
}

export function undoProjectRoute(lib:KnowledgeLibrary,project:string,root:ChatNote,t:Turn){
  const saved=t.itineraryResult,n=owner(lib,project,root);
  const plan=n?.projectTripPlan;
  if(!plan||!n||n.id!==t.itineraryRequest?.owner||saved?.state!=='filled'||saved.revision!==plan.revision||
    saved.signature!==hashText(JSON.stringify(plan)))throw Error('行程已经更改，已保留当前安排。');
  if(!saved.prior)delete n.projectTripPlan;
  else changeProjectTrip(n,plan.title,p=>({...p,schedule:saved.prior!.schedule,mapLocalOnly:saved.prior!.mapLocalOnly,
    days:saved.prior!.dayIds.map(id=>({id,items:[],title:''}))}));
  if(n.studio?.kind==='travel')n.studio.planning=saved.wasPlanning;
  t.itineraryResult={state:'undone'};
}
