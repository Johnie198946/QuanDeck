import {dateDay,dayText,type PlannedTask} from '../projectPlanning';
import type {WorkItem} from './projectWork';

export type PlanSpan=Pick<PlannedTask,'start'|'end'>;
export function visiblePlan(span:PlanSpan,first:number,count:number){
  const start=dateDay(span.start)??dateDay(span.end);
  const end=dateDay(span.end)??dateDay(span.start);
  if(start===undefined||end===undefined||end<start)return;
  const from=start-first,to=end-first+1;
  const edge=from>=count?'after':to<=0?'before':undefined;
  return {start,end,from,to,left:Math.max(0,from),right:Math.min(count,to),edge,
    fromPrevious:from<0,toNext:to>count,onlyDay:start===end};
}

/** Offset in civil days, independent of the machine's UTC offset and DST. */
export function planDays(first:number,count:number,today:number){
  return Array.from({length:count},(_,index)=>{
    const day=first+index,date=dayText(day);
    const weekday=((day+4)%7+7)%7;
    return {day,date,weekday,weekend:weekday===0||weekday===6,month:Number(date.slice(5,7)),
      number:Number(date.slice(8)),current:day===today};
  });
}

export function startingDay(today:number,spans:PlanSpan[],count:number){
  const left=today-(count===14?3:7);
  let nearest=Infinity;
  for(const item of spans){
    const bar=visiblePlan(item,left,count);
    if(!bar)continue;
    if(!bar.edge)return left;
    const edge=bar.edge==='before'?bar.end:bar.start;
    if(Math.abs(edge-today)<Math.abs(nearest-today))nearest=edge;
  }
  return Number.isFinite(nearest)?nearest-Math.floor(count/3):left;
}

type Link={from:number;to:number;row:number;next:number;conflict:boolean};
export function calendarLinks(rows:(WorkItem|undefined)[],first:number,count:number){
  const coordinates=new Map<string,{index:number;end:number}>();
  rows.forEach((item,index)=>{
    if(!item?.task)return;
    const bar=visiblePlan(item,first,count);
    if(bar&&!bar.edge&&!bar.toNext)coordinates.set(item.task.id,{index,end:bar.right});
  });
  const links:Link[]=[];
  rows.forEach((item,index)=>{
    if(!item)return;
    const bar=visiblePlan(item,first,count);
    if(!bar||bar.edge||bar.fromPrevious)return;
    for(const parent of item.parents){
      const source=coordinates.get(parent.key);
      if(source)links.push({row:source.index,next:index,from:source.end,to:bar.left,conflict:parent.conflict});
    }
  });
  return links;
}
