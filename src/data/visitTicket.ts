import type {TripItem} from './tripPlan';
import type {StudioResult,QuotedExpense} from './travelStudio';
import {clockMinutes} from './travelTime';

const key=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s・]/g,'');

// A price researched after the reader took the first draft need not have
// appeared in the draft's empty fare field. Anchor it to the same venue,
// day and public tariff instead of trusting a similarly named activity.
function followsVenue(result:StudioResult,id:string,binding:string,source:string){
  if(!result.planning||!id||!/^https:\/\/[^/]+\//i.test(source))return false;
  const places=result.shape.places.filter(p=>p[0]===id);
  if(places.length!==1)return false;
  const [,name,area,,,ids,local]=places[0];
  if(key(local||name)+'|'+key(area||result.shape.area)!==binding)return false;
  const profile=result.shape.profiles.find(p=>p.id===id);
  const refs=new Set([ids,profile?.sources||''].join(',').split(',').map(s=>s.trim()).filter(Boolean));
  return result.shape.sources.some(([ref,,url])=>refs.has(ref)&&url===source);
}

// Only reuse a tariff when the quote itself states a duration, the visit and
// source are unchanged and no timed-entry condition would have to be guessed.
export function visitTicket(item:TripItem,day:string,i:number,result?:StudioResult){
  const j=item.journey;
  if(!result||!day||!item.visitTime||!j||j.mode!=='visit'||j.original||j.turn!==result.requestId||
     !j.placeKey||!j.to||j.personalFare||j.priorFare||j.customTitle||j.customDetail||item.confirmedBooking)return;
  const events=result.shape.days[i]?.events;
  const matches=result.budget?.prices.filter(p=>{
    if(p.i!==i||p.day!==day||p.category!=='ticket'||p.k<0||!p.source||p.unit!=='person'||p.low!==p.high||p.low<=0)return false;
    const e=events?.[p.k];
    return e?.[2]==='visit'&&e[3]===item.title&&e[4]===j.from&&e[5]===j.to&&e[6]===item.body&&e[10]===j.fare&&
      (j.fare?j.sources.some(r=>r[2]===p.source):
        !j.priorVenues?.length&&followsVenue(result,e[7],j.placeKey!,p.source));
  });
  if(matches?.length!==1)return;
  const rate=matches[0];
  const event=events![rate.k];
  const {start,minutes:duration}=item.visitTime;
  if(!Number.isInteger(duration)||duration<1||clockMinutes(start)+duration>=1440)return;
  let terms=(rate.note+' '+j.fare).normalize('NFKC');
  const issue='原报价 '+rate.currency+' '+rate.low.toLocaleString('en-US')+' / 每人，调整后需重新核对适用时段。';
  // The previous visit window and opening hours are not timed-entry
  // restrictions. Only strip these exact annotations for a shorter stay
  // completely inside that window. A second time or condition still blocks.
  if(!j.fare){
    if(start!==event[0]||duration>clockMinutes(event[1])-clockMinutes(start))return {issue,source:rate.source};
    const slot='拟'+event[0]+'至'+event[1];
    terms=terms.replace(slot,'').replace(/营业\d{1,2}:\d{2}至\d{1,2}:\d{2}(?:、最后受理\d{1,2}:\d{2})?/u,'');
  }
  if(/(?:\d{1,2}:\d{2}|指定|预约|限时段|入场时段|分时|提前|开场|上午|下午|早场|夜场|按时|每小时|计时|延长费|特价|优惠|折扣|套票|回数券|儿童|小孩|团体|貸切)/u.test(terms))return {issue,source:rate.source};
  const limits=new Set([...terms.matchAll(/(?:^|[^\d.])(\d{1,3})\s*(小时|分钟|時間|分)\s*(?:票|券|以内|内限|まで|限度|上限|[\d,]+\s*(?:日元|円))/gu)]
    .map(m=>Number(m[1])*(/分/.test(m[2])?1:60)));
  const [cap]=limits;
  if(limits.size!==1||cap<=0||cap>=1440)return {issue,source:rate.source};
  if(duration>cap)return {source:rate.source,issue:'停留 '+duration+' 分钟超过原票 '+cap+' 分钟的适用时长，需重新核价。'};
  const price:QuotedExpense={...rate,key:'valid-'+item.id,
    note:'按原来源的 '+cap+' 分钟票试算，现停留 '+duration+' 分钟。出行前请复核营业时间和票价。'};
  return {price};
}
