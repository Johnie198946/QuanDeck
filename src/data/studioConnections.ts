import {activeReview,passageAt} from './tripReview';
import {airportArrival,metroTransfer} from '../../desktop/app/travel-timing.mjs';
import type {TripDay,TripItem,TripPlan} from './tripPlan';
import {boardingWindow,isBoardingWait,ticketWaitCredit,platformChange} from './studioSchedule';
import {pendingArrival} from './travelTime';
import {clockLabel,clockMinutes,dateNotice,resultPlaces,travelDay,type RailOffer,type StudioResult} from './travelStudio';

const transit=(item:TripItem)=>!!item.journey&&['train','bus','boat','flight','car'].includes(item.journey.mode);
type LinkAlert={day:number;why:string;id?:string;level?:number};
export function tripChecks(plan:TripPlan,result?:StudioResult){
  const venues=result?.shape.profiles.some(p=>p.admission)?resultPlaces(result).filter(v=>v.profile.admission):[];
  const carried=dateNotice(plan,result)?[]:activeReview(plan,result).filter(q=>{
    if(q.kind==='admission')return !venues.some(v=>q.why.startsWith('「'+v.name+'」'));
    if(q.kind==='repeatWalk'&&q.comparedDay)return [q.day,q.comparedDay].every(day=>{
      const draft=result?.shape.days[day-1]?.events;
      const today=plan.days[day-1];
      return !!today&&draft?.length===today.items.length&&today.items.every((x,k)=>{
        const [start,end,mode,title,from,to,detail]=draft[k];
        return x.visitTime?.start===start&&x.visitTime.minutes===clockMinutes(end)-clockMinutes(start)&&
          x.title===title&&x.body===detail&&x.journey?.mode===mode&&x.journey.from===from&&x.journey.to===to;
      });
    });
    if(q.kind!=='stationPhoto')return true;
    const match=plan.days[q.day-1]?.items.filter(x=>q.why.startsWith('「'+x.title+'」'));
    if(!match?.length)return false;
    // Old reviews may have found 拍车 inside 拍车站 or read a negated
    // request as a station shot. Keep an actual train or platform request.
    return match.some(x=>{
      const text=[x.title,x.body].join(' ')
        .replace(/(?:不|无需|取消|不安排)(?:进|上|进入|去)(?:站内|站台|月台|站)(?:去|专门)?拍(?:摄)?(?:列车|火车|车)(?!站)/g,'')
        .replace(/(?:不以|不把|不将)(?:进站|离站|出站|停站|到发|停靠)(?:的)?(?:列车|火车)(?:为|作为|当作)(?:拍摄|摄影|取景)(?:对象|目标|主体)/g,'')
        .replace(/(?:不安排|不预设|不计划|不用|不|无需|取消)拍(?:摄)?(?:列车|火车|车)(?!站)/g,'');
      return !/车站建筑|拍车站|站房|车站外观|站外短拍|站外雪景/.test(text)||/拍车(?!站)|拍.{0,8}(?:列车|火车)(?!站)|列车摄影|铁道摄影/.test(text);
    });
  });
  const list:LinkAlert[]=[...carried];
  const add=(day:number,why:string,id?:string)=>{
    if(!list.some(r=>r.day===day&&r.why===why))list.push({day,why,id});
  };
  for(const [index,d] of plan.days.entries()){
    const day=index+1;
    for(const [k,ride] of d.items.entries()){
      if(pendingArrival(ride))add(day,'「'+ride.title+'」未填实际抵达时间，请核对航班与当地时间。',ride.id);
      const venue=ride.journey?.mode==='visit'&&venues.find(v=>v.key===ride.journey?.placeKey);
      const h=venue&&venue.profile.admission;
      if(h&&ride.visitTime&&/日归|日帰り|外来入浴|泡汤|入浴|泡澡|洗浴/.test(ride.title)&&!/住客|住店|入住|退房|候车|预约|确认|取消|不入浴/.test(ride.title)){
        const date=travelDay(plan.schedule?.startDate||result?.shape.start,index);
        const time=ride.visitTime;
        const label='「'+venue.name+'」日归入浴';
        if(date&&h.closed.includes(new Date(date+'T12:00Z').getUTCDay()||7))
          add(day,label+'有来源标注当日休馆，请核对接送或换一天。',ride.id);
        else if(h.start>=h.end||h.last<h.start)
          add(day,label+'时段有冲突，先联系设施确认。',ride.id);
        else if(time.start<h.start||time.start>h.last||clockMinutes(time.start)+time.minutes>clockMinutes(h.end))
          add(day,label+'参考 '+h.start+'–'+h.end+(h.last<h.end?'，最晚 '+h.last+' 入场':'')+'，请调整活动和接送。',ride.id);
        else if(!h.operator||h.count<2)
          add(day,label+(!h.operator?'缺经营方依据。':'缺第二份依据。')+'请核对清扫和最后入场时间。',ride.id);
      }
      const link=onward(d,k);
      if(!link||!link.tight&&link.slack>=0)continue;
      const next=d.items.find(x=>x.id===link.nextId);
      if(!next||carried.some(v=>v.day===day&&v.kind==='change'&&v.why.includes('「'+next.title+'」')))continue;
      if(link.tight){
        add(day,(next.visitTime?.start||'')+' '+next.title+'，扣除途中安排和 '+link.margin+' 分钟预留后仅余 '+link.slack+' 分钟。遇延误请准备备选。',ride.id);
        continue;
      }
      add(day,(next.visitTime?.start||'')+' '+next.title+'，按途中安排和换乘预留还差 '+(-link.slack)+' 分钟。',ride.id);
    }
    const cars=d.items.filter(item=>item.journey?.mode==='car'&&/接车|接送|接驳|送站|打车|预约|出租车|包车|的士/.test(item.title+item.body)
      &&item.journey.basis!=='dated'&&!/已预[订约]成功|已确认预[订约]/.test(item.body));
    const time=cars.map(x=>x.visitTime?.start).filter(Boolean).join('、');
    const airport=d.items.some(item=>item.journey?.mode==='visit'&&/航班|航站楼|登机|值机|入境|出境/.test(item.title)
      &&/暂定|待定|航班调整|航班确定|预留|实际航班|仅为示意/.test(item.body));
    const photo=d.items.find(item=>item.journey?.mode==='visit'&&/待核|参考|未能读取|旧表/.test(item.body)&&
      (passageAt(item.body)||/拍摄|拍车|摄影|重拍/.test(item.title)&&/通过|过桥|桥梁|上行|下行/.test(item.body)));
    const longStop=d.items.find(item=>item.journey?.mode==='visit'&&(item.visitTime?.minutes??0)>=180&&
      /等候|候车|休息|等待/.test(item.title)&&/候车|回站|返程/.test(item.body));
    if(airport&&!d.items.some(t=>t.journey?.mode==='flight'))add(day,'航班未定，先核对航站楼和办理时间，再定机场接驳。');
    if(cars.length||photo){
      const text=[photo?'过桥时刻用的是参考表，出发前再查当天车次。':'',
        cars.length?'需确认 '+time+' 的接送和车费。':''].join('');
      add(day,text,cars[0]?.id);
    }
    if(longStop&&!list.some(a=>a.day===day&&a.why.includes('「'+longStop.title+'」')&&/等候|候车/.test(a.why)))
      add(day,'在'+(longStop.journey?.to||'车站')+'停留至少 3 小时，先确认室内候车和补给。',longStop.id);
  }
  // Partial reviews arrive out of order. Keep trip-wide blockers first and
  // preserve the relative order of issues from the same day.
  const rank=(row:LinkAlert)=>(row.level??0)>=40?-1:row.day;
  return list.sort((a,b)=>rank(a)-rank(b));
}

// Measure the whole connection between rides, not a zero-minute gap between
// alighting and starting a walk. A planned meal, bag collection and snow walk
// keep their full duration. Waiting at a gate can absorb a delay.
export function onward(day:TripDay,index:number,options:RailOffer[]=[]){
  const first=day.items[index],start=first?.visitTime;
  if(!first||!start||!transit(first)||pendingArrival(first))return;
  let work=0,arrival=0,lastWalk:TripItem|undefined,lastStop:TripItem|undefined;
  for(const next of day.items.slice(index+1)){
    const at=next.visitTime;
    if(!at||!next.journey)return;
    const end=clockMinutes(start.start)+start.minutes;
    if(!transit(next)){
      const stop=next.journey.mode==='visit';
      lastStop=next;
      if(isBoardingWait(next))continue;
      if(stop){
        // A destination visit ends the chain. Brief errand stops during a
        // transfer remain part of the transfer, with their time reserved.
        if(at.minutes>90||/拍摄|观景|温泉|购物|住宿|入住/.test(next.title))return;
      }
      work+=at.minutes;
      if(stop&&first.journey?.mode==='flight'&&airportArrival(next.title))arrival+=at.minutes;
      if(!stop||platformChange(next)||metroTransfer(next.title))lastWalk=next;
      continue;
    }
    const interval=clockMinutes(at.start)-end;
    if(interval<0||interval>240)return;
    // Immigration and baggage already consume the landing allowance.
    // Protect both the remaining airport time and the onward platform
    // minimum without charging the whole 90 minutes twice.
    const ground=first.journey?.mode==='flight'&&next.journey.mode!=='flight';
    const rule=boardingWindow(lastWalk||(ground&&arrival?lastStop:undefined)||first,next);
    const airport=ground?Math.max(0,90-arrival):0;
    const margin=Math.max(rule.minimum,airport),goal=Math.max(rule.goal,margin),important=rule.important;
    const included=lastStop?ticketWaitCredit(lastStop,next):0;
    work-=included;
    const slack=interval-work-margin;
    const deadline=clockMinutes(at.start)-work-margin;
    const latest=deadline>=0?clockLabel(deadline):'';
    const name=next.journey.from||next.title;
    const later=options.filter(v=>clockMinutes(v.dep)>clockMinutes(start.start)&&clockMinutes(v.arr)>clockMinutes(v.dep))
      .sort((a,b)=>a.dep.localeCompare(b.dep));
    // A later express can make a connection that the first local misses.
    const alternate=later.find(v=>clockMinutes(v.arr)<=deadline-(goal-margin))??
      later.find(v=>clockMinutes(v.arr)<=deadline)??later.reduce<typeof later[number]|undefined>(
        (best,v)=>!best||v.arr<best.arr?v:best,undefined);
    const remaining=alternate?deadline-clockMinutes(alternate.arr):0;
    const tight=slack>=0&&slack<(important?goal-margin:10);
    const text=[name+' '+at.start+(next.journey.mode==='flight'?' 起飞前共 ':' 出发前共 ')+interval+' 分钟',work?'途中安排 '+work+' 分钟':'',
      margin?'预留 '+margin+' 分钟'+(included?'（购票候车时段已含 '+included+' 分钟）':''):'',slack>=0?(tight?'衔接紧，余量 ':'余量 ')+slack+' 分钟':'还差 '+(-slack)+' 分钟'].filter(Boolean).join(' · ');
    const backup=alternate?'改乘 '+alternate.dep+' → '+alternate.arr+'，'+
      (remaining<0?'还差 '+(-remaining)+' 分钟，需调整下一程':'预计仍余 '+remaining+' 分钟'):'';
    return {interval,work,margin,goal,important,slack,tight,latest,alternate,remaining,backup,text,nextId:next.id};
  }
}
