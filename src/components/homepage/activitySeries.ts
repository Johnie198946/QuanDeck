import type {ActivityModule,ActivityUsage} from '../../data/activityReview';

export type ActivityDay={date:string;seconds:number;clicks:number};
export type MonthUsage=[string,ActivityUsage[string]][];

// An absent day is a gap, unlike a recorded click with zero active seconds.
// Use the same modules and local calendar keys as the report's summary table.
export function activitySeries(usage:MonthUsage, modules:readonly ActivityModule[]) {
  const days:ActivityDay[]=[];
  for(const [date,values] of usage) {
    const records=modules.flatMap(name=>values[name]??[]);
    if(!records.length || records.some(value=>!Number.isSafeInteger(value.seconds)||value.seconds<0||
      !Number.isSafeInteger(value.clicks)||value.clicks<0)) continue;
    days.push({date,seconds:records.reduce((sum,row)=>sum+row.seconds,0),
      clicks:records.reduce((sum,row)=>sum+row.clicks,0)});
  }
  days.sort((a,b)=>a.date.localeCompare(b.date));
  if(days.length<2) return [];
  const byDate=new Map(days.map(day=>[day.date,day]));
  const first=days[0].date;
  const offset=Number(first.slice(-2));
  const length=Number(days[days.length-1].date.slice(-2))-offset+1;
  if(!Number.isInteger(length)||length<2||length>31) return [];
  return Array.from({length},(_,i)=>{
    const date=first.slice(0,8)+String(offset+i).padStart(2,'0');
    return {date,record:byDate.get(date)};
  });
}

export function ribbonPlot(series:ReturnType<typeof activitySeries>) {
  const peak=Math.max(1,...series.map(day=>day.record?.seconds??0));
  const points=series.map(({record},i)=>record && ({
    x:100*i/Math.max(1,series.length-1),y:94-86*record.seconds/peak,
  }));
  const runs:{start:number;end:number;path:string}[]=[];
  points.forEach((point,i)=>{
    if(!point) return;
    const prev=points[i-1];
    if(!prev) {
      runs.push({start:point.x,end:point.x,path:`M${point.x} ${point.y}`});
    } else {
      const run=runs[runs.length-1];
      const mid=(prev.x+point.x)/2;
      run.path+=` C${mid} ${prev.y} ${mid} ${point.y} ${point.x} ${point.y}`;
      run.end=point.x;
    }
  });
  return {points,runs};
}
