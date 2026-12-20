import {WebSearch,WebSearchStack,type SearchMark} from '../../src/components/ui/ai/WebSearch';
import type {SourceRow} from '../../src/components/ui/ai/webSources';
import {useReducedEffects} from '../../src/components/ui/useReducedEffects';
import {flightCity} from '../../src/data/flightAirports';
import type {AgentFlightCard,ReceiptFlightResults} from '../../src/data/receiptFlightResults';
import {AirlineLogo,airlineCode,type Carrier} from './AirlineLogo';
import {AtlasModeIcon} from './routeAtlasModes';
import './flight-search-progress.css';

type Card=AgentFlightCard|ReceiptFlightResults;
function marksFor(carriers:Map<string,Carrier>):SearchMark[]{
  return [...carriers].map(([id,carrier])=>({id,icon:<span className="qfc-search-logo" title={carrier.airline}>
    <AirlineLogo carrier={carrier}/>
  </span>}));
}

function routeGroups(cards:Card[]){
  const routes=new Map<string,{flights:Set<string>;carriers:Map<string,Carrier>}>();
  const all=new Map<string,Carrier>();
  for(const {from,to,returnDate,offers} of cards){
    if(!from||!to)continue;
    const route=flightCity(from)+(returnDate?' ⇄ ':' → ')+flightCity(to);
    for(const row of offers){
      if(!row.departure||!row.arrival)continue;
      const group=routes.get(route)??{flights:new Set<string>(),carriers:new Map<string,Carrier>()};
      // Several return prices for the same outbound are still one departure.
      const departure={airline:row.airline,number:row.flightNumber||'',airlineLogo:row.airlineLogo};
      group.flights.add([from,to,row.flightNumber||row.airline,row.departure,row.arrival].join('|'));
      for(const carrier of [...(row.segments?.length?row.segments:[departure]),...row.returnSegments||[]]){
        const key=airlineCode(carrier)||carrier.airline;
        if(!key)continue;
        group.carriers.set(key,carrier);
        all.set(key,carrier);
      }
      routes.set(route,group);
    }
  }
  return {routes,all};
}

export function FlightWebSearch({cards=[],rows,searching=false,summary,startedAt,label}:{
  cards?:Card[];rows?:readonly SourceRow[];searching?:boolean;summary?:string;startedAt?:string;label?:string;
}){
  const reduced=useReducedEffects();
  const {routes,all}=routeGroups(cards);
  const paired=cards.reduce((count,card)=>count+card.offers.filter(o=>o.price&&o.returnSegments?.length).length,0);
  const hasStarting=cards.some(card=>card.offers.some(o=>o.startingPrice));
  const activity=routes.size?<div className="qfc-search-activity">
    <div className="qfc-search-overview"><AtlasModeIcon mode="flight" size={15}/>
      {routes.size} 条航线{all.size?' · '+all.size+' 家航司':''}{paired?' · 已核对 '+paired+' 个往返总价':''}</div>
    {[...routes].map(([title,{flights,carriers}])=><div className="qfc-search-route" key={title}>
      {!!carriers.size&&<WebSearchStack reduced={reduced} marks={marksFor(carriers)}/>}
      {carriers.size>4&&<span className="qfc-search-extra">+{carriers.size-4}</span>}
      <strong>{title}</strong><span>{flights.size} 个去程航班</span>
    </div>)}
  </div>:summary?<div className="qfc-search-route qfc-search-query"><AtlasModeIcon mode="flight" size={15}/>{summary}</div>:null;
  return <WebSearch searching={searching} rows={rows} startedAt={startedAt} marks={marksFor(all)}
    label={searching?hasStarting?'正在核对返程和总价':routes.size?'正在比较时刻和票价':label||'正在查询航班':undefined}
    defaultOpen={searching} activity={activity}/>;
}
