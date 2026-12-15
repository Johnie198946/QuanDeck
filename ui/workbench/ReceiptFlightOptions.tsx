import {selectReference,quoteProvider as sourceName,type ReferenceSelection} from './flightReferenceSelection';
import {FlightOptionRow} from './FlightOptionRow';
import {FlightSegments} from './FlightSegments';
import {airportNames,durationText,fareText} from './flightItinerary';
import type {ReceiptFlightOption,ReceiptFlightResults} from '../../src/data/receiptFlightResults';

type Fields=Record<string,string>;
const clockTime=(v?:string)=>v?.match(/\b(\d{1,2}:\d{2})|T(\d{2}:\d{2})/)?.[0].replace(/^T/,'').padStart(5,'0');
function airportCode(place?:string) {
  const code=place?.match(/\b[A-Z]{3}\b/)?.[0];
  if(code)return code;
  // A city name alone cannot identify the airport in cities with several terminals/airports.
  if(place==='香港'||place?.toLowerCase()==='hong kong')return 'HKG';
  return Object.keys(airportNames).find(id=>airportNames[id]===place&&/(?:成田|羽田|仁川|金浦|关西|伊丹|浦东|虹桥|肯尼迪|希思罗|戴高乐|廊曼|大兴|阿勒马克图姆)/.test(place))||'';
}
export function receiptSearchFields(result:ReceiptFlightResults):Fields {
  return {category:'航班',from:airportCode(result.from),to:airportCode(result.to),fromCity:result.from||'',toCity:result.to||'',
    date:result.date||'',end:result.returnDate||'',adults:result.adults?String(result.adults):'',cabin:result.cabin?String(result.cabin):'',directOnly:String(result.directOnly)};
}
function manualFields(fields:Fields,option:ReceiptFlightOption):Fields|undefined {
  if(fields.end || option.returnSegments || option.stops!==0||option.via||!fields.from||!fields.to||!fields.date||!option.departure||!option.arrival)return;
  if(option.segments?.length && (option.segments[0].from!==fields.from || option.segments.at(-1)?.to!==fields.to))return;
  const departure=option.departure.length>5?option.departure:fields.date+'T'+clockTime(option.departure);
  const arrivalDay=new Date(fields.date+'T00:00:00Z');
  arrivalDay.setUTCDate(arrivalDay.getUTCDate()+(option.arrivalDayOffset??0));
  const arrival=option.arrival.length>5?option.arrival:arrivalDay.toISOString().slice(0,10)+'T'+clockTime(option.arrival);
  return {...fields,departure,arrival,airline:option.airline,title:option.flightNumber||''};
}
function offerDayOffset(o:ReceiptFlightOption){
  if(o.arrivalDayOffset!==undefined)return o.arrivalDayOffset;
  if(o.departure?.length && o.departure.length>10 && o.arrival && o.arrival.length>10){
    return Math.round((Date.parse(o.arrival.slice(0,10))-Date.parse(o.departure.slice(0,10)))/864e5);
  }
}
export function ReceiptFlightOptions({result,choose,pick,tagFor}:{result:ReceiptFlightResults;choose?:(fields:Fields)=>void;pick?:(selection:ReferenceSelection)=>void;tagFor?:(row:ReceiptFlightOption)=>string|undefined;compact?:boolean}){
  const fields=receiptSearchFields(result),route=[fields.from||result.from,fields.to||result.to].filter(Boolean).join('–');
  const rows=result.offers;
  if(!rows.length && result.references?.length)return null;
  return <div className="qfc-agent-list">
    {rows.map((o,i)=>{
      const from=clockTime(o.departure),to=clockTime(o.arrival),date=o.departure&&o.departure.length>10?o.departure.slice(0,10):result.date;
      const outbound=o.segments?.length ? o.segments[0].from+'–'+o.segments.at(-1)!.to : route;
      const returning=o.returnSegments?.length ? o.returnSegments[0].from+'–'+o.returnSegments.at(-1)!.to : '';
      const source=o.sourceUrl||result.sourceUrl,manual=choose&&manualFields(fields,o);
      const selection=pick && selectReference(result,o,{from:fields.from,to:fields.to});
      const carrier=o.airline.replace(/\s*等航司$/,'');
      return <FlightOptionRow key={[o.airline,o.flightNumber,o.departure,o.arrival,i].join('|')} tag={tagFor?.(o)} carriers={[{airline:carrier,number:o.flightNumber||''}]} offeredLogo={o.airlineLogo}
        date={date?date.slice(5).replace('-','/'): '日期待核对'} bound="出发航班" times={from||to?(from||'待查')+'–'+(to||'待查'):'时间待核对'}
        dayOffset={offerDayOffset(o)} carrier={[o.airline,o.flightNumber].filter(Boolean).join(' · ')} duration={o.durationMinutes?durationText(o.durationMinutes):'时长待核对'}
        route={[outbound,returning].filter(Boolean).join(' / ')} stops={o.stops===0&&!o.via?'直飞':o.stops!==undefined&&o.stops>0?o.stops+' 次中转':o.via?'转机':'经停待核对'}
        via={o.via==='转机'?undefined:o.via} price={o.price!==undefined&&o.currency?fareText(o.price,o.currency):'价格待核对'} priceBasis={source && o.price!==undefined ? [o.priceBasis,sourceName(source)].filter(Boolean).join(' · ') : o.additionalPrice||o.priceBasis||'参考价'}>
        {o.segments && <FlightSegments segments={o.segments}/>}
        {o.returnSegments && <FlightSegments segments={o.returnSegments}/>}
        <div className="qfc-agent-detail">
          {!o.segments && <span>{date||'日期待核对'}{route?' · '+route:''} · 机场当地时间</span>}
          {o.priceBasis&&<span>{o.priceBasis}</span>}
          {source&&<a href={source} target="_blank" rel="noreferrer">{sourceName(source)} · 查看来源 ↗</a>}
          {o.otherQuotes?.map(quote=><a key={quote.sourceUrl} href={quote.sourceUrl} target="_blank" rel="noreferrer">{sourceName(quote.sourceUrl)} · {fareText(quote.price,quote.currency)} ↗</a>)}
          {selection?<button type="button" className="qd-flight-primary" onClick={()=>pick?.(selection)}>选这班</button>:manual&&<button type="button" className="qfc-light" onClick={()=>choose?.(manual)}>核对并加入行程</button>}
        </div>
      </FlightOptionRow>;
    })}
    {!rows.length&&<p className="qfc-agent-empty">{result.queryText?'暂未识别出完整航段，可查看下方原文。':result.directOnly?'这次回复没有可核实的直飞航班。':'这次回复没有列出可核实的航班。'}</p>}
  </div>;
}
