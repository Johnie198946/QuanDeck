import type {TripDay,TripItem,TripPlan} from './tripPlan';
import {boardingMargin} from './studioSchedule';
import {clockLabel,clockMinutes,dateNotice,type RailOffer,type StudioResult} from './travelStudio';

const transit=(item:TripItem)=>!!item.journey&&['train','bus','boat','flight','car'].includes(item.journey.mode);
const preparation=/候车|候機|等车|进站|登机|检票|站台|換乘|换乘|入场|改札|ホーム|车票/;
const fixed=/预[约订]|退房|入住|寄存|行李|托运|吃|餐|餐厅|拍摄|观景|温泉|购物|打卡/;
type LinkAlert={day:number;why:string;id?:string};
export function tripChecks(plan:TripPlan,result?:StudioResult){
  const list:LinkAlert[]=dateNotice(plan,result)?[]:[...result?.review?.left||[]];
  const add=(day:number,why:string,id?:string)=>{
    if(!list.some(r=>r.day===day&&r.why===why))list.push({day,why,id});
  };
  for(const [index,d] of plan.days.entries()){
    const day=index+1;
    const cars=d.items.filter(item=>item.journey?.mode==='car'&&/接车|接送|接驳|送站|打车|预约|出租车|包车|的士/.test(item.title+item.body)
      &&item.journey.basis!=='dated'&&!/已预[订约]成功|已确认预[订约]/.test(item.body));
    const time=cars.map(x=>x.visitTime?.start).filter(Boolean).join('、');
    const airport=d.items.some(item=>item.journey?.mode==='visit'&&/航班|航站楼|登机|值机|入境|出境/.test(item.title)
      &&/暂定|待定|航班调整|航班确定|预留|实际航班|仅为示意/.test(item.body));
    const photo=d.items.find(item=>item.journey?.mode==='visit'&&/拍摄|拍车|摄影|重拍/.test(item.title)&&
      /通过|过桥|桥梁|上行|下行/.test(item.body)&&/待核|参考|未能读取|旧表/.test(item.body));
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
  return list;
}

// Measure the whole connection between rides, not a zero-minute gap between
// alighting and starting a walk. A planned meal, bag collection and snow walk
// keep their full duration. Waiting at a gate can absorb a delay.
export function onward(day:TripDay,index:number,options:RailOffer[]=[]){
  const first=day.items[index],start=first?.visitTime;
  if(!first||!start||!transit(first))return;
  let work=0,lastWalk:TripItem|undefined;
  for(const next of day.items.slice(index+1)){
    const at=next.visitTime;
    if(!at||!next.journey)return;
    const end=clockMinutes(start.start)+start.minutes;
    if(!transit(next)){
      const stop=next.journey.mode==='visit';
      if(stop&&(!preparation.test(next.title)||fixed.test(next.title))){
        // A destination visit ends the chain. Brief errand stops during a
        // transfer remain part of the transfer, with their time reserved.
        if(at.minutes>90||/拍摄|观景|温泉|购物|住宿|入住/.test(next.title))return;
      }
      if(!stop||!preparation.test(next.title)||fixed.test(next.title))work+=at.minutes;
      if(!stop)lastWalk=next;
      continue;
    }
    const interval=clockMinutes(at.start)-end;
    if(interval<0||interval>240)return;
    const margin=boardingMargin(lastWalk||first,next);
    const slack=interval-work-margin;
    const deadline=clockMinutes(at.start)-work-margin;
    const latest=deadline>=0?clockLabel(deadline):'';
    const name=next.journey.from||next.title;
    const later=options.filter(v=>clockMinutes(v.dep)>clockMinutes(start.start))
      .sort((a,b)=>a.dep.localeCompare(b.dep));
    const alternate=later[0];
    const remaining=alternate?deadline-clockMinutes(alternate.arr):0;
    const text=[name+' '+at.start+(next.journey.mode==='flight'?' 起飞前共 ':' 出发前共 ')+interval+' 分钟',work?'途中安排 '+work+' 分钟':'',
      margin?'预留 '+margin+' 分钟':'',slack>=0?'余量 '+slack+' 分钟':'还差 '+(-slack)+' 分钟'].filter(Boolean).join(' · ');
    const backup=alternate?'改乘 '+alternate.dep+' → '+alternate.arr+'，'+
      (remaining<0?'还差 '+(-remaining)+' 分钟，需调整下一程':'预计仍余 '+remaining+' 分钟'):'';
    return {interval,work,margin,slack,latest,alternate,remaining,backup,text,nextId:next.id};
  }
}
