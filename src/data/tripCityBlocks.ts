import {publicAreas} from '../../desktop/app/travel-query.mjs';
import {referenceTrip,stopKind} from '../../desktop/app/travel-timing.mjs';
import {airportGroups} from './flightAirports';
import {intentText} from './requestRouting';
import {timingEndpoint} from './tripAtlas';
import {kmTo} from './tripCatalog';
import type {TripBrief} from './tripBrief';
import type {TripPlan} from './tripPlan';
import type {StudioPlace} from './travelStudio';

const locality=(region:string)=>publicAreas(region).filter(a=>a.city!==a.country).at(-1)?.city;
const airportCity=(name:string)=>airportGroups.find(g=>g.airports.some(([code,label])=>
  name.toUpperCase()===code||name.includes(label)||name.includes(label.replace('国际',''))))?.city||locality(name);

// Use only the destination side of a stated inbound flight. A city with
// multiple airports supplies a starting city, never an invented airport.
function gateway(history:string[]){
  for(const input of [...history].reverse()){
    const q=intentText(input).replace(/\s+/g,'');
    for(const line of q.split(/[,。;!?\n]/u)){
      if(/不去|未定|假如|如果|示例|比如|可能|返程|回程|回国|回家|转机|过境|中转|改天|取消|备选|要不要/.test(line))continue;
      const match=line.match(/(?:飞到|飞往|飞抵|直飞|往返|落地(?:机场)?(?:是|在|为)?|抵达|降落在?|入境地(?:是|为)?|→)([\p{L}]{2,16})/u)||
        line.match(/([\p{L}]{2,14})(?:落地|入境|进出|进[，,]|往返$)/u);
      const target=match?.[1].split(/然后|直接|再去|再到|再坐|之后|前往|出发|返回|回到|再飞|换乘|先去|入住/u)[0];
      if(!target)continue;
      const city=airportCity(target);
      if(city)return city;
    }
  }
}

type Block={area:string;ids:string[];main:number;stay?:number;minutes:number;km:number};
// Only public labels and opaque place numbers leave the planner. Coordinates
// can suggest a direction but can never establish a transport time.
export function cityOrder(trip:TripBrief,places:StudioPlace[],plan?:TripPlan,history:string[]=[],focus?:string){
  const stops=trip.where?.stops||[];
  const arrival=plan?.days[0]?.items.find(t=>t.journey?.mode==='flight')?.journey?.to;
  const hub=stops.find(p=>p.role!=='depart'&&p.role!=='return'&&
    (arrival?p.label===arrival:/机场|空港|airport/i.test(p.label)));
  const name=arrival||hub?.label;
  const city=(name&&airportCity(name))||gateway(history);
  const origin=name?places.find(p=>p.name===name&&!p.point.personalPin&&!p.point.placeId):undefined;
  const from=origin?timingEndpoint(origin):name?{name}:undefined;
  const point=origin?origin.point:hub&&!hub.personalPin&&!hub.placeId?hub:undefined;
  const blocks=new Map<string,Block>();
  const ensure=(area:string)=>{
    let block=blocks.get(area);
    if(!block){
      const stay=stops.find(v=>v.days&&locality(v.label)===area)?.days;
      block={area,ids:[],main:0,stay,minutes:Infinity,km:Infinity};
      blocks.set(area,block);
    }
    return block;
  };
  const fixed=stops.filter(p=>p.role!=='depart'&&p.role!=='return'&&p.role!=='transit'&&p!==hub)
    .flatMap(p=>locality(p.label)||[]);
  for(const area of fixed)ensure(area);
  for(const [i,p] of places.entries()){
    const area=locality(p.region)||locality(p.profile.address||'')||locality(p.name);
    if(!area||p.name===name)continue;
    const block=ensure(area);
    block.ids.push('p'+(i+1));
    if(!/餐厅|住宿|酒店|交通|车站|机场/.test(p.kind)&&stopKind('visit',p.kind,p.name)==='visit')block.main++;
    if(from&&!p.point.personalPin&&!p.point.placeId){
      const route=referenceTrip(from,timingEndpoint(p));
      if(route)block.minutes=Math.min(block.minutes,route.minutes);
      if(point)block.km=Math.min(block.km,kmTo(p,point.lon,point.lat));
    }
  }
  if(focus)ensure(focus);
  const rows=[...blocks.values()];
  const directed=rows.length>0&&rows.every(b=>fixed.includes(b.area));
  const timed=rows.length>0&&rows.every(b=>Number.isFinite(b.minutes));
  const positioned=rows.length>0&&rows.every(b=>Number.isFinite(b.km));
  rows.sort((a,b)=>directed?fixed.indexOf(a.area)-fixed.indexOf(b.area):timed?a.minutes-b.minutes:
    positioned?a.km-b.km:Number(b.area===city)-Number(a.area===city));
  const cities=rows.map(({area,ids,main,stay})=>({area,ids,...stay?{days:stay}:{suggested:Math.max(1,Math.ceil(main/2))}}));
  const ordered=directed||timed||positioned;
  const prior=ordered?cities.slice(0,cities.findIndex(c=>c.area===focus)):cities.filter(c=>c.area===city);
  const offset=focus&&(ordered||city&&focus!==city)?
    prior.reduce((n,c)=>n+('days' in c?c.days:c.suggested),0)||Number(!ordered&&city!==focus):0;
  const basis=directed?'指定城市顺序':timed?'按落地机场参考车程由近到远':positioned?'距落地机场由近到远，需核实实际交通':
    city?'先考虑落地城市，其余按实际交通由近到远':'待按落地机场核对远近，列表不代表行程顺序';
  return {offset,blocks:rows.length>1||city?{basis,cities,...city&&{arrival:city}}:undefined};
}
