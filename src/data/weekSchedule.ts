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
export function adjustSlot(start:number,minutes:number,direction:-1|1,resize:boolean){
  if(resize)return {start,minutes:Math.min(1440-start,Math.max(quarter,minutes+direction*quarter))};
  return {start:Math.max(0,Math.min(1440-(minutes||1),start+direction*quarter)),minutes};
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
