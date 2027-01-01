import {reviewCitations,itemCitations} from './reviewCitations';
import {currentReminder} from './tripReminders';
import {currentVenues} from './venueUpdate';
import type {KnowledgeNote} from './knowledgeNotes';
import type {TripItem} from './tripPlan';
import {arrivalLabel,pendingArrival} from './travelTime';
import {tripPhotos,itineraryRemark,mapCardFacts,clockMinutes,modeName,travelDay,daySubject,sharedPlaces,planResult,type StudioPlace,type TravelPhotoRef} from './travelStudio';
import {budgetFor,expenseMatches,checkedService,expenseType,money,priceBasis} from './studioBudget';
import {onward} from './studioConnections';
import {dailyExpense} from './dailyCosts';
import {betweenVisits,directions,legNotice,transferDirections} from './maps/studioRoute';
import {publicImageLink} from './outcomePictures';
import {withCatalogPhotos} from './tripBundledPhotos';
import {visiblePlacePhotos} from './maps/placeMedia';

// A projection, never a second editable itinerary. Daily board and room charges
// get one row each. A train quote is bound to its dated service, not its title.
export function tripRows(note:KnowledgeNote,result=note.studio&&planResult(note.studio),portrait?:(place:StudioPlace)=>TravelPhotoRef|undefined){
  const {projectTripPlan:plan,studio}=note;
  const repairs=reviewCitations(result);
  const ledger=budgetFor(plan,result);
  const venues=studio?currentVenues(plan,sharedPlaces(studio,plan)):[];
  // Before a trip exists, a list of suggestions is not the author's album.
  // Keep the HTML, its cover and offline photo requests on the same selection.
  const selected=studio?.kind==='travel'&&!plan?.days.some(day=>day.items.length)
    ?venues.filter(p=>studio.favorites.includes(p.key)):venues;
  const places=selected.map(p=>{
    const place=withCatalogPhotos(p),photos=visiblePlacePhotos(place);
    const extra=!p.profile.photos.length&&!photos.length&&portrait?.(place);
    if(extra)return {...place,profile:{...place.profile,photos:[extra]}};
    return photos===place.profile.photos?place:{...place,profile:{...place.profile,photos}};
  });
  const rows=(plan?.days||[]).flatMap((day,i)=>{
    const date=travelDay(plan?.schedule?.startDate,i),tip=currentReminder(day,i,result);
    const events=day.items.map((item,k)=>{
      const {journey:j,visitTime:t}=item,prev=day.items[k-1];
      const position=places.find(place=>place.key===j?.placeKey);
      const photo=tripPhotos(position,item)[0];
      const match=checkedService(item,i,plan,result),service=match?.selected;
      const connection=onward(day,k,match?.options);
      const gap=t&&prev?.visitTime&&!pendingArrival(prev)?clockMinutes(t.start)-clockMinutes(prev.visitTime.start)-prev.visitTime.minutes:undefined;
      const matches=expenseMatches(item,i,result);
      const price=ledger.prices.find(matches),pending=ledger.missing.find(matches),missing=!!pending;
      const {citations,caution}=itemCitations(item,i,result,repairs);
      const sources=citations.map(x=>x[2]).filter(publicImageLink);
      const ref=service?.url||sources[0]||'';
      return {i,k,date,photo,title:daySubject(day.title,date),item,time:t?.start,end:arrivalLabel(item),
        type:j&&modeName[j.mode],name:item.title,from:j?.from,to:j?.to,body:ledger.remarks.get(item.id)??itineraryRemark(item),price,missing,pending,
        basis:service?.timetable||(service?.operator?'运营方班次':service?'同日参考':j?.basis==='dated'?'有日期出处':j?.basis==='reference'?'参考':'建议'),
        fare:price?money(price)+' / '+priceBasis[price.unit]:pending?.lead?.includes('超过原票')?pending.lead:j?.fare,backup:j?.backup,sources,ref,citations,caution,service,connection,gap,transfer:legNotice(item,prev)?.text,
        stay:day.advice?.base,food:day.advice?.food,tip,map:directions(item),approach:betweenVisits(prev,item),changes:transferDirections(item),position};
    });
    return events;
  });
  return {rows,ledger,places};
}
export type TripTable=ReturnType<typeof tripRows>;
export type TripRow=TripTable['rows'][number];
export function byItem(report:TripTable){
  return new Map<TripItem,TripRow>(report.rows.map(row=>[row.item,row]));
}
const csvRow=(row:(string|number|undefined)[])=>row.map(v=>{
  const s=String(v??'');
  // Excel can treat text with a formula prefix as executable, even after whitespace.
  return '"'+(typeof v==='string'&&/^\s*[=@+\-]/.test(s)?"'":'')+s.replace(/"/g,'""')+'"';
}).join(',');
export function csvTravel(report:TripTable){
  const lines=[csvRow(['日期','天','当天安排','开始','结束','类型','项目','出发','到达','做法','依据','费用说明','备选','来源','住宿',
    '餐饮','车次或线路','出发站台','到达站台','时长（分钟）','与上项间隔（分钟）','衔接','币种','单位','下限','上限','计价依据','票价链接','地图或路线','时刻表或原页','地点地址','实景来源','提醒','到下一程（分钟）','途中安排（分钟）','建议预留（分钟）','衔接余量（分钟）','改乘影响','备选时刻原页'])];
  for(const r of report.rows){
    const v=r.service,p=r.price;
    const facts=r.position&&mapCardFacts(r.position);
    const reference=facts?.position&&r.body.includes(facts.position.text)?facts.position.url:undefined;
    lines.push(csvRow([r.date,r.i+1,r.title,r.time,r.end,r.type,r.name,r.from,r.to,[r.body,r.item.travelerNote&&'我的备注 · '+r.item.travelerNote,r.caution,r.item.reviewAddress&&'地址已更新，请核对步行时间和营业时段'].filter(Boolean).join(' '),r.basis,r.fare,r.backup,(reference?[...new Set([...r.sources,reference])]:r.sources).join('\n'),
      r.stay,r.food,v?.train||v?.line,v?.platform,v?.out,pendingArrival(r.item)?undefined:r.item.visitTime?.minutes,r.gap,r.transfer,p?.currency,p&&priceBasis[p.unit],
      p?.low,p?.high,r.missing?(r.pending?.lead?'待询价 · '+r.pending.lead:'待询价'):p?.note,p?.source||r.pending?.leadUrl,[r.approach,r.changes?.map(p=>p.url).join('\n')||r.map].filter(Boolean).join('\n'),r.ref,facts?.address??r.position?.profile.address,r.photo?.page,r.tip,
      r.connection?.interval,r.connection?.work,r.connection?.margin,r.connection?.slack,r.connection?.backup,r.connection?.alternate?.url]));
  }
  for(const p of [...report.ledger.prices,...report.ledger.missing]){
    if(!dailyExpense(p))continue;
    const known=report.ledger.prices.find(q=>q===p);
    lines.push(csvRow([p.day,p.i+1,'按日费用','','',expenseType[p.category],p.label,...Array(15).fill(''),known?.currency,known&&priceBasis[known.unit],
      known?.low,known?.high,known?.note||(p.lead?'待询价 · '+p.lead:'待询价'),known?known.source:p.leadUrl,...Array(11).fill('')]));
  }
  return '\uFEFF'+lines.join('\r\n');
}
