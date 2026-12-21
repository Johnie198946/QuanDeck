import type {AgendaEntry} from './agendaSchedule';
import {scheduleDate} from './scheduleOccurrence';
import {dayBounds,nextDate,timeInZone} from './timeline';

export const quarter=15;
export function clockLabel(minute:number){
  return String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
}
export function wallMinute(at:number,zone:string){
  const [h,m]=timeInZone(at,zone).split(':').map(Number);
  return h*60+m;
}
export function weekStart(date:string){
  return nextDate(date,-((new Date(date+'T12:00:00Z').getUTCDay()+6)%7));
}
export function slotBetween(anchor:number,cursor:number){
  const start=Math.max(0,Math.min(1425,Math.min(anchor,cursor)));
  return {start,minutes:Math.max(quarter,Math.min(1440,Math.max(anchor,cursor))-start)};
}
// The grid fits the whole block in its row. The form only anchors the start
// to the selected day and can reserve up to 24 hours across midnight.
export function adjustSlot(start:number,minutes:number,direction:-1|1,resize:boolean,range:'same-day'|'overnight'='same-day'){
  const delta=direction*quarter;
  if(resize){
    const limit=range==='overnight'?1440:1440-start;
    return {start,minutes:Math.min(limit,Math.max(quarter,minutes+delta))};
  }
  const next=start+delta;
  if(range==='overnight')return {start:next<0||next>=1440?start:next,minutes};
  return {start:Math.max(0,Math.min(1440-(minutes||1),next)),minutes};
}

// Titles are wider than a pin or a short reservation. Reserve enough room
// for legibility, while the real interval alone determines conflicts.
export function calendarLabel(start:number,end:number,point:boolean){
  const span=Math.max(0,end-start),width=Math.max(span,point?96:60);
  const left=Math.min(start,1440-width);
  return {left,width};
}
export type CalendarBlock={
  entry:AgendaEntry; start:number; end:number; lane:number; conflict:boolean;
  label:string; point:boolean; from:number; to:number;left:number;width:number;
};
export type ScheduleRow={date:string;allDay:AgendaEntry[];blocks:CalendarBlock[];lanes:number};
export function scheduleWeek(entries:AgendaEntry[],first:string,zone:string):ScheduleRow[]{
  const days:ScheduleRow[]=Array.from({length:7},(_,i)=>({date:nextDate(first,i),allDay:[],blocks:[],lanes:1}));
  const bounds=days.map(day=>dayBounds(day.date,zone));
  for(const entry of entries){
    if(entry.cancelled||!Number.isFinite(entry.at))continue;
    if(entry.dayEnd||entry.timing==='immediate'&&!entry.timeSource){
      if(entry.at>=bounds[0][0]&&entry.at<bounds[6][1])days.find(day=>day.date===scheduleDate(entry,zone))?.allDay.push(entry);
      continue;
    }
    const stop=entry.end??(entry.at+(entry.reservedMinutes||0)*60000);
    const point=stop<=entry.at;
    if(entry.at>=bounds[6][1]||stop<bounds[0][0])continue;
    days.forEach((day,i)=>{
      const [a,b]=bounds[i];
      if(entry.at>=b||(point?entry.at<a:stop<=a))return;
      const from=Math.max(a,entry.at),to=Math.min(b,stop);
      const start=wallMinute(from,zone);
      const end=point?start:to===b?1440:wallMinute(to,zone);
      const label=(entry.at<a?'续 · ':'')+clockLabel(start)+(point?'':' – '+clockLabel(end))+(stop>b?' · 跨日':'');
      day.blocks.push({entry,start,end,lane:0,conflict:false,label,point,from,to,...calendarLabel(start,end,point)});
    });
  }
  for(const day of days){
    const lanes:number[]=[],active:CalendarBlock[]=[];
    day.blocks.sort((a,b)=>a.start-b.start||b.end-a.end||a.entry.key.localeCompare(b.entry.key));
    for(const block of day.blocks){
      // Prevent label overlap independently of actual booking conflicts.
      let lane=lanes.findIndex(end=>end<=block.left);
      if(lane<0)lane=lanes.length;
      block.lane=lane;
      lanes[lane]=block.left+block.width;
    }
    for(const block of [...day.blocks].sort((a,b)=>a.from-b.from)){
      if(block.point||block.entry.done)continue;
      for(let i=active.length-1;i>=0;i--){
        if(active[i].to<=block.from)active.splice(i,1);
        else block.conflict=active[i].conflict=true;
      }
      active.push(block);
    }
    day.lanes=Math.max(1,lanes.length);
  }
  return days;
}

export type ScheduleFilter='all'|'open'|'done';
export type CalendarTrack=Omit<ScheduleRow,'blocks'>&{
  key:string;name:string;project?:string;
  blocks:(CalendarBlock&{stack:number})[];
};
export const calendarProject=(row:AgendaEntry)=>row.linkedTask?.project||row.association?.projectId||('projectId' in row?row.projectId:undefined);

// Compute real conflicts across projects before filtering. The visual stacking
// is local to each intersecting group, not the whole row. A reminder has a
// visible handle but never occupies a meeting slot.
function layoutBlocks<T extends Pick<CalendarBlock,'start'|'end'|'point'>>(items:T[]){
  const rows=items.map(b=>{
    const width=b.point?32:Math.max(b.end-b.start,10);
    return {...b,width,left:Math.min(b.start,1440-width),lane:0,stack:1};
  }).sort((a,b)=>a.left-b.left||b.width-a.width);
  let stops:number[]=[],first=0,end=0,lanes=1;
  function finish(i:number){
    for(let k=first;k<i;k++)rows[k].stack=stops.length;
    first=i;stops=[];
  }
  rows.forEach((b,i)=>{
    if(b.left>=end)finish(i);
    const available=stops.findIndex(n=>n<=b.left);
    b.lane=available<0?stops.length:available;
    stops[b.lane]=b.left+b.width;
    lanes=Math.max(lanes,stops.length);
    end=Math.max(end,b.left+b.width);
  });
  finish(rows.length);
  return {blocks:rows,lanes};
}

type ProposedTime={id:string;start:number;minutes:number;entry?:AgendaEntry};

// Only project the layout. Moving an item must not reorder the DOM while a
// pointer is captured, nor write to the original row before confirmation.
export function calendarPreview(track:CalendarTrack,slot:ProposedTime,day:ScheduleRow){
  const timing={id:slot.id,start:slot.start,end:slot.start+slot.minutes,point:!slot.minutes};
  const other=(b:CalendarBlock)=>b.entry.key!==slot.id;
  const span=(b:CalendarBlock)=>({id:b.entry.key,start:b.start,end:b.end,point:b.point});
  const {blocks,lanes}=layoutBlocks([...track.blocks.filter(other).map(span),timing]);
  const active=day.blocks.filter(b=>other(b)&&!b.point&&!b.entry.done).map(span);
  if(!slot.entry?.done&&!timing.point)active.push(timing);
  const conflicts=new Set<string>();
  let last:typeof timing|undefined;
  for(const b of active.sort((a,b)=>a.start-b.start)){
    if(last&&b.start<last.end){conflicts.add(last.id);conflicts.add(b.id)}
    if(!last||last.end<b.end)last=b;
  }
  const draft=track.blocks.some(b=>b.entry.key===slot.id)?undefined:timing;
  const draftWith=draft&&conflicts.has(draft.id)
    ? active.filter(b=>b.start<draft.end&&b.end>draft.start).map(b=>b.id):[];
  return {date:day.date,track:track.key,draft,draftWith,lanes,byId:new Map(blocks.map(b=>[b.id,b])),conflicts};
}

type CalendarPreview=ReturnType<typeof calendarPreview>;

// A new block is visible in the preview but does not exist in the saved rows yet.
// The conflict badge and both projects' bars must reflect the same interval.
export function calendarConflicts(rows:CalendarTrack[],preview?:CalendarPreview){
  function isConflict(row:CalendarTrack,block:CalendarBlock){
    return preview&&row.date===preview.date?preview.conflicts.has(block.entry.key):block.conflict;
  }
  const items=rows.flatMap(r=>r.blocks.filter(b=>isConflict(r,b)).map(b=>({r,b})));
  let count=items.length;
  if(preview?.draftWith.length){
    // Add just the draft and its hidden counterparts, excluding unrelated filtered bookings.
    const visible=new Set(items.filter(({r})=>r.date===preview.date).map(({b})=>b.entry.key));
    for(const id of preview.draftWith)if(!visible.has(id))count++;
  }
  return {items,count,isConflict};
}

export function calendarActivity(row:CalendarTrack,now?:number,preview?:CalendarPreview){
  const active=preview?.track===row.key?preview:undefined;
  let busyUntil:number|undefined,next:number|undefined;
  function check(b:{start:number;end:number;point:boolean}){
    if(now!=null&&b.start<=now){
      if(!b.point&&b.end>now)busyUntil=Math.max(busyUntil??0,b.end);
    }else if(next==null||b.start<next)next=b.start;
  }
  for(const b of row.blocks)if(!b.entry.done)check(active?.byId.get(b.entry.key)??b);
  if(active?.draft)check(active.draft);
  const count=row.blocks.length+row.allDay.length+(active?.draft?1:0);
  return {count,busyUntil,next};
}

export function calendarTracks(days:ScheduleRow[],projects:{id:string;name:string}[],day?:string,filter:ScheduleFilter='all'):CalendarTrack[]{
  const show=(e:AgendaEntry)=>filter==='all'||(filter==='done'?e.done:!e.done);
  const target=day?days.filter(d=>d.date===day):days;
  return target.flatMap(d=>{
    const tracks=new Map<string,{name:string;project?:string;allDay:AgendaEntry[];blocks:CalendarBlock[]}>();
    const track=(key:string,name:string,project?:string)=>{
      if(!tracks.has(key))tracks.set(key,{name,project,allDay:[],blocks:[]});
      return tracks.get(key)!;
    };
    if(day){
      track('personal','个人日程');
      for(const p of projects)track('project:'+p.id,p.name,p.id);
    }else track(d.date,d.date);
    const forEntry=(e:AgendaEntry)=>{
      const project=calendarProject(e);
      return !day?track(d.date,d.date):project?track('project:'+project,e.source,project):track('personal','个人日程');
    };
    for(const e of d.allDay)if(show(e))forEntry(e).allDay.push(e);
    for(const b of d.blocks)if(show(b.entry))forEntry(b.entry).blocks.push(b);
    return Array.from(tracks,([key,t])=>({key,...t,date:d.date,...layoutBlocks(t.blocks)}));
  });
}

export function freeCalendarSlot(day:ScheduleRow,from:number,length=60){
  let start=Math.max(0,Math.ceil(from/quarter)*quarter);
  for(const b of day.blocks){
    if(b.point||b.entry.done||b.end<=start)continue;
    if(start+length<=b.start)break;
    start=Math.ceil(b.end/quarter)*quarter;
  }
  return start+length<=1440?start:undefined;
}
