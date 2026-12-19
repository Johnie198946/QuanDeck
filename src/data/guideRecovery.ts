import type {KnowledgeNote} from './knowledgeNotes';
import {clockLabel,clockMinutes,dayHeading,documentAppendix,travelDay} from './travelStudio';
import {reviewDay,type ShiftOptions} from './dayReflow';

/** Match only a single time range at the beginning of a known generated
 * activity, within the same day. Never infer matches for freeform edits,
 * duplicate rows, appended prose, or a row that has since been moved. */
export function detachedTime(note:KnowledgeNote){
  const s=note.studio,plan=note.projectTripPlan,printed=s?.generated;
  if(!s||s.kind!=='travel'||s.planning||!plan||!printed||printed.body===note.body)return;
  const previous=printed.body.split('\n'),latest=note.body.split('\n');
  if(previous.length!==latest.length)return;
  const line=previous.findIndex((v,i)=>v!==latest[i]);
  if(line===-1||previous.some((v,i)=>i!==line&&v!==latest[i]))return;
  const extra=documentAppendix(s);
  if(extra&&!note.body.endsWith(extra))return;
  const prefix=/^(\d\d:\d\d)[–—-](\d\d:\d\d) {2}/;
  const a=prefix.exec(previous[line]),b=prefix.exec(latest[line]);
  if(!a||!b||previous[line].slice(a[0].length)!==latest[line].slice(b[0].length))return;
  const at=clockMinutes(b[1]),end=clockMinutes(b[2]);
  if(!(end>at))return;
  const heading=previous.slice(0,line).reverse().find(t=>t.startsWith('## '));
  const choices=plan.days.flatMap((day,i)=>{
    if(heading!=='## '+dayHeading(day,i,plan.schedule?.startDate))return [];
    return day.items.filter(row=>{
      const time=row.visitTime;
      return time&&time.start===a[1]&&clockMinutes(time.start)+time.minutes===clockMinutes(a[2])&&
        row.title&&previous[line].startsWith(a[0]+row.title)&&
        ['','  '].includes(previous[line].slice(a[0].length+row.title.length,a[0].length+row.title.length+2));
    }).map(item=>({item,day:i}));
  });
  if(choices.length!==1)return;
  const {item,day}=choices[0],originalMinutes=item.visitTime!.minutes;
  return {item,day,date:travelDay(plan.schedule?.startDate,day),originalMinutes,
    from:a[1]+'–'+a[2],start:b[1],minutes:end-at,to:b[1]+'–'+b[2],same:b[1]+'–'+clockLabel(at+originalMinutes),
    preview:(same:boolean,options?:ShiftOptions)=>reviewDay(plan,item,day,b[1],same?originalMinutes:end-at,true,options)};
}
