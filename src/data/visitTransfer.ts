import type {GoogleNotePoint} from './noteMap';
import {newTripItem,type TripItem} from './tripPlan';
import {clockLabel,clockMinutes} from './travelTime';
import {travelMapsUrl} from './travelRoute';

type Endpoint={point:GoogleNotePoint;key:string;turn:string};
type Direction='arriveWalk'|'departWalk';
export type WalkOptions=Partial<Record<Direction,number>>;
export type WalkChoice={
  direction:Direction;from:Endpoint;to:Endpoint;url:string;
  minutes:number;
};
function endpoint(row?:TripItem):Endpoint|undefined{
  const leg=row?.journey,point=row?.map?.from;
  if(!leg?.placeKey||leg.mode!=='visit'||!point?.label||!row?.visitTime)return;
  return {point,key:leg.placeKey,turn:leg.turn};
}

// The existing slot is a fixed envelope. Only allocate the minutes the
// traveller enters. The map link does not constitute a walking-time quote.
export function transferChoices(row:TripItem,before:TripItem|undefined,after:TripItem|undefined,options:WalkOptions){
  const current=endpoint(row),choices:WalkChoice[]=[];
  if(!current||row.confirmedBooking||row.timeLocked||row.routeAtlas||row.routeDraft||row.flight)return choices;
  for(const direction of ['arriveWalk','departWalk'] as const){
    const other=endpoint(direction==='arriveWalk'?before:after);
    if(!other||other.key===current.key)continue;
    const [from,to]=direction==='arriveWalk'?[other,current]:[current,other];
    if(from.point.label===to.point.label&&from.point.address===to.point.address)continue;
    choices.push({direction,from,to,url:travelMapsUrl(from.point,to.point,'walking'),minutes:options[direction]??0});
  }
  return choices;
}
export function walkingSlot(choices:WalkChoice[],start:string,duration:number){
  const at=clockMinutes(start);
  const enter=choices.find(c=>c.direction==='arriveWalk')?.minutes??0;
  const exit=choices.find(c=>c.direction==='departWalk')?.minutes??0;
  if(![enter,exit].every(n=>Number.isInteger(n)&&n>=0)||duration-enter-exit<1)return;
  return {start:clockLabel(at+enter),minutes:duration-enter-exit,end:clockLabel(at+duration-exit)};
}
export function walkingLeg(c:WalkChoice){
  const from=c.from.point,to=c.to.point;
  return {...newTripItem('步行 · '+from.label+' → '+to.label),
    body:'已预留 '+c.minutes+' 分钟步行，请核实实际入口与用时。',
    map:{from,to,stops:[from,to],mode:'walking',legs:[{from:0,to:1,mode:'walking'}]},
    journey:{from:from.label,to:to.label,placeKey:c.to.key,turn:c.to.turn,mode:'walk',
      basis:'plan',end:'',sources:[],fare:'',backup:''}} satisfies TripItem;
}
