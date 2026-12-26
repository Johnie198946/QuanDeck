import type {TripDay,TripItem,TripPlan} from './tripPlan';
import type {StudioResult,JourneyRow} from './travelStudio';
import {clockLabel,clockMinutes,enteredClock} from './travelTime';

const sameLeg=(item:TripItem,row:JourneyRow,requestId:string)=>{
  const j=item.journey;
  return j?.turn===requestId&&j.mode===row[2]&&j.from===row[4]&&j.to===row[5]&&
    (row[2]!=='visit'||item.title===row[3]);
};
const arrival=(item:TripItem)=>item.visitTime?clockMinutes(item.visitTime.start)+item.visitTime.minutes:NaN;
const ride=(mode?:string)=>!!mode&&['train','flight','boat','bus','car'].includes(mode);
const station=(name:string)=>name.normalize('NFKC').replace(/\s|[駅站]$/gu,'').toLowerCase();

// Match a calculated transfer only by the original pair, station AND minutes.
// Never change a suggested minimum, check-in deadline or an operator's timetable.
function transfer(tip:string,rows:JourneyRow[],items:TripItem[],request:string){
  if(!tip.includes('实际换乘'))return tip;
  const legs=rows.filter(row=>ride(row[2])),current=items.filter(item=>ride(item.journey?.mode));
  return tip.replace(/(^|[。；;\n，,])([^。；;\n，,]{1,24}?)实际换乘(?:间隔|时间)?(?:为|是)?\s*(\d{1,3})\s*分钟(?=[。；;\n，,]|$)/gu,
    (raw,lead,place,minutes)=>{
      const name=station(place);
      const pairs=legs.flatMap((a,k)=>{
        const b=legs[k+1];
        return b&&name&&station(a[5])===name&&station(b[4])===name&&clockMinutes(b[0])-clockMinutes(a[1])===Number(minutes)?[{a,b}]:[];
      });
      if(pairs.length!==1)return raw;
      const {a,b}=pairs[0];
      const hits=current.filter((item,k)=>sameLeg(item,a,request)&&current[k+1]&&sameLeg(current[k+1],b,request));
      if(hits.length!==1)return lead+place+'换乘时间需重新核对';
      const dep=current[current.indexOf(hits[0])+1].visitTime?.start;
      const gap=clockMinutes(dep||'')-arrival(hits[0]);
      if(!Number.isFinite(gap)||gap<0)return lead+place+'换乘时间需重新核对';
      return gap===Number(minutes)?raw:lead+place+'计划换乘间隔为 '+gap+' 分钟';
    });
}

// A day tip can still describe the gap used for a newly inserted stop.
// Drop only an explicit free-time clause that now overlaps an edit. Keep
// departure advice, business hours, independent prose and the source intact.
function availableGaps(day:TripDay,tip:string){
  return tip.replace(/(^|[。；;\n])\s*(\d{1,2}[:：]\d\d)\s*[-–—~～至到]\s*(\d{1,2}[:：]\d\d)\s*(?:之间)?(?:完全|全部|请|保持)?(?:留空|空出|空着|自由安排|自行安排|自由活动)(?:[，,、]\s*(?:自行安排|自由安排|自由活动))?\s*(?:[，,。；;]|$)/gu,
    (raw,lead,start,end)=>{
      const from=clockMinutes(enteredClock(start)||''),to=clockMinutes(enteredClock(end)||'');
      return from<to&&day.items.some(it=>it.userEdited&&it.visitTime&&clockMinutes(it.visitTime.start)<to&&arrival(it)>from)?lead:raw;
    }).trim();
}

// The actual itinerary owns the times. The original generated note is the
// template, including after reopen/undo. Never rewrite arbitrary body text.
export function currentReminder(day:TripDay,i:number,result?:StudioResult){
  result=result?.byDay?.get(i)??result;
  const original=day.advice?.tip,src=result?.shape.days?.[i];
  if(!original||!result)return original;
  const tip=availableGaps(day,original);
  if(!tip||!src?.events?.length||src.tip!==original)return tip;
  const request=result.requestId;
  if(day.items.length&&!day.items.some(item=>item.journey?.turn===request))return tip;
  const adjusted=transfer(tip,src.events,day.items,request);
  return adjusted.replace(/(^|[。；;\n])((?:暂按|按|仅以|暂以|以)\s*)(\d{1,2}[:：]\d{2})(\s*(?:左右|前后)?\s*)(抵达|到达|落地|出发)([^。；;\n，,]{0,36}?)(假设|为假设|为示例|为例|为参考|估算|试排)(?=[。；;\n，,]|$)/gu,
    (raw,lead,prefix,time,approx,verb,place,suffix)=>{
      const prior=enteredClock(time),depart=verb==='出发';
      if(!prior)return raw;
      // On arrival days the first item can be immigration, without a
      // booked flight. Its start, not the end of baggage claim, is landing.
      const start=src.events[0];
      const entry=!depart&&start?.[2]==='visit'&&start[0]===prior&&/入境|取行李|抵达机场|航班落地/.test(start[3]);
      const refs=entry?[start]:src.events.filter(e=>ride(e[2])&&e[depart?0:1]===prior);
      if(refs.length!==1)return raw;
      const row=refs[0],matches=day.items.filter(it=>sameLeg(it,row,request));
      const changed=lead+(depart?'出发':'抵达')+'时间需根据新行程核对';
      if(matches.length!==1)return changed;
      const item=matches[0];
      const t=depart||entry?clockMinutes(item.visitTime?.start||''):arrival(item);
      if(!Number.isFinite(t)||t<0||t>=1440)return changed;
      const next=clockLabel(t);
      if(next===prior)return raw;
      // Getting off a train and reaching the airport terminal are
      // different events. Preserve the onward walk as its own interval.
      const walk=day.items[day.items.indexOf(item)+1];
      if(!entry&&!depart&&/航站楼|航站大楼/.test(place)&&row[5]&&walk?.journey?.mode==='walk'&&
        walk.journey.turn===request&&
        walk.journey.from===row[5]&&walk.visitTime&&arrival(walk)<1440&&clockMinutes(walk.visitTime.start)>=t&&
        /航站|ターミナル|terminal/i.test(walk.journey.to)){
        return lead+'预计 '+next+' 抵达'+row[5]+'，'+walk.visitTime.start+'–'+clockLabel(arrival(walk))+' 步行至'+walk.journey.to;
      }
      return lead+prefix+next+approx+verb+place+suffix;
    });
}

// Older handbooks may already contain the previous assumption. Derive a
// read-only view from the same source; a subsequent edit uses dayBody.
export function withTripReminders(plan:TripPlan,result?:StudioResult):TripPlan{
  if(!result?.shape?.days?.length)return plan;
  let changed=false;
  const days=plan.days.map((day,i)=>{
    if(!day.advice?.tip)return day;
    const tip=currentReminder(day,i,result);
    if(tip==null||tip===day.advice.tip)return day;
    changed=true;
    return {...day,advice:{...day.advice,tip}};
  });
  return changed?{...plan,days}:plan;
}
