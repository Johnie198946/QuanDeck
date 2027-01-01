import type {Studio,StudioPlace,StudioTurn} from './travelStudio';
import type {TripItem,TripPlan} from './tripPlan';
import {clockMinutes,timeWindow,travelDay} from './travelTime';
import {sameTripOwner} from './tripContinuity';
import {publicImageLink} from './publicImageLink';
import {travelMapsUrl} from './travelRoute';
import {hashText} from './contentHash';

export type Service='food'|'stay'|'transport';
export const serviceNames={transport:'交通',stay:'住宿',food:'餐饮'};
const dining=/餐|食堂|美食|小吃|料理|咖啡|甜品|甜点|面馆|面包店|茶室|茶馆|茶楼|面家|菜馆|食事処|酒吧|用膳|午饭|晚饭|レストラン|喫茶|カフェ|restaurant|dining|food|coffee|bakery|dessert|caf[eé]|bistro/i;
const lodging=/酒店|住宿|宾馆|旅馆|旅店|旅舍|客栈|旅館|民宿|度假村|飯店|飯宿|ホテル|hotel|hostel|lodging|ryokan|resort|guest\s*house/i;
const generic=/^(?:当地|附近|自由|自行|安排|享用|简单|解决|前往|预留|办理|回到|返回|到达|入住|酒店内|酒店|饭店|旅馆|周边|在|可选|待定|午间|晚间|含|第[一二三四五六七八九十\d]+天|[\s·:：])*(?:早午餐|早餐|早饭|午餐|午饭|用餐|餐饮|吃饭|晚餐|晚饭|下午茶|夜宵|午休|简餐|餐厅|餐馆|酒店|住宿|入住|旅馆|住宿区|住处|hotel|breakfast|lunch|dinner)(?:及休息|和休息|时间|自理|待选|待定|待确认|安排|附近|休息|区|[（(].*[)）])?$/i;

export const isRetailVenue=(kind:string)=>/^(?:礼品店|纪念品店|伴手礼|百货商店|购物中心|商场|购物|gift|souvenir|mall)$/i.test(kind.trim());

export function venueCategory(kind:string,title:string):'food'|'stay'|undefined{
  if(dining.test(kind))return 'food';
  if(lodging.test(kind))return 'stay';
  // A shop can be named after its hotel or a product, and a public building
  // can be called a guest house. Neither implies a room or a meal.
  if(isRetailVenue(kind)||
    /^(?:建筑|历史建筑|古建筑)$/.test(kind)&&/迎[宾賓][馆館]/.test(title))return;
  if(/车站|巴士|地铁|商场|景区|购物|景点|寺庙|机场/.test(kind))return;
  if(dining.test(title))return 'food';
  if(lodging.test(title))return 'stay';
}
// Keep old trips usable even if the planner only classified the visit. Never
// turn a transfer, a named attraction or an unbound meal into a merchant.
export function diningActivity(title:string){
  return /早茶|下午茶|茶点|夜宵|早午饭|(?:品尝|吃|喝|享用|选购|挑选).{0,20}(?:茶|面|点心|糕点|菓子|洋食|定食|小食|甜食|烤肉|寿司|火锅|披萨|汉堡|盖饭)/u.test(title);
}
function boundMeal(p:StudioPlace,item:TripItem){
  return !p.kind.trim()&&item.journey?.mode==='visit'&&item.journey.placeKey===p.key&&
    (item.category==='food'||item.category==='activity'&&diningActivity(item.title));
}
export function placeService(p:StudioPlace,plan?:TripPlan,item?:TripItem){
  if(generic.test(p.name.trim())||/^(?:待定|未定|待选|自选|附近|可选)[的\s]*(?:餐厅|住宿|酒店|餐馆|住处)/.test(p.name))return;
  return venueCategory(p.kind,p.name)??((item?boundMeal(p,item):plan?.days.some(d=>d.items.some(t=>boundMeal(p,t))))?'food':undefined);
}
export function currentRecommendation(studio:Studio,t:StudioTurn){
  return !t.dismissed&&!t.workspace&&!t.reference&&!t.work&&(!t.channel||t.channel==='travel')&&sameTripOwner(studio,t)&&
    (t.tripDestination?studio.trip?.destination===t.tripDestination:(t.basedOnBrief??0)===(studio.briefRevision??0));
}
export function inRound(p:StudioPlace,turn:string){
  return p.turn===turn||!!p.rounds?.includes(turn)||p.earlierIdea?.turn===turn;
}
export function recommendedPlaces(studio:Studio,places:StudioPlace[]){
  const turns=studio.turns.filter(t=>{
    const shape=(t.result??t.candidates)?.shape;
    return shape?.places.length&&currentRecommendation(studio,t)&&(t.mode==='ideas'||
      t.mode==='explore'&&!t.question.startsWith('只为这些地点补实景')||
      t.mode==='consult'&&!shape.days.length&&!shape.legs.length&&!t.bookingFor);
  });
  const ids=new Set(turns.map(t=>t.id));
  const all=places.filter(p=>ids.has(p.turn)||p.rounds?.some(r=>ids.has(r))||p.earlierIdea&&ids.has(p.earlierIdea.turn));
  const latest=turns.at(-1);
  return {all,latest,batch:latest?all.filter(p=>inRound(p,latest.id)):[]};
}

// Keep only a fingerprint of the public timing/stop context. Filling Monday's
// lunch need not invalidate Wednesday's advice, but a moved train that day does.
function timingKey(plan:TripPlan,day:number){
  const d=plan.days[day];
  return d&&hashText(JSON.stringify([d.id,d.title,d.advice?.base,plan.schedule?.startDate,
    d.items.map(t=>[t.id,t.title,t.category,t.visitTime,t.timeLocked,t.confirmedBooking,
      t.journey?.mode,t.journey?.from,t.journey?.to,t.journey?.placeKey])]));
}
export function recommendationDays(plan?:TripPlan){
  return plan?.days.map((_,i)=>timingKey(plan,i));
}
// Never preselect after a date change, new plan or another trip.
export function placeFit(p:StudioPlace,s:Studio,plan?:TripPlan){
  const fit=p.profile.fit;
  const t=s.turns.find(t=>t.id===(p.fitTurn??p.turn));
  if(!t||!currentRecommendation(s,t))return;
  const category=placeService(p,plan);
  const target=t.bookingFor?.category===category?t.bookingFor:undefined;
  if(!fit&&!target?.item)return;
  const reason=fit?.reason??'按所选时段推荐';
  const day=target?.item?target.day:fit?.day&&fit.day>0&&Number.isInteger(fit.day)&&plan?.days[fit.day-1]?fit.day-1:undefined;
  const changed=t.basedOnPlan!==undefined&&t.basedOnPlan!==(plan?.revision??0);
  if((t.basedOnBrief??0)!==(s.briefRevision??0)||changed&&(!plan||day===undefined||
    !t.recommendationDays?.[day]||t.recommendationDays[day]!==timingKey(plan,day)||
    category==='stay'&&t.recommendationDays[day+1]!==timingKey(plan,day+1)))
    return {reason,label:'原推荐 · 时段待核',stale:true};
  const items=day===undefined?[]:plan?.days[day]?.items??[];
  const candidates=items.filter(item=>{
    if(item.timeLocked||item.confirmedBooking)return false;
    if(target?.item?item.id!==target.item:!fit?.start||item.visitTime?.start!==fit.start)return false;
    if(!category)return true;
    const row=bookingRow(item,day!,[]);
    return row?.category===category&&row.needsChoice;
  });
  const slot=candidates.length===1?candidates[0]:undefined;
  if(!slot&&(target?.item||fit?.start)||target?.item&&(fit?.day&&fit.day!==target.day+1||
    fit?.start&&fit.start!==slot?.visitTime?.start))return {reason,label:'建议时段待核',stale:true};
  const start=slot?.visitTime?.start;
  const when=day===undefined?'':travelDay(plan?.schedule?.startDate,day).slice(5).replace('-','/')||'第 '+(day+1)+' 天';
  return {day,start,slot:slot?.id,reason,label:[when,start].filter(Boolean).join(' ')};
}

export interface BookingRow {
  day:number;item:TripItem;category:Service|'other';place?:StudioPlace;needsChoice:boolean;
}
// A road to the hotel, a station, or a lunch stop at a monument is not
// a merchant. Keep old confirmations accessible even if the item is generic.
export function bookingRow(item:TripItem,day:number,places:StudioPlace[]):BookingRow|undefined{
  const j=item.journey;
  const movement=j&&j.mode!=='visit';
  const ticket=item.flight||movement&&['flight','train','bus','boat'].includes(j.mode);
  if(ticket){
    const chosen=item.flight||item.confirmedBooking||j?.chosenService||j?.bookingOption!=null||
      j?.basis!=='plan'&&j?.sources.length||!j?.turn||/\b(?:[A-Z]{1,3}\d{2,5}|\d{1,4}\s*次)\b/i.test(item.title);
    return {day,item,category:'transport',needsChoice:!chosen};
  }
  const previous=item.confirmedBooking?{day,item,category:'other' as const,needsChoice:false}:undefined;
  if(movement||item.category==='transport'||/^(?:返回|回到|走回|回程|前往|离开|途经|退房|寄存|取行李|接送|步行至|抵达住宿区)/.test(item.title))return previous;
  const place=j?.placeKey?places.find(p=>p.key===j.placeKey):undefined;
  const service=place&&placeService(place,undefined,item);
  const slot=generic.test(item.title.trim())&&venueCategory('',item.title);
  const category=slot||(item.category==='food'||item.category==='stay'?item.category:service||
    (!item.category||item.category==='other'?venueCategory('',item.title):undefined));
  if(!category)return previous;
  const matched=service===category?place:undefined;
  const placeholder=!matched&&(!item.title.trim()||generic.test(item.title.trim())||
    /待定|待选|未决定|待确认|附近用餐|附近住宿|住宿区|自行解决|^(?:[^·：:]{1,20}(?:周边|附近|区内|一带|当地))?(?:早餐|午餐|晚餐|用餐|住宿|入住)(?:与|并|和|后|及|$)/.test(item.title));
  return {day,item,category,place:matched,needsChoice:placeholder&&!item.confirmedBooking};
}
export function bookingRows(plan:TripPlan|undefined,places:StudioPlace[]){
  return plan?.days.flatMap((d,i)=>d.items.flatMap(t=>bookingRow(t,i,places)??[]))??[];
}

// Only a response tied to the requested day and segment can replace that
// segment. Free-form route answers remain readable in chat.
export function rideOptions(studio:Studio,plan:TripPlan|undefined,turn:StudioTurn){
  const target=turn.bookingFor;
  if(!target||target.category!=='transport'||turn.mode!=='consult'||!turn.result||turn.result.requestId!==turn.id||turn.stopped||
    !currentRecommendation(studio,turn)||(turn.basedOnBrief??0)!==(studio.briefRevision??0)||
    turn.basedOnPlan!==(plan?.revision??0))return [];
  const old=plan?.days[target.day]?.items.find(t=>t.id===target.item);
  if(target.item&&(!old||old.confirmedBooking||old.timeLocked||old.routeAtlas||old.flight||
    bookingRow(old,target.day,[])?.category!=='transport'))return [];
  return turn.result.shape.legs.flatMap((leg,index)=>{
    const [dep,arr,mode,,from,to]=leg;
    if(!['train','bus','boat'].includes(mode)||!from||!to||from===to||!(clockMinutes(dep)<clockMinutes(arr)))return [];
    return [{leg,index,old,day:target.day,result:turn.result!}];
  });
}
export type RideOption=ReturnType<typeof rideOptions>[number];
export function bookingMoment(row:BookingRow,start?:string){
  return [travelDay(start,row.day)||'第 '+(row.day+1)+' 天',timeWindow(row.item,'')].filter(Boolean).join(' · ');
}
export function bookingRequest(service:Service,start?:string,row?:BookingRow){
  const item=row?.item;
  const target=row&&item?'针对 '+bookingMoment(row,start)+' 的「'+item.title+'」':'结合这次旅行';
  const leg=item?.journey;
  if(service==='transport')return target+(leg?.from&&leg.to?'（'+leg.from+' → '+leg.to+'）':'')+
    '，请对照前后安排推荐可选交通方案，给出可比较的出发与抵达时间、站点、费用口径和运营方购票入口。区分已查班次和建议时段。';
  return target+'，按我的行程和偏好推荐 3 家'+(service==='stay'?'住宿，比较入住当天和次日出行的便利性。':'餐厅，结合用餐时段、前后地点和口味，说明点什么。')+
    '列出具体门店和各自适合的理由，暂不改行程。';
}

// A booking action comes only from a checked venue page. Otherwise keep
// the destination explicit: a search is never an offer or a reservation.
export function bookingLink(row:BookingRow){
  const {item,category,place}=row;
  if(row.needsChoice)return;
  if(category==='food'||category==='stay'){
    const reservation=place?.profile.reservation;
    if(reservation&&place.sources.some(s=>s[2]===reservation.source)&&publicImageLink(reservation.source)&&
      publicImageLink(reservation.url)&&new URL(reservation.url).origin===new URL(reservation.source).origin&&
      !/[?#]/.test(reservation.url))
      return {url:reservation.url,title:category==='stay'?'去订房':'去订座'};
    const name=place?.local||item.title.trim();
    if(!name||generic.test(name)||/@|https?:|(?:\d[- ]?){7}/i.test(name))return;
    const region=place?.region||'';
    if(category==='stay'){
      const url=new URL('https://www.booking.com/searchresults.html');
      url.searchParams.set('ss',[name,region].filter(Boolean).join(' '));
      return {url:url.href,title:'去 Booking.com 查房'};
    }
    return {url:travelMapsUrl({label:name,address:region,placeId:place?.point.placeId}),title:'去地图查订座'};
  }
  if(category==='transport'){
    const source=item.journey?.sources.find(([,title,url])=>/购票|訂票|订票|预订|予約|tickets?|book(ing)?|reservations?/i.test(title)&&publicImageLink(url));
    if(source&&item.journey?.mode!=='flight')return {url:source[2],title:'查看购票来源'};
    const j=item.journey;
    if(j?.from&&j.to&&j.mode!=='flight')
      return {url:travelMapsUrl({label:j.from},{label:j.to},'transit'),title:'去地图查班次'};
  }
}
