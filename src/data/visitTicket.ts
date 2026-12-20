import type {TripItem} from './tripPlan';
import type {StudioResult,QuotedExpense} from './travelStudio';
import {clockMinutes,clockLabel} from './travelTime';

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

const ticketCaps=(terms:string)=>new Set([...terms.normalize('NFKC').matchAll(/(?:^|[^\d.])(\d{1,3})\s*(小时|分钟|時間|分)\s*(?:票|券|以内|内限|まで|限度|上限|[\d,]+\s*(?:日元|円))/gu)]
  .map(m=>Number(m[1])*(/分/.test(m[2])?1:60)));

function totalVisit(item:TripItem,siblings:TripItem[],included?:TripItem[]){
  const j=item.journey,time=item.visitTime;
  if(!time||!j)return 0;
  let minutes=time.minutes;
  const start=clockMinutes(time.start);
  if(!j.to||!siblings.includes(item))return minutes;
  for(const next of siblings.slice(siblings.indexOf(item)+1)){
    const visit=next.journey,t=next.visitTime;
    if(!t||visit?.mode!=='visit'||visit.personalFare||clockMinutes(t.start)!==start+minutes||key(j.to)!==key(visit.to)||
      j.placeKey&&visit.placeKey&&j.placeKey!==visit.placeKey||!/休息|休憩|馆内|场内|園内|园内|館内|更衣|同票/.test(next.title)||
      /离馆|另购|另付|出馆|馆外|场外|另计|再次入/.test(next.title+next.body)||/\d/.test(visit.fare))break;
    included?.push(next);
    minutes+=t.minutes;
  }
  return minutes;
}

// The fare and the two generated descriptions must move together. Keep the
// original Agent response intact. An edited paragraph, even in an old note
// without a customDetail flag, never qualifies for phrasing changes.
function admissionText(group:TripItem[],result:StudioResult,quote:QuotedExpense,end:string,term:string,summary:string){
  const originals=result.shape.days[quote.i]?.events||[];
  const remarks=new Map<string,string>();
  for(const [index,row] of group.entries()){
    const j=row.journey;
    if(!j||j.turn!==result.requestId||j.customDetail||j.customTitle||j.personalFare||row.confirmedBooking)continue;
    if(!originals.some(e=>e[2]==='visit'&&e[3]===row.title&&e[5]===j.to&&e[6]===row.body))continue;
    // Replace only an explicit ticket choice. Retain unrelated instructions,
    // opening times, meal information and qualifications from the source.
    const pieces=row.body.match(/[^。；;！？\n]+[。；;！？\n]?/gu)||[];
    const keep=pieces.filter(part=>!/(使用|购买|选用|选择|改用|按|建议买|需买|持).{0,12}(一日|全天|全日|1日|\d+\s*小时)(券|票)/u.test(part));
    if(keep.length===pieces.length)continue;
    const basis=index===0?summary:'与前一项共用'+(/^[0-9]/.test(term)?' ':'')+term+'，计划 '+end+' 前离馆。';
    remarks.set(row.id,basis+keep.join('').trim());
  }
  return remarks;
}

// Backstop for older quotes and edits to the *next* block. Never promote a
// more expensive pass from an unpriced suggestion or an unrelated facility.
export function continuousTicket(item:TripItem,siblings:TripItem[],q:QuotedExpense,result?:StudioResult){
  const j=item.journey;
  if(!result||!j||j.mode!=='visit'||q.unit!=='person'||!q.source||q.low!==q.high||q.low<=0)return;
  const caps=ticketCaps(q.note),[limit]=caps;
  const group=[item];
  const minutes=totalVisit(item,siblings,group);
  if(caps.size!==1||!limit||!item.visitTime||minutes<item.visitTime.minutes)return;
  const short=minutes<=limit;
  if(short&&group.length===1&&!/(?:一日|全天|全日)(?:票|券)/.test(j.fare))return;
  const until=clockMinutes(item.visitTime.start)+minutes;
  if(!Number.isFinite(until)||until>=1440)return;
  const end=clockLabel(until);
  if(/(?:选择|改用|计入|采用|按)(?:一般|普通|成人|大人|的)*\s*(?:全天|一日|全日|1日)(?:票|券)/.test(q.note))return;
  const issue=short?undefined:'连续在馆 '+minutes+' 分钟超过原票 '+limit+' 分钟的适用时长，需重新核价。';
  if(q.currency!=='JPY'||item.confirmedBooking||!j.to||j.personalFare||j.priorFare||j.customTitle||j.customDetail||
    !/成人|大人/.test(q.note)||/优惠|折扣|会员|指定时段|儿童票|限时特价/.test(q.note))return {issue};
  const prices=(s:string)=>[...s.normalize('NFKC').replace(/\s/g,'').replace(/(\d),(?=\d{3}(?!\d))/g,'$1')
    .matchAll(/(?:成人|大人)(?:一日|全天|全日|1日)(?:票|券)?(?:JPY|¥)?(\d{1,7})(?!\d|[.:]\d)/gi)];
  const listed=prices(j.fare);
  const candidates=result.shape.places?.filter(p=>[p[1],p[6]].some(n=>n&&key(n)===key(j.to)));
  if(listed.length!==1||candidates?.length!==1||!/日元|円|JPY|¥|￥/.test(j.fare))return {issue};
  const full=Number(listed[0][1]);
  const profile=result.shape.profiles?.find(p=>p.id===candidates[0][0]);
  const cites=result.shape.sources.some(([ref,,url])=>url===q.source&&profile?.sources.split(',').includes(ref));
  const amounts=new Set(prices(profile?.fee||'').map(m=>Number(m[1])));
  if(!cites||full<=q.low||amounts.size!==1||!amounts.has(full))return {issue};
  const term=short?(limit%60===0?limit/60+' 小时':limit+' 分钟')+'票':'成人一日券';
  const note=item.visitTime.start+'–'+end+' 在馆共 '+minutes+' 分钟，'+(short?'':'超过 '+limit+' 分钟，')+
    (short?'按 ':'按')+term+'试算。'+(short?'请在时限内离馆，超时需再核价。':'');
  const remarks=admissionText(group,result,q,end,term,note);
  const amount=short?q.low:full;
  return {price:{...q,low:amount,high:amount,note},remarks};
}

// Only reuse a tariff when the quote itself states a duration, the visit and
// source are unchanged and no timed-entry condition would have to be guessed.
export function visitTicket(item:TripItem,day:string,i:number,result?:StudioResult,siblings:TripItem[]=[]){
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
  const {start}=item.visitTime,duration=totalVisit(item,siblings);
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
  const limits=ticketCaps(terms);
  const [cap]=limits;
  if(limits.size!==1||cap<=0||cap>=1440)return {issue,source:rate.source};
  if(duration>cap)return {source:rate.source,issue:'停留 '+duration+' 分钟超过原票 '+cap+' 分钟的适用时长，需重新核价。'};
  const price:QuotedExpense={...rate,key:'valid-'+item.id,
    note:'按原来源的 '+cap+' 分钟票试算，现停留 '+duration+' 分钟。出行前请复核营业时间和票价。'};
  return {price};
}
