import type {TripItem,TripDay} from './tripPlan';
import {modeName,type StudioPlace,placeItem} from './travelStudio';
import {reviseRide} from './studioSchedule';

export function replaceVisit(item:TripItem,place:StudioPlace):TripItem{
 const replacement=placeItem(place);
 return {...replacement,id:item.id,visitTime:item.visitTime,timeLocked:item.timeLocked,travelerNote:item.travelerNote,
  confirmedBooking:item.confirmedBooking,journey:{...replacement.journey!,from:place.local}};
}

// Keep personal annotations, but a budget for an unnamed lunch or lodging
// is not a price quoted by the newly chosen venue.
export function fillBookingSlot(item:TripItem,place:StudioPlace){
  if(item.confirmedBooking||item.timeLocked)throw Error('请先解除预订或时间锁定。');
  const next=replaceVisit(item,place);
  if(item.body&&(!item.journey?.turn||item.journey.customDetail)){
    next.body=item.body;
    next.journey!.customDetail=true;
  }
  const previous=item.journey?.personalFare??item.journey?.priorFare;
  if(previous)next.journey!.priorFare={...previous};
  return next;
}
const normalized=(s?:string)=>s?.normalize('NFKC').toLowerCase().replace(/\s+/g,'')||'';
const equal=(a?:string,b?:string)=>!!a&&normalized(a)===normalized(b);

// A visit can fit on the clock while the scheduled ride still goes directly
// to the neighbouring stop. Only flag a known endpoint, never infer a route.
export function visitDetour(before:TripItem|undefined,visit:TripItem,after:TripItem|undefined){
  if(!before||!after||visit.flight||visit.journey&&visit.journey.mode!=='visit'||!visit.title.trim())return;
  const matches=(point?:string,row?:TripItem)=>!!row&&(!row.journey||row.journey.mode==='visit')&&
    [row.journey?.to,row.title,row.map?.from?.label].some(s=>equal(point,s));
  const incoming=before.journey,outgoing=after.journey;
  if(incoming&&incoming.mode!=='visit'&&matches(incoming.to,after)&&!matches(incoming.to,visit))
    return '上一段仍到「'+incoming.to+'」，请核对往返「'+visit.title+'」的路程。';
  if(outgoing&&outgoing.mode!=='visit'&&matches(outgoing.from,before)&&!matches(outgoing.from,visit))
    return '下一段仍从「'+outgoing.from+'」出发，请核对往返「'+visit.title+'」的路程。';
}

// Show the same changes to the user before adopting them. A link is eligible
// only when the old endpoint matches exactly. Never move a scheduled service.
export function visitLinks(day:TripDay|undefined,visit:TripItem,keepOrder=true,includeMeal=false){
 let meal:string|undefined;
 const edits=new Map<string,TripItem>(),notes:string[]=[];
 const index=day?.items.findIndex(it=>it.id===visit.id)??-1;
 const old=day?.items[index],j=visit.journey,point=visit.map?.from;
 if(!day||!old||!j||j.mode!=='visit'||!j.placeKey||old.journey?.mode!=='visit'||
   j.placeKey===old.journey.placeKey||!j.to||!point)return {edits,notes,meal};
 const prior=old.journey;
 const oldName=prior.to||old.map?.from?.label||old.title;
 for(const incoming of [true,false]){
   const step=incoming?-1:1;
   let leg=day.items[index+step],route=leg?.journey;
   // A café in the original shop is a separate choice, never silently drag
   // a booking, user-entered charge or named restaurant to another address.
   if(keepOrder&&route?.mode==='visit'&&prior.placeKey&&route.placeKey===prior.placeKey&&
      !leg.timeLocked&&!leg.confirmedBooking&&!leg.routeAtlas&&!leg.routeDraft&&!route.personalFare&&route.basis==='plan'&&
      /^(?:早|午|晚)餐$|^下午茶$/u.test(leg.title)&&!/预约成功|已预[订约]|押金|订金|已付|不可退/.test(leg.body)){
     meal='将同一地点的餐饮一起移到「'+j.to+'」，餐厅与餐费重新确认';
     if(!includeMeal){
       notes.push('「'+leg.title+'」仍在「'+oldName+'」，需要另留转场时间。');
       continue;
     }
     const near={...visit,id:leg.id,travelerNote:leg.travelerNote,userEdited:leg.userEdited,title:leg.title,category:leg.category,visitTime:leg.visitTime,reviewTime:true,
       body:'调整至「'+j.to+'」附近用餐，餐厅和营业时间待确认。',
       journey:{...j,end:route.end,fare:'餐费待核',backup:'',personalFare:undefined,priorFare:undefined}};
     edits.set(leg.id,near);
     notes.push('同步「'+leg.title+'」，原店说明和餐费不再适用。');
     leg=day.items[index+step*2];route=leg?.journey;
   }
   if(!leg||!route)continue;
   const from=incoming?route.from:j.to,to=incoming?j.to:route.to;
   const direction=incoming?'到达':'离开';
   if(equal(incoming?route.to:route.from,j.to))continue;
   if(keepOrder&&equal(from,to)&&route.mode==='walk'&&route.basis==='plan'&&!leg.timeLocked&&!leg.confirmedBooking&&
      !leg.routeAtlas&&!leg.routeDraft&&!route.personalFare&&!route.chosenService&&equal(incoming?route.to:route.from,oldName)){
     edits.set(leg.id,{...visit,id:leg.id,travelerNote:leg.travelerNote,userEdited:leg.userEdited,title:'同址机动时间',visitTime:leg.visitTime,reviewTime:undefined,images:[],
       body:'前后安排已在同一地点，保留原步行时段供休息或等候。',
       journey:{...j,end:route.end,fare:'',backup:'',personalFare:undefined,priorFare:undefined}});
     notes.push('「'+leg.title+'」起终点相同，保留为机动时间。');
     continue;
   }
   if(!keepOrder||leg.routeDraft||leg.routeAtlas||leg.confirmedBooking||leg.timeLocked||leg.flight||route.chosenService||route.basis!=='plan'||
     !['walk','car','bike'].includes(route.mode)||!from||!to||equal(from,to)||
     !equal(incoming?route.to:route.from,oldName)){
     notes.push('请复核'+direction+'「'+j.to+'」与「'+leg.title+'」的交通衔接，原安排不变。');continue;
   }
   const updated:TripItem={...leg,journey:{...route},reviewTime:true};
   updated.title=modeName[route.mode]+' · '+from+' → '+to;
   updated.body='地点已变，暂留原时段，请重新核对路线和用时。';
   updated.images=[];
   reviseRide(updated,route.mode,from,to);
   const map=updated.map!;
   if(incoming){
     map.to=point;updated.journey!.placeKey=j.placeKey;updated.journey!.turn=j.turn;
   }else map.from=point;
   map.stops=[map.from,map.to!];
   if(route.mode==='car')updated.journey!.fare='路线变更，待询价';
   edits.set(leg.id,updated);
   notes.push('同步'+direction+'路线 · '+updated.title+'，用时待核。');
 }
 return {edits,notes,meal};
}
