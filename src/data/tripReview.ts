import {clockMinutes,travelDay} from './travelTime';
import {checkedService} from './studioBudget';
import {rideConflict} from './studioSchedule';
import type {TripPlan} from './tripPlan';
import type {JourneyRow,StudioResult,TravelIssue} from './travelStudio';

// A replacement may have dropped the old price/route index. Only recover
// that link for a unique journey in this turn on this date and direction.
function adoptedItem(result:StudioResult,plan:TripPlan,i:number,k:number){
  const rows=result.shape.days[i]?.events,row=rows?.[k];
  if(!row||!plan.schedule?.startDate||plan.schedule.startDate!==result.shape.start)return;
  const sameLeg=(e:JourneyRow)=>e[2]===row[2]&&e[4]===row[4]&&e[5]===row[5];
  const items=plan.days[i]?.items.filter(({journey:j})=>j&&j.turn===result.requestId&&
    j.mode===row[2]&&j.from===row[4]&&j.to===row[5])??[];
  const exact=items.filter(x=>x.journey?.original?.[0]===i&&x.journey.original[1]===k);
  if(exact.length===1)return exact[0];
  if(items.length===1&&!items[0].journey?.original&&rows.filter(sameLeg).length===1)return items[0];
}

// A confirmed replacement supersedes the draft's timing, but never a
// service-calendar restriction, a ticket condition, or the need for a backup.
function liveRideIssue(issue:TravelIssue,result:StudioResult,plan:TripPlan){
  const i=issue.day-1,rows=result.shape.days[i]?.events;
  const date=travelDay(plan.schedule?.startDate,i);
  if(!date||!rows?.length)return issue;
  const keys=issue.kind==='fallback'||issue.kind==='connect'
    ?rows.flatMap(([start,end,mode,title],k)=>mode==='train'&&(issue.kind==='fallback'
      ?issue.why==='「'+title+'」缺错过后的走法。'
      :issue.why.startsWith('「'+title+'」'+start+'–'+end+' 未匹配同日起讫班次。'))?[k]:[])
    :(result.ground?.rail||[]).filter(r=>r.i===i&&r.checkedRoute&&r.forDay===date&&
      r.serviceDay!=='unlisted'&&issue.why.startsWith(r.train+' 参考班次 '+r.dep+'→'+r.arr+'，')).map(r=>r.k);
  const k=keys[0],row=rows[k];
  if(keys.length!==1||row?.[2]!=='train')return issue;
  const item=adoptedItem(result,plan,i,k);
  if(!item?.journey?.chosenService||!item.visitTime)return issue;
  const offer=checkedService(item,i,plan,result)?.selected;
  if(!offer?.url||item.journey.end!==offer.arr||offer.dep!==item.visitTime.start||
    clockMinutes(offer.arr)-clockMinutes(offer.dep)!==item.visitTime.minutes)return issue;
  const day=plan.days[i],leg=row[4]+' → '+row[5];
  if(issue.kind!=='fallback'){
    const conflict=rideConflict(day,item,offer);
    if(!conflict)return;
    return {...issue,id:item.id,why:leg+' 已改为 '+offer.dep+'–'+offer.arr+'，'+conflict+'。请核对相邻安排。'};
  }
  // A later train is only a lead. Check it against the current neighbours,
  // and never bill it, select it or call an incompatible option a backup.
  const refs=result.ground?.connections?.filter(c=>c.i===i&&c.k===k&&c.day===date&&
    c.before?.[0]===row[0]&&c.before[1]===row[1]);
  const options=refs?.length===1?refs[0].options.filter(v=>v.url&&!v.change&&
    clockMinutes(v.dep)>clockMinutes(offer.dep)&&clockMinutes(v.arr)>clockMinutes(v.dep))
    .sort((a,b)=>a.dep.localeCompare(b.dep)):[];
  const next=options.find(v=>!rideConflict(day,item,v))??options[0];
  if(!next){
    const why=item.journey.backup==='后续班次待查'
      ?leg+'，若错过 '+offer.dep+'，还需确认替代班次。':issue.why;
    return {...issue,id:item.id,why};
  }
  const conflict=rideConflict(day,item,next);
  const after=day.items[day.items.indexOf(item)+1];
  const start=after?.visitTime?.start;
  const impact=conflict&&start&&start<next.arr?'赶不上 '+start+' 开始的「'+after.title+'」，需重排。':
    conflict?conflict+'，请重新核对后续安排。':'请核对运行和票务条件后再改乘。';
  const why=leg+'，若错过 '+offer.dep+'，同日另查到 '+next.dep+'–'+next.arr+'。'+impact;
  return {...issue,id:item.id,why};
}

export function activeReview(plan:TripPlan,result?:StudioResult){
  if(!result)return [];
  const list:(TravelIssue&{id?:string})[]=[];
  for(const issue of remainingReview(result,plan)){
    const current=['fallback','connect','rail','arrival'].includes(issue.kind)
      ?liveRideIssue(issue,result,plan):issue;
    if(!current||('id' in current&&list.some(v=>v.day===current.day&&v.id===current.id&&v.why===current.why)))continue;
    if(issue.kind==='fallback'&&current.why===issue.why&&/^「[^」]+」缺错过后的走法。$/.test(issue.why)){
      list.push({...current,why:issue.why.replace('缺错过后的走法。','还需确认误车后的替代路线。')});
    }else list.push(current);
  }
  return list;
}

export const passageAt=(detail:string)=>detail.match(/(\d{1,2}[:：]\d\d)\s*(?:经过|通过|过)[\p{Script=Han}々ヶ]{0,9}(?:铁路桥|鉄道橋|景观段|景觀段|桥梁|橋梁|大桥|拱桥|铁桥|鉄橋)/u);

// Earlier agents audited the whole reply (including the backup) for words
// such as "cancelled". Re-evaluate only the ambiguous low-level messages.
// Keep the original review, including its history, in the source record.
export function remainingReview(result?:StudioResult,plan?:TripPlan){
  if(!result?.review)return [];
  return result.review.left.filter(issue=>{
    const events=result.shape.days[issue.day-1]?.events;
    if(!events?.length)return true;
    if(issue.kind==='holiday'&&!issue.why.startsWith('「')){
      const trips=events.filter(e=>e[2]==='bus');
      const rule=/(?:周日|日曜|节假日|祝日|周末|土日)/u;
      const closed=/停运|休運|運休|运休|不运行|停驶|仅工作日/u;
      if(trips.some(e=>closed.test(e[6])||rule.test(e[11])&&closed.test(e[11])))return true;
      return !trips.some(e=>rule.test(e[6])&&/运营|运行|开行/.test(e[6])&&closed.test(e[11]));
    }
    if(issue.kind!=='passage'||issue.level>4||!issue.why.includes('缺实拍参考时刻'))return true;
    const matches=events.filter(e=>issue.why.startsWith('「'+e[3]+'」'));
    if(matches.length!==1)return true;
    const item=plan&&adoptedItem(result,plan,issue.day-1,events.indexOf(matches[0]));
    if(plan&&(!item?.visitTime||item.journey?.mode!=='visit'))return true;
    const start=item?.visitTime?.start??matches[0][0];
    const end=item?.visitTime?clockMinutes(start)+item.visitTime.minutes:clockMinutes(matches[0][1]);
    const detail=item?.body??matches[0][6];
    if(/(?:本|此)段不拍(?:摄)?(?:列车|火车)/u.test(detail)&&!/架机|过桥/.test(detail))return false;
    const time=passageAt(detail);
    if(!time||/不拍|取消|作废|不采用|放弃/u.test(detail))return true;
    const at=clockMinutes(time[1].replace('：',':').padStart(5,'0'));
    return !(at>=clockMinutes(start)+15&&at<end);
  });
}
