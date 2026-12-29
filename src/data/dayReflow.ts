import {serviceDeadline,stopKind} from '../../desktop/app/travel-timing.mjs';
import {applyChange,manualTrainSearch,sameRequest,transferSearch,type ChangeRide,type MissedRide} from './nextDeparture';
import {onward} from './studioConnections';
import {type WalkChoice,type WalkOptions,transferChoices,walkingLeg,walkingSlot} from './visitTransfer';
import {captureVisitAdvice} from './visitAdvice';
import {visitDetour,visitLinks} from './visitLinks';
import {checkWindow} from './visitWindow';
import type {KnowledgeNote} from './knowledgeNotes';
import type {TripItem,TripPlan} from './tripPlan';
import {clockLabel,clockMinutes,travelDay} from './travelTime';
import {boardingMargin,invalidateService,scheduleEntry,ticketDeadline} from './studioSchedule';

// Keep one undo step. A single album confirmation can affect several days.
// Build the inverse against the current note so chat, user text, links and
// later media are never rolled back with the itinerary.
export function previousAdjustment(note:KnowledgeNote):KnowledgeNote|undefined{
  const plan=note.projectTripPlan,s=note.studio,saved=s?.lastAdjustment;
  if(!plan||!s||!saved||saved.revision!==plan.revision||saved.turn!==s.activePlanId||
    saved.planning!==s.planning||!Array.isArray(saved.days)||!saved.days.length||
    saved.days.length>Math.min(60,plan.days.length)||!saved.days.every(d=>d&&Array.isArray(d.items)&&plan.days.some(t=>t.id===d.id))||
    new Set(saved.days.map(d=>d.id)).size!==saved.days.length)return;
  const days=plan.days.map(d=>saved.days.find(t=>t.id===d.id)??d);
  return {...note,projectTripPlan:{...plan,days,revision:plan.revision-1}};
}

type Shift={id:string;title:string;from:string;to:string;end:string;margin:number;minutes:number;prior:number};
export type ShiftOptions=WalkOptions&{insertBefore?:string;service?:ChangeRide;departure?:ChangeRide;moveMeal?:boolean;keepPhotoWindow?:boolean;keepGateTime?:boolean;shortenWait?:boolean;extendMeal?:boolean;laterWalk?:boolean;earlierWalk?:boolean};
export type DayReview={
  shifts:Shift[];issues:string[];notes:string[];spare?:number;checked:number;fixed?:string;
  transfer?:MissedRide;change?:ChangeRide;service?:ChangeRide;
  nearbyMeal?:string;crossings?:WalkChoice[];slot?:ReturnType<typeof walkingSlot>;
  gate?:{title:string;deadline:string;minutes:number};serviceConflict?:string;
  photo?:{title:string;minutes:number;deadline:string};
  earlier?:{title:string;at:string;margin:number};boardingGap?:number;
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
const isVisit=(item:TripItem)=>!item.flight&&(!item.journey||item.journey.mode==='visit');
export const visitGap=10;

function serviceAt(item:TripItem){
  const kind=stopKind(item.journey?.mode,item.category,item.title);
  const limit=serviceDeadline(kind,[item.title,item.body,item.travelerNote].filter(Boolean).join('。'));
  return {kind,limit};
}

// Rank suggestions around the traveller's time, never reinterpret a free
// afternoon as dinner. These bounds are for suggestions, not booking rules.
export function serviceSlot(item:TripItem,at:number){
  const {kind,limit}=serviceAt(item);
  if(kind!=='meal'&&kind!=='hotel')return;
  const radius=kind==='meal'?90:180;
  const earliest=Math.max(0,at-radius);
  const latest=Math.min(at+radius,limit??1439);
  // Prefer a quarter-hour of slack when correcting a missed cutoff. A
  // tighter fit is still possible and is labelled as such by the timeline.
  const preferred=limit!=null&&at>limit?Math.max(earliest,limit-15):at;
  return {earliest,latest,preferred};
}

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
  const links=visitLinks(plan?.days[day],item,keepOrder,options.moveMeal);
  review.nearbyMeal=links.meal;
  notes.push(...links.notes);
  const prior=old||plan?.days.flatMap(d=>d.items).find(i=>i.id===item.id);
  // The user can also pick a service directly on the ride. Validate the
  // edited leg separately from a connection that might be missed later.
  if(options.service){
    const date=travelDay(plan?.schedule?.startDate,day);
    const query=old&&manualTrainSearch(old,date,options.service.after);
    const service=query&&sameRequest(query,options.service);
    if(!service||item.journey?.mode!=='train'||item.journey.from!==service.from||item.journey.to!==service.to||
       service.offer.dep!==start||clockMinutes(service.offer.arr)-at!==minutes){
      issues.push('日期、车站或时间已改变，请重新选择班次。');
    }else{
      review.service=service;
      notes.push((service.offer.train||service.offer.line)+' · '+service.offer.dep+'–'+service.offer.arr+'，按新班次检查后续安排。');
    }
  }
  const changed=!old||old.visitTime?.start!==start||old.visitTime?.minutes!==minutes||
    old.journey?.placeKey!==item.journey?.placeKey||old.journey?.mode!==item.journey?.mode||old.journey?.from!==item.journey?.from||old.journey?.to!==item.journey?.to;
  if(prior&&changed){
    if(prior.confirmedBooking)issues.push('这项已有预订，请先在预订中核实并解除确认。');
    else if(prior.timeLocked&&item.timeLocked)issues.push('如需改动，请先取消锁定时间。');
    else if(!review.service&&fixedReason(prior))notes.push('这项涉及固定时间。修改后请核实新班次和费用。');
  }
  if(old&&changed){
    const conflict=checkWindow({...old,body:item.body},at,minutes);
    if(conflict)issues.push(conflict.issue);
    const gate=ticketDeadline({...old,body:item.body});
    if(gate&&(at>=gate.at||gate.byEnd&&at+minutes>gate.at))
      issues.push('「'+item.title+'」原定 '+clockLabel(gate.at)+' 前完成进站准备。请调整停留时间，或核实后修改备注。');
  }
  const moving={...item,visitTime:{start,minutes}};
  const known=entries.filter(t=>t.id!==item.id&&timed(t)).map(t=>links.edits.get(t.id)||t).sort((a,b)=>begin(a)-begin(b));
  const unknown=entries.filter(t=>t.id!==item.id&&!timed(t));
  if(unknown.length)notes.push(unknown.map(t=>t.title).join('、')+' 缺少时间，需单独核对。');
  const byOrder=!!old&&timed(old)&&keepOrder;
  let split=known.filter(t=>begin(t)<(byOrder?begin(old!):at)).length;
  // An explicit insertion may defer ONE overlapping, flexible visit. Bind
  // it to the reviewed row, never to a replacement at the same position.
  if(options.insertBefore){
    const row=known[split-1];
    if(byOrder||!row||row.id!==options.insertBefore||finish(row)<=at||fixedReason(row)||
      !isVisit(row)||!isVisit(moving)||fixedReason(moving))issues.push('原来的安排已变化，请重新选择时段。');
    else {
      split--;
      notes.push('两站间预留 '+visitGap+' 分钟，实际路程待核。');
    }
  }
  const before=known.slice(0,split),after=known.slice(split);
  review.checked=known.length+1;
  if((!old||byOrder&&isVisit(old))&&moving.journey?.mode==='visit'&&old?.journey?.placeKey!==moving.journey.placeKey){
    review.crossings=transferChoices(moving,before.at(-1),after[0],options);
    if(review.crossings.some(c=>c.minutes!==0)){
      review.slot=walkingSlot(review.crossings,start,minutes);
      if(!review.slot)issues.push('请填入整分钟，并为活动留出停留时间。');
      else {
        const constraint=checkWindow(moving,clockMinutes(review.slot.start),review.slot.minutes);
        if(constraint)issues.push(constraint.issue);
      }
    }
  }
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
     (/乘车|上车|车站|巴士站|站台|车站口|打车|乗り場|乗場|のりば|候车|タクシー|taxi|platform/i.test(lastWalk.title)||
      (moving.journey.mode==='train'&&lastWalk.journey.to.trim()===moving.journey.from.trim()&&
       /(?:站|駅|\bstation)$/i.test(lastWalk.journey.to.trim())&&lastWalk.title.trim().endsWith(lastWalk.journey.to.trim())))){
    const preferred=boardingMargin(lastWalk,moving,true);
    const idle=at-finish(lastWalk)-preferred;
    if(idle<0&&moving.journey.mode==='train'&&at<begin(old!)&&
       lastWalk.journey.to.trim()&&lastWalk.journey.to.trim()===moving.journey.from.trim()){
      // A new departure must not reverse the trip to the station. Keep the
      // original boarding allowance, the whole walk, and all preceding stops.
      const reserved=Math.max(preferred,begin(old!)-finish(lastWalk));
      const minutes=lastWalk.visitTime!.minutes;
      const next=at-reserved-minutes;
      if(next>=0&&before.slice(0,-1).every(t=>finish(t)+boardingMargin(t,lastWalk)<=next)&&
         !checkWindow(lastWalk,next,minutes)){
        review.earlier={title:lastWalk.title,at:clockLabel(next),margin:reserved};
        if(options.earlierWalk)before[before.length-1]=shift(lastWalk,next,minutes);
      }
    }
    if(idle>=30){
      const later=begin(lastWalk)+idle;
      review.approach={title:lastWalk.title,at:clockLabel(later),margin:preferred,idle};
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
    }else if(gap<margin){
      if(blocking&&b.journey?.mode==='train')review.boardingGap=gap;
      notes.push('「'+b.title+'」前仅余 '+gap+' 分钟，建议留 '+margin+' 分钟。');
    }
  }
  before.forEach((row,k)=>{if(k)assess(before[k-1],row)});
  const last=before.at(-1);
  if(last)assess(last,moving,changed);
  let previous:TripItem=moving;
  let ripple=changed;
  for(const [idx,row] of after.entries()){
    const margin=row.id===options.insertBefore?visitGap:boardingMargin(previous,row);
    const earliest=finish(previous)+margin;
    if(!ripple||earliest<=begin(row)){
      if(ripple){review.spare=begin(row)-earliest;review.fixed=label(row)}
      assess(previous,row);
      ripple=false;previous=row;continue;
    }
    const fixed=fixedReason(row);
    let length=row.visitTime!.minutes;
    const next=after[idx+1];
    const conflict=!fixed&&checkWindow(row,earliest,length);
    if(conflict){
      if(conflict.shorten&&conflict.deadline){
        review.photo={title:row.title,minutes:conflict.shorten,deadline:conflict.deadline};
        if(options.keepPhotoWindow){
          length=conflict.shorten;
          notes.push('保留原参考拍摄时点和下山时间。出发前仍需确认实际通过时刻。');
        }else issues.push(conflict.issue);
      }else issues.push(conflict.issue);
    }
    const gate=!fixed&&ticketDeadline(row);
    if(gate&&(earliest>=gate.at||gate.byEnd&&earliest+length>gate.at)){
      const deadline=clockLabel(gate.at),left=gate.at-earliest;
      const canWait=gate.canTrim&&left>=gate.minimum&&next&&['train','bus'].includes(next.journey?.mode||'')&&begin(next)>gate.at;
      if(canWait)review.gate={title:row.title,deadline,minutes:left};
      if(canWait&&options.keepGateTime){
        length=left;
        notes.push('保留 '+deadline+' 进站准备时点和后续班次。');
      }else issues.push('「'+row.title+'」原定 '+deadline+' 前完成进站准备。'+(canWait?'可压缩等候时间或缩短前一项停留。':'请缩短前一项停留或另选班次。'));
    }
    // Only an explicit unbooked waiting period can absorb delay. Never
    // shorten a meal, a transport connection or a ticketed activity.
    const rest=/^(?:室内|原地|室内取暖与)?(?:休息|休整)(?:(?:与|并|和|、)(?:核对|确认|查验)(?:列车|车次|天气|时刻|路况)(?:时刻|运行)?)?$/.test(row.title);
    const buffer=/自由活动|机动时间|休整等候|寄存.*休息|等候入住|等待入住|留白|空档|缓冲时间/.test(row.title)&&
        !/列车|接驳|航班|候车|候机|餐|预约|最晚/.test(row.title);
    const floor=rest?30:15;
    const cutoff=rest&&row.body?.match(/(\d{1,2}[:：]\d{2})(?:之)?前(?:确认|核对|核实)/)?.[1];
    if(cutoff&&earliest>=clockMinutes(cutoff.replace('：',':').padStart(5,'0')))
      issues.push('「'+row.title+'」需要在 '+cutoff+' 前核对，调整后已来不及。');
    if(!fixed&&next&&length>floor&&!conflict&&(!row.journey||row.journey.mode==='visit')&&
        (buffer||rest)&&!/至少|最短|预约|购票|有票|不可缩短/.test(row.body||'')){
      const limit=Math.min(length,Math.max(floor,begin(next)-boardingMargin(row,next)-earliest));
      if(limit<length){
        review.wait=row.title;
        if(options.shortenWait)length=limit;
      }
    }
    if(fixed&&!review.transfer&&earliest<1440){
      const query=transferSearch(row,travelDay(plan?.schedule?.startDate,day),clockLabel(earliest));
      if(query){
        review.transfer=query;
        const choice=sameRequest(query,options.departure);
        if(choice){
          const {dep,arr,train,line}=choice.offer;
          review.change=choice;
          previous=shift(row,clockMinutes(dep),clockMinutes(arr)-clockMinutes(dep),margin);
          notes.push('改乘 '+(train||line||'参考班次')+'，'+dep+' 出发，'+arr+' 抵达。');
          continue;
        }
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
  // Preview the full transfer including intermediate steps. The spare gap
  // between adjacent rows alone cannot see a walk, lunch and boarding buffer.
  const source=plan?.days[day];
  if(source&&changed&&!issues.length){
    const detour=visitDetour(before.at(-1),moving,after[0]);
    if(detour)notes.unshift(detour);
    const items=[...before,moving,...after].map(t=>{
      const edit=shifts.find(v=>v.id===t.id);
      return edit?{...t,visitTime:{...t.visitTime!,start:edit.to,minutes:edit.minutes}}:t;
    });
    for(const [k,row] of items.entries()){
      const link=onward({...source,items},k);
      if(!link||link.slack>=10)continue;
      const next=items.find(t=>t.id===link.nextId);
      if(!next)continue;
      const note='「'+row.title+'」到「'+next.title+'」'+link.text+'。';
      const originalIndex=source.items.findIndex(t=>t.id===row.id);
      const prior=originalIndex>=0?onward(source,originalIndex):undefined;
      const worse=!prior||prior.nextId!==link.nextId||prior.slack>link.slack;
      (link.slack<0&&worse&&fixedReason(next)?issues:notes).push(note);
    }
  }
  // Check the actual projected arrival, including ripple shifts. An
  // existing unrelated problem cannot prevent editing another stop.
  for(const row of [moving,...known]){
    const move=shifts.find(s=>s.id===row.id);
    if(!move&&row!==moving)continue;
    const {kind,limit}=serviceAt(row);
    if(limit==null)continue;
    const arrive=move?clockMinutes(move.to):begin(row);
    const prior=entries.find(t=>t.id===row.id);
    if(arrive>limit&&(!prior||!timed(prior)||arrive>begin(prior))){
      review.serviceConflict=row.id;
      issues.push('「'+row.title+'」最晚 '+clockLabel(limit)+(kind==='meal'?' 用餐':' 入住')+'，按当前安排会晚 '+(arrive-limit)+' 分钟。');
    }
  }
  if(review.provisional?.length)notes.unshift(review.provisional.length+' 段公交按预计乘车时段顺延，班次待核实。');
  if(shifts.length)notes.push('路线、日历和手册会同步更新。交通报价与开放时间需重新核对。');
  return review;
}

export type TimeChoice={start:string;minutes:number;insertBefore?:string;shifts:DayReview['shifts']};

// The editor and conversational draft offer the same choices. Try the
// requested time first, then the closest gaps that leave every other row
// untouched. A gap is not evidence of travel time or opening hours.
export function dayChoices(plan:TripPlan,item:TripItem,day:number,start:string,minutes:number,keepOrder=true,options:ShiftOptions={}){
  const target=plan.days[day],at=clockMinutes(start),choices:TimeChoice[]=[];
  const prior=plan.days.flatMap(d=>d.items).find(t=>t.id===item.id);
  if(!target||!Number.isInteger(at)||!Number.isInteger(minutes)||minutes<1||at+minutes>=1440||
    prior&&fixedReason(prior)||fixedReason(item)||!isVisit(item)||options.service||options.departure)return choices;
  const rows=target.items.filter(t=>t.id!==item.id&&timed(t)).sort((a,b)=>begin(a)-begin(b));
  const push=(n:number,insertBefore?:string)=>{
    const time=clockLabel(n);
    if(choices.some(c=>c.start===time)||prior?.visitTime?.start===time&&prior.visitTime.minutes===minutes&&target.items.includes(prior))return;
    const review=reviewDay(plan,item,day,time,minutes,keepOrder,{...options,insertBefore});
    if(review.issues.length||n!==at&&review.shifts.length)return;
    const shifts=new Map(review.shifts.map(s=>[s.id,s]));
    if(rows.some(r=>{
      const shift=shifts.get(r.id);
      const from=shift?clockMinutes(shift.to):begin(r),to=shift?clockMinutes(shift.end):finish(r);
      return from<n+minutes&&to>n;
    }))return;
    choices.push({start:time,minutes,...insertBefore&&{insertBefore},shifts:review.shifts});
  };
  push(at);
  if(!choices.length&&(!prior||!keepOrder||!target.items.includes(prior))){
    const hit=rows.filter(r=>begin(r)<at&&finish(r)>at).at(-1);
    if(hit)push(at,hit.id);
  }
  if(choices.length&&!choices[0].shifts.length)return choices;
  const gaps:number[]=[];
  const service=serviceSlot(item,at);
  const preferred=service?.preferred??at;
  let free=service?.earliest??Math.min(at,9*60);
  for(let i=0;i<=rows.length;i++){
    const row=rows[i];
    const end=row?begin(row)-Math.max(visitGap,boardingMargin(item,row)):Math.min(1439,Math.max(at+minutes,21*60));
    const latest=Math.min(end-minutes,service?.latest??1439);
    if(free<=latest)gaps.push(Math.max(free,Math.min(preferred,latest)));
    if(row)free=Math.max(free,finish(row)+Math.max(visitGap,boardingMargin(row,item)));
  }
  for(const n of gaps.sort((a,b)=>Math.abs(a-preferred)-Math.abs(b-preferred)||b-a)){
    if(choices.length>=2)break;
    push(n);
  }
  return choices;
}

// The caller holds a revision-checked plan. Recompute from it rather than
// trusting an array of times supplied by the view.
export function rescheduleDay(plan:TripPlan,item:TripItem,day:number,start:string,minutes:number,explicitFare:boolean,keepOrder=true,options:ShiftOptions={}){
  const review=reviewDay(plan,item,day,start,minutes,keepOrder,options);
  if(review.issues.length)throw Error(review.issues.join(' '));
  const target=plan.days[day];
  if(!target)throw Error('请选择行程日期。');
  const refresh=plan.days.filter(d=>d===target||d.items.some(row=>row.id===item.id)).map(captureVisitAdvice);
  const {edits}=visitLinks(target,item,keepOrder,options.moveMeal);
  if(edits.size)target.items=target.items.map(row=>edits.get(row.id)||row);
  for(const shift of review.shifts){
    const row=target.items.find(t=>t.id===shift.id)!;
    row.visitTime={...row.visitTime!,start:shift.to,minutes:shift.minutes};
    if(row.journey)row.journey.end=shift.end;
    if(reference(row)||shift.prior!==shift.minutes)row.reviewTime=true;
    if(review.change?.id===row.id)applyChange(row,review.change);
    else invalidateService(row,true);
  }
  const old=target.items.find(t=>t.id===item.id);
  const changed=old?.visitTime?.start!==start||old.visitTime.minutes!==minutes;
  const next=changed&&reference(item)&&old?.body===item.body?{...item,reviewTime:true}:item;
  const slot=review.slot;
  scheduleEntry(plan,next,day,slot?.start||start,slot?.minutes??minutes,explicitFare);
  if(review.service){
    const moved=target.items.find(row=>row.id===item.id)!;
    const manual=explicitFare&&moved.journey?.personalFare;
    const keep=manual&&moved.journey!.fare;
    if(moved.map)moved.map=structuredClone(moved.map);
    applyChange(moved,review.service);
    if(manual){
      moved.journey!.personalFare=manual;
      moved.journey!.fare=keep||'';
      delete moved.journey!.priorFare;
    }
    delete target.routeCard;
  }
  for(const leg of review.crossings||[]){
    if(!slot||!leg.minutes)continue;
    scheduleEntry(plan,walkingLeg(leg),day,leg.direction==='arriveWalk'?start:slot.end,leg.minutes);
  }
  refresh.forEach(update=>update());
}
