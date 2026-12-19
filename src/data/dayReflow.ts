import type {KnowledgeNote} from './knowledgeNotes';
import type {TripItem,TripPlan} from './tripPlan';
import {clockLabel,clockMinutes} from './travelTime';
import {boardingMargin,invalidateService,scheduleEntry} from './studioSchedule';

// Keep one undo step, storing just the affected day or pair of days.
// Build the inverse against the current note so chat, user text, links and
// later media are never rolled back with the itinerary.
export function previousAdjustment(note:KnowledgeNote):KnowledgeNote|undefined{
  const plan=note.projectTripPlan,s=note.studio,saved=s?.lastAdjustment;
  if(!plan||!s||!saved||saved.revision!==plan.revision||saved.turn!==s.activePlanId||
    saved.planning!==s.planning||!Array.isArray(saved.days)||!saved.days.length||
    saved.days.length>2||!saved.days.every(d=>d&&Array.isArray(d.items)&&plan.days.some(t=>t.id===d.id)))return;
  const days=plan.days.map(d=>saved.days.find(t=>t.id===d.id)??d);
  return {...note,projectTripPlan:{...plan,days,revision:plan.revision-1}};
}

type Shift={id:string;title:string;from:string;to:string;end:string;margin:number;minutes:number;prior:number};
export type ShiftOptions={shortenWait?:boolean;extendMeal?:boolean;laterWalk?:boolean};
export type DayReview={
  shifts:Shift[];issues:string[];notes:string[];spare?:number;checked:number;fixed?:string;
  approach?:{title:string;at:string;margin:number;idle:number};wait?:string; provisional?:string[]; meal?:{title:string;minutes:number};
};
// Ordinary urban bus windows are estimates. A timetable, reservation or
// service number must not be silently turned into a different departure.
export function flexibleBus(item:TripItem){
  const j=item.journey;
  if(j?.mode!=='bus'||j.basis!=='plan'||j.chosenService||item.timeLocked||item.confirmedBooking)return false;
  const label=item.title+' '+item.body;
  return /市巴士|市バス|市内巴士|公交|路線バス|市区巴士|巴士.{0,5}路|预计乘车|计划窗口/.test(label)
    &&!/末班|终班|首班|长途|高速|接驳|空港|机场|预约|預約|预订|已购|已订|指定班次|固定班次|\d{1,2}[:：]\d{2}/.test(label);
}
export function fixedReason(item:TripItem){
  if(item.confirmedBooking)return '已预订';
  if(item.timeLocked)return '已锁定';
  if(flexibleBus(item))return '';
  const route=item.journey;
  if(item.flight||route&&(route.chosenService||route.basis==='dated'||
    ['flight','bus','boat','train'].includes(route.mode)))return '固定班次';
  return '';
}
const timed=(i:TripItem)=>i.visitTime&&Number.isFinite(clockMinutes(i.visitTime.start))&&i.visitTime.minutes>0;
const begin=(i:TripItem)=>clockMinutes(i.visitTime!.start);
const finish=(i:TripItem)=>begin(i)+i.visitTime!.minutes;
const label=(i:TripItem)=>i.visitTime!.start+' '+i.title;
const reference=(i:TripItem)=>/\d{1,2}[:：]\d{2}/.test(i.body)||i.journey?.mode&&i.journey.mode!=='visit';

// Analyse the whole day using the original order. Moving a leg past two later
// stops must not quietly swap their order. Existing breaks absorb the delay.
export function reviewDay(plan:TripPlan|undefined,item:TripItem,day:number,start:string,minutes:number,keepOrder=true,options:ShiftOptions={}){
  const review:DayReview={shifts:[],issues:[],notes:[],checked:0};
  const {issues,notes,shifts}=review;
  const at=clockMinutes(start);
  if(!Number.isFinite(at)||!Number.isInteger(minutes)||minutes<1||at+minutes>=1440){
    issues.push('请选择当天内的有效起止时间。');return review;
  }
  const entries=plan?.days[day]?.items||[];
  const old=entries.find(i=>i.id===item.id);
  const prior=old||plan?.days.flatMap(d=>d.items).find(i=>i.id===item.id);
  const changed=!old||old.visitTime?.start!==start||old.visitTime?.minutes!==minutes||
    old.journey?.mode!==item.journey?.mode||old.journey?.from!==item.journey?.from||old.journey?.to!==item.journey?.to;
  if(prior&&changed){
    if(prior.confirmedBooking)issues.push('这项已有预订，请先在预订中核实并解除确认。');
    else if(prior.timeLocked&&item.timeLocked)issues.push('如需改动，请先取消锁定时间。');
    else if(fixedReason(prior))notes.push('这项涉及固定时间。修改后请核实新班次和费用。');
  }
  const moving={...item,visitTime:{start,minutes}};
  const known=entries.filter(t=>t.id!==item.id&&timed(t)).sort((a,b)=>begin(a)-begin(b));
  const unknown=entries.filter(t=>t.id!==item.id&&!timed(t));
  if(unknown.length)notes.push(unknown.map(t=>t.title).join('、')+' 缺少时间，需单独核对。');
  const byOrder=!!old&&timed(old)&&keepOrder;
  const split=known.filter(t=>begin(t)<(byOrder?begin(old!):at)).length;
  const before=known.slice(0,split),after=known.slice(split);
  review.checked=known.length+1;
  function shift(row:TripItem,to:number,minutes:number,margin=0){
    shifts.push({id:row.id,title:row.title,from:row.visitTime!.start,to:clockLabel(to),end:clockLabel(to+minutes),
      minutes,prior:row.visitTime!.minutes,margin});
    return {...row,visitTime:{...row.visitTime!,start:clockLabel(to),minutes}};
  }
  // Offer the spare interval *before* a delayed departure to an adjacent meal.
  // Preserve the walk to the platform and the pre-existing transfer allowance.
  const mealAt=before.map(t=>/午饭|午餐|早饭|早餐|晚饭|晚餐|用餐/.test(t.title)&&(!t.journey||t.journey.mode==='visit')).lastIndexOf(true);
  if(byOrder&&mealAt>=0&&before.length-mealAt<=3&&!fixedReason(before[mealAt])&&
     before.slice(mealAt+1).every(t=>!fixedReason(t)&&t.journey?.mode==='walk')){
    const last=before.at(-1)!;
    const plus=Math.min(at-begin(old!),at-finish(last)-boardingMargin(last,moving));
    if(plus>=15){
      const meal=before[mealAt];review.meal={title:meal.title,minutes:plus};
      if(options.extendMeal){
        before[mealAt]=shift(meal,begin(meal),meal.visitTime!.minutes+plus);
        for(let k=mealAt+1;k<before.length;k++){
          const row=before[k];before[k]=shift(row,begin(row)+plus,row.visitTime!.minutes);
        }
      }
    }
  }
  // Leave the traveller at their previous stop, not waiting at a taxi
  // rank for hours. Only offer this for a clearly labelled approach walk.
  const lastWalk=before.at(-1);
  if(byOrder&&changed&&lastWalk?.journey?.mode==='walk'&&!fixedReason(lastWalk)&&
     moving.journey&&['car','bus','boat','train'].includes(moving.journey.mode)&&
     /乘车|上车|车站|巴士站|站台|车站口|打车|乗り場|乗場|のりば|候车|タクシー|taxi|platform/i.test(lastWalk.title)){
    const margin=boardingMargin(lastWalk,moving);
    const idle=at-finish(lastWalk)-margin;
    if(idle>=30){
      const later=begin(lastWalk)+idle;
      review.approach={title:lastWalk.title,at:clockLabel(later),margin,idle};
      if(options.laterWalk){
        const source=known.find(t=>t.id===lastWalk.id)!;
        // Extending the meal may already have shifted this very walk.
        // Show one diff and keep the true original start for undo.
        const index=shifts.findIndex(t=>t.id===source.id);
        if(index!==-1)shifts.splice(index,1);
        before[before.length-1]=shift(source,later,lastWalk.visitTime!.minutes);
      }
    }
  }
  function assess(a:TripItem,b:TripItem,blocking=false){
    const gap=begin(b)-finish(a),margin=boardingMargin(a,b);
    if(gap<0){
      const issue=label(a)+' 至 '+clockLabel(finish(a))+'，与「'+b.title+'」冲突。';
      (blocking?issues:notes).push(issue);
    }else if(gap<margin)notes.push('「'+b.title+'」前仅余 '+gap+' 分钟，建议留 '+margin+' 分钟。');
  }
  before.forEach((row,k)=>{if(k)assess(before[k-1],row)});
  const last=before.at(-1);
  if(last)assess(last,moving,changed);
  let previous:TripItem=moving;
  let ripple=changed;
  for(const [idx,row] of after.entries()){
    const margin=boardingMargin(previous,row);
    const earliest=finish(previous)+margin;
    if(!ripple||earliest<=begin(row)){
      if(ripple){review.spare=begin(row)-earliest;review.fixed=label(row)}
      assess(previous,row);
      ripple=false;previous=row;continue;
    }
    const fixed=fixedReason(row);
    let length=row.visitTime!.minutes;
    const next=after[idx+1];
    // Only an explicit unbooked waiting period can absorb delay. Never
    // shorten a meal, a transport connection or a ticketed activity.
    if(!fixed&&next&&length>15&&(!row.journey||row.journey.mode==='visit')&&
        /自由活动|机动时间|休整等候|寄存.*休息|等候入住|等待入住|留白|空档|缓冲时间/.test(row.title)&&
        !/列车|接驳|航班|候车|候机|餐|预约|最晚/.test(row.title)){
      const limit=Math.min(length,Math.max(15,begin(next)-boardingMargin(row,next)-earliest));
      if(limit<length){
        review.wait=row.title;
        if(options.shortenWait)length=limit;
      }
    }
    if(fixed||earliest+length>=1440){
      issues.push(fixed?label(row)+'（'+fixed+'）无法顺延。'+(margin?'预留 '+margin+' 分钟后，':'')+
        '至少还差 '+(earliest-begin(row))+' 分钟。请缩短停留或另选班次。':
        '顺延「'+row.title+'」会跨日，请减短停留或换一天。');
      ripple=false;previous=row;continue;
    }
    if(flexibleBus(row))(review.provisional??=[]).push(row.title);
    previous=shift(row,earliest,length,margin);
  }
  if(review.provisional?.length)notes.unshift(review.provisional.length+' 段公交按预计乘车时段顺延，班次待核实。');
  if(shifts.length)notes.push('路线、日历和手册会同步更新。交通报价与开放时间需重新核对。');
  return review;
}

// The caller holds a revision-checked plan. Recompute from it rather than
// trusting an array of times supplied by the view.
export function rescheduleDay(plan:TripPlan,item:TripItem,day:number,start:string,minutes:number,explicitFare:boolean,keepOrder=true,options:ShiftOptions={}){
  const review=reviewDay(plan,item,day,start,minutes,keepOrder,options);
  if(review.issues.length)throw Error(review.issues.join(' '));
  const target=plan.days[day];
  if(!target)throw Error('请选择行程日期。');
  for(const shift of review.shifts){
    const row=target.items.find(t=>t.id===shift.id)!;
    row.visitTime={...row.visitTime!,start:shift.to,minutes:shift.minutes};
    if(row.journey)row.journey.end=shift.end;
    if(reference(row)||shift.prior!==shift.minutes)row.reviewTime=true;
    invalidateService(row);
  }
  const old=target.items.find(t=>t.id===item.id);
  const changed=old?.visitTime?.start!==start||old.visitTime.minutes!==minutes;
  const next=changed&&reference(item)&&old?.body===item.body?{...item,reviewTime:true}:item;
  scheduleEntry(plan,next,day,start,minutes,explicitFare);
}
