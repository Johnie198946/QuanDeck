import type {KnowledgeNote} from '../knowledgeNotes';
import {checkProposal,nextProposal,tripWindow} from '../tripBrief';
import {sameTripRequest} from '../tripContinuity';
import {onTripCalendar} from '../tripRevisions';
import {sectionStart} from '../tripPlanScope';
import {planFromResult} from '../travelStudio';

// One read-only view of the current receipt. Never create an editable plan on
// open, project an old draft over manual work, or resurrect an undone fill.
export function pendingItinerary(note:KnowledgeNote){
  const {studio,projectTripPlan:prior}=note;
  if(studio?.kind!=='travel'||studio.activePlanId||studio.generated||studio.localGuide||
    prior?.days.some(d=>d.items.length||d.title||d.allowance||d.advice||d.routeCard))return;
  const turn=nextProposal(studio),r=turn?.result;
  if(!turn||turn.previous||turn.error||turn.work||turn.workspace||turn.reference||turn.direct||turn.memoryOmitted||
     turn.workspaceContent||turn.channel&&turn.channel!=='travel'||
     !r||r.mode!=='plan'||r.unstructured||r.noteId!==note.id||r.requestId!==turn.id||
     r.revision!==note.revision||!r.sourceIds?.includes(note.id+'@'+note.revision)||!sameTripRequest(studio,turn)||
     (turn.basedOnPlan??0)!==(prior?.revision??0)||
     turn.selectedKeys&&JSON.stringify(turn.selectedKeys)!==JSON.stringify(studio.favorites))return;
  const part=turn.planSection,window=tripWindow(studio,prior);
  if(JSON.stringify(part)!==JSON.stringify(r.planning?.section)||part?.blocked||
     part&&(part.days!==r.shape.days.length||part.first<1||part.first+part.days-1>part.tripDays||
       !Number.isInteger(part.first)||!Number.isInteger(part.tripDays)||sectionStart(part)!==r.shape.start))return;
  const total=part?.tripDays??r.shape.days.length,start=part?part.tripStart:r.shape.start;
  if(total>60||window.days&&total!==window.days||window.start&&window.start!==start||
     !r.shape.days.some(d=>d.events.length))return;
  const result=onTripCalendar(r);
  const plan=planFromResult(result,prior,studio);
  plan.mapLocalOnly=true;
  // Stable anchors for a returning reader. These keys never reach a writer.
  plan.days.forEach((day,i)=>{
    day.id='preview-'+turn.id+'-'+i;
    day.items.forEach((item,j)=>{item.id=day.id+'-'+j});
  });
  return {turn,plan,result,issue:checkProposal(studio,prior,turn)};
}
export type PendingItinerary=NonNullable<ReturnType<typeof pendingItinerary>>;
