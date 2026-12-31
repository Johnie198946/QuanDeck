import type {KnowledgeNote} from './knowledgeNotes';
import {emptyTripPlan,type TripPlan} from './tripPlan';
import {reconcileDayRoutes} from './maps/dayRoute';

// Caller resolves the current owner again inside each knowledge CAS. Editing
// the calendar and accepting a project reply share this one revision boundary.
export function changeProjectTrip(note:KnowledgeNote,title:string,change:(plan:TripPlan)=>TripPlan){
  const current=note.projectTripPlan??emptyTripPlan(title);
  const next=change(current);
  if(next===current)return;
  note.projectTripPlan={...next,days:reconcileDayRoutes(next.days,current.days),revision:current.revision+1};
  return note.projectTripPlan;
}
