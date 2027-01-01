import {routeQuery} from '../../../desktop/app/travel-query.mjs';
import {createContext,useContext} from 'react';
import {mapShareOnly} from '../../../src/data/tripPlaceCapture';
import type {TripTable,TripRow} from '../../../src/data/studioTable';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {Studio,StudioMode,StudioPlace,StudioResult} from '../../../src/data/travelStudio';
import type {TripPlan,TripItem} from '../../../src/data/tripPlan';

export const tabs={edition:'成品',ideas:'想法',bookings:'预订',media:'音视频',body:'正文',traffic:'交通',guide:'手册',schedule:'行程',explore:'探索',saved:'想去',calendar:'日历',map:'地图',inspire:'灵感',sources:'来源'};
export type Tab=keyof typeof tabs;
// A saved version or a one-time preview from the capture dialog. Only
// changeMapRoute may turn a preview into a private, synced route.
export type MapRouteTarget=string|{route:import('../../../src/data/tripMapImport').MapRoutePreview;selected:number;batch?:string[]};
export interface StudioTools {
  pictureScope?:ReturnType<typeof import('../../../src/data/tripPictureScope').tripPictureScope>;
  proposal?:import('../../../src/data/projections/pendingItinerary').PendingItinerary;
  toggleProposal?:(show:boolean)=>void;
  cardCovers?:ReturnType<typeof import('../../../src/data/tripCardCovers').createCardCovers>;
  scheduleBinding?:import('../../../src/data/projections/scheduleNoteProjects').ScheduleBinding;
  pace?:import('../../../src/data/tripPace').TripPace;
  services?:ReadonlyMap<string,import('../../../src/data/tripTimetable').ServiceCheck>;
  travelPrompt:boolean;
  library:import('../../../src/data/knowledgeNotes').KnowledgeLibrary;
  range:{start?:string;days?:number};
  note:KnowledgeNote;studio:Studio;places:StudioPlace[];plan?:TripPlan;result?:StudioResult;
  ledger:TripTable['ledger']; entries:Map<TripItem,TripRow>;
  organize:(text?:string,sent?:()=>void)=>void;
  brief:()=>void;canFinish:boolean;finish:()=>void;preview:(t:import('../../../src/data/travelStudio').StudioTurn)=>void;
  budget:()=>void;addMaterial:()=>void;collectText:(value:string,saved?:()=>void)=>void;
  mapOverview:()=>void;mapDay:(day:number)=>void;go:(t:Tab)=>void;tab:Tab;day:number;selectDay:(index:number)=>void;
  closedDays:ReadonlySet<string>;foldDay:(id:string,closed:boolean)=>void;
  legId?:string;chooseLeg:(id:string,index:number)=>void;
  ask:(mode:StudioMode,question:string,images?:string[],submission?:import('../../../src/data/studioStore').StudioSubmission)=>void;busy:boolean;
  job?:ReturnType<typeof import('../../../src/data/studioStore').studioJob>;
  jobs?:ReturnType<typeof import('../../../src/data/studioStore').studioJobs>;
  open:(place:StudioPlace,photo?:string)=>void;locate:(p:StudioPlace)=>void;
  capturePlace:(editor:import('./PlaceCapture').PlaceEditor)=>void;
  showMapRoute:(target:MapRouteTarget)=>void;
  mapPlaces:(places:StudioPlace[])=>void;
  arrange:(item:TripItem,day?:number,slot?:string,prefill?:import('../../../src/data/tripOperations').TimeDraft,selection?:StudioPlace)=>void;dates:()=>void;
  showDay:(index:number)=>void;
  previewDay:(id:string,index:number)=>void;
  notify:(msg:string,error?:boolean)=>void;
  tripChange:(message:string)=>void;
}
export const StudioContext=createContext<StudioTools|undefined>(undefined);
export function useStudio(){
  const tools=useContext(StudioContext);
  if(!tools)throw Error('请先打开笔记。');
  return tools;
}
// Finder, Explore and Map are projections of one committed travel turn.
// Suggestions for a place name stay local to the picker. A route is sent
// only on submit, never once while typing and again when pressing Enter.
export function useTripSearch(value:string){
  const {ask,busy,go,tab,capturePlace}=useStudio();
  const text=value.trim();
  const mapShare=mapShareOnly(text);
  const route=mapShare?undefined:routeQuery(text);
  const dispatch=(onSaved?:()=>void)=>{
    if(mapShare){capturePlace({text,saved:onSaved,routeSaved:onSaved});return true}
    if(!text||busy)return false;
    const updateView=route&&tab==='map'?'map':'explore';
    ask('explore',text,undefined,{updateView,onSaved});
    if(tab!==updateView)go(updateView);
    return true;
  };
  return {submit:()=>dispatch(),dispatch,route,mapShare};
}

export const message=(error:unknown)=>error instanceof Error?error.message:'未能保存，请稍后重试。';
