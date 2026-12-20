import type {TripItem} from './tripPlan';
import type {StudioResult,QuotedExpense} from './travelStudio';

// Only reuse a tariff when the quote itself states a duration, the visit and
// source are unchanged and no timed-entry condition would have to be guessed.
export function visitTicket(item:TripItem,day:string,i:number,result?:StudioResult){
  const j=item.journey;
  if(!result||!day||!item.visitTime||!j||j.mode!=='visit'||j.original||j.turn!==result.requestId||
     !j.placeKey||!j.to||!j.fare||j.personalFare||item.confirmedBooking)return;
  const events=result.shape.days[i]?.events;
  const matches=result.budget?.prices.filter(p=>{
    if(p.i!==i||p.day!==day||p.category!=='ticket'||p.k<0||!p.source||p.unit!=='person'||p.low!==p.high||p.low<=0)return false;
    const e=events?.[p.k];
    return e?.[2]==='visit'&&e[3]===item.title&&e[4]===j.from&&e[5]===j.to&&e[6]===item.body&&e[10]===j.fare&&
      j.sources.some(r=>r[2]===p.source);
  });
  if(matches?.length!==1)return;
  const rate=matches[0];
  const terms=(rate.note+' '+j.fare).normalize('NFKC');
  if(/(?:\d{1,2}:\d{2}|指定|预约|限时段|入场时段|分时|提前|开场|上午|下午|早场|夜场|按时|每小时|计时|延长费|特价|优惠|折扣|套票)/u.test(terms))return;
  const limits=new Set([...terms.matchAll(/(?:^|[^\d.])(\d{1,3})\s*(小时|分钟|時間|分)\s*(?:票|券|以内|内限|まで|限度|上限|[\d,]+\s*(?:日元|円))/gu)]
    .map(m=>Number(m[1])*(/分/.test(m[2])?1:60)));
  const [cap]=limits;
  if(limits.size!==1||cap<=0||cap>=1440)return;
  const duration=item.visitTime.minutes;
  if(duration>cap)return {issue:'停留 '+duration+' 分钟超过原票 '+cap+' 分钟的适用时长，需重新核价。'};
  const price:QuotedExpense={...rate,key:'valid-'+item.id,
    note:'按原来源的 '+cap+' 分钟票试算，现停留 '+duration+' 分钟。出行前请复核营业时间和票价。'};
  return {price};
}
