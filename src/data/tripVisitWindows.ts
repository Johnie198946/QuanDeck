import {fitsWindow,referenceTrip,timingOn} from '../../desktop/app/travel-timing.mjs';
import {clockLabel,clockMinutes,travelDay} from './travelTime';
import {timingEndpoint} from './tripAtlas';
import {placeItem,type StudioPlace} from './travelStudio';
import type {TripDay,TripItem} from './tripPlan';

// Earlier replies sometimes put the only time cue in a day table. Read
// just its itinerary cell. Never borrow a time from an adjacent day, an
// overnight column, a train departure or another option for the same day.
export function outlineDayText(answer='',day:number){
  const rows=answer.normalize('NFKC').replace(/\*\*/g,'').split('\n').flatMap(line=>{
    const cell=line.match(/^\s*\|?\s*(?:D(?:ay)?\s*(\d{1,2})|第\s*(\d{1,2})\s*天)\s*[|:]\s*([^|]{1,420})/i);
    return cell&&Number(cell[1]||cell[2])===day?[cell[3].trim()]:[];
  });
  return rows.length===1?rows[0]:'';
}

function visitStart(place:StudioPlace,hint:string){
  for(const name of new Set([place.name,place.local])){
    if(!name||name.length<2||!hint.includes(name)||hint.indexOf(name)!==hint.lastIndexOf(name))continue;
    const at=hint.indexOf(name),before=hint.slice(0,at).split(/[，,。；;、→]/).at(-1)!;
    if(/不去|不要|避开|别去|备选|取消|或是|如果|改天/.test(before))continue;
    if(/^(?:车站|[站駅]|出发|离开)/.test(hint.slice(at+name.length)))continue;
    const cue=before.match(/(?:^|\s)(?:约|建议)?\s*(早上|清晨|上午|中午|下午|傍晚|晚上|夜间|入夜|[01]?\d:[0-5]\d|2[0-3]:[0-5]\d)\s*(?:去|游|逛|到|抵达|到达|参观|游览|漫步|游玩)?\s*$/);
    if(!cue)continue;
    const times:Record<string,number>={早上:480,清晨:450,上午:540,中午:720,下午:840,傍晚:990,晚上:1080,夜间:1080,入夜:1080};
    return times[cue[1]]??clockMinutes(cue[1].padStart(5,'0'));
  }
}

// These are editable budgets, not reported opening hours, operating times
// or measured journeys. Do not infer the duration of a drive from a pin.
function windowFor(p:StudioPlace,date:string,hint:string){
  const timing=timingOn(p.profile.timing,date);
  const text=[p.name,p.kind,p.summary,p.profile.play].join(' ');
  const gate=timing?.hours;
  const source=timing?.visit;
  const stated=text.match(/(?:停留|逗留|游玩|游览|参观|预留|体验|逛|步行)(?:时间)?\s*(?:约|建议|至少|大约)?\s*([1-9]\d?(?:\.5)?)\s*(分钟|小时)(?:\s*([1-5]?\d)\s*分)?/);
  const desired=stated?Number(stated[1])*(stated[2]==='小时'?60:1)+Number(stated[3]||0):0;
  const budget=source?Math.round((source.low+source.high)/2):desired>=15&&desired<=480?desired:
    /一日游|全天|主题乐园/.test(text)?360:/半天|大型博物馆/.test(text)?180:
    /美术馆|博物馆|水族馆|动物园|温泉|度假|庭园|寺院|寺庙|历史街区|老街|古村|徒步/.test(text)?90:60;
  const low=source?.low??budget;
  const earliest=gate?clockMinutes(gate.open):0;
  const ideal=visitStart(p,hint)??(/早市|朝市|清晨|赶早|早上|早餐/.test(text)?480:
    /夜游|夜逛|夜景|夜间|晚餐|入夜|灯火|夜晚|晚上|夜市/.test(text)?1080:
    /傍晚|黄昏|日落|夕阳/.test(text)?990:
    /午餐|午饭/.test(text)?720:/下午茶/.test(text)?870:/入住.{0,8}(?:旅馆|酒店|民宿)/.test(p.summary)?900:0);
  return {timing,budget,low,ideal,earliest};
}

export function visitBudget(from:StudioPlace,to:StudioPlace){
  const reference=referenceTrip(timingEndpoint(from),timingEndpoint(to));
  if(reference)return {reference,reserve:reference.minutes+(reference.timed?30:10)};
  // A planning gap stays labelled as unverified. Leave more room when the
  // two place records refer to different cities. No invented arrival data.
  return {reserve:from.region&&to.region&&from.region!==to.region?90:30};
}

// Called on an explicit route action. Keep every stop and its identity even
// when the day is full. Never shorten a stay below a sourced minimum or put
// the remaining stops after midnight. Unknown hours stay provisional.
export function outlineVisits(places:StudioPlace[],date='',hint=''){
  return timeVisits(places.map(placeItem),places,date,hint);
}

// Only the explicit action above allocates stop IDs. The reader projects
// legacy items onto a copy and never regenerates their photos or identities.
function timeVisits(items:TripItem[],places:StudioPlace[],date:string,hint:string){
  let last=0,meal=false;
  for(let i=0;i<places.length;i++){
    const p=places[i],item=items[i];
    const {timing,budget,low,ideal,earliest}=windowFor(p,date,hint);
    const transfer=i?visitBudget(places[i-1],p).reserve:0;
    if(i&&!last)break;
    let start=Math.max(i?last+transfer:ideal||540,earliest,ideal);
    if(i&&!meal&&item.category!=='food'&&last<13*60&&start+budget>13*60&&start<14*60){
      start=Math.max(start,last+transfer+60);
      meal=true;
    }
    if(item.category==='food'&&start>=660&&start<=840)meal=true;
    if(timing?.departures?.length)start=timing.departures.map(clockMinutes).find(t=>t>=start)??1440;
    let minutes=budget;
    if(timing?.hours)minutes=Math.min(minutes,clockMinutes(timing.hours.close)-start);
    if(start+minutes>=1440||minutes<low||!fitsWindow(timing,start,minutes)){
      // Later stops cannot be timed safely without an end to this one.
      break;
    }
    item.visitTime={start:clockLabel(start),minutes};
    item.reviewTime=true;
    item.journey!.end=clockLabel(start+minutes);
    last=start+minutes;
  }
  return items;
}

// Earlier route receipts had only an order. Show the same time suggestions
// without a write on open. A manually deferred day must stay untimed.
export function suggestedDay(day:TripDay,index:number,places:Map<string,StudioPlace>,
  outline?:{label:string;places:StudioPlace[];hint?:string},start?:string):TripDay{
  if(!outline||!day.items.length||day.title!==outline.label||outline.places.length!==day.items.length||
     day.items.some((r,i)=>r.visitTime||r.userEdited||r.timeLocked||r.confirmedBooking||r.flight||
       r.journey?.mode!=='visit'||r.journey?.placeKey!==outline.places[i].key||r.journey.turn!==outline.places[i].turn))return day;
  const copies=day.items.map(item=>({...item,journey:{...item.journey!}}));
  return {...day,items:timeVisits(copies,outline.places.map(p=>places.get(p.key)??p),travelDay(start,index),outline.hint||'')};
}
