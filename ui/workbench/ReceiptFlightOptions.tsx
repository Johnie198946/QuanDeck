import {selectReference,quoteProvider as sourceName,type ReferenceSelection} from './flightReferenceSelection';
import type {FlightReceipt} from '../../src/data/receiptFlightCollection';
import {SaveProjectFlight} from './SaveProjectFlight';
import {FlightOptionRow} from './FlightOptionRow';
import {FlightPriceReferences} from './FlightPriceReferences';
import {referenceLabel} from '../../src/data/flightReferenceFare';
import {FlightSegments} from './FlightSegments';
import {durationText,fareText} from './flightItinerary';
import type {ReceiptFlightOption,ReceiptFlightResults} from '../../src/data/receiptFlightResults';
import type {FlightChoice} from '../../src/data/flightChoices';

type Fields=Record<string,string>;
function offerPrice(row:ReceiptFlightOption){
  if(row.currency&&row.price!==undefined)return fareText(row.price,row.currency);
  if(row.currency&&row.startingPrice)return fareText(row.startingPrice,row.currency)+' 起';
  if(row.referenceFare)return fareText(row.referenceFare.price,row.referenceFare.currency);
  return '价格待核对';
}
const clockTime=(v?:string)=>v?.match(/\b(\d{1,2}:\d{2})|T(\d{2}:\d{2})/)?.[0].replace(/^T/,'').padStart(5,'0');
import {receiptSearchFields} from '../../src/data/flightSearchContext';
export {receiptSearchFields} from '../../src/data/flightSearchContext';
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
// A partial timetable is useful research, even without enough details to
// construct a ticket. Keep search dates separate from explicitly timed legs.
function partialMaterial(result:ReceiptFlightResults,row:ReceiptFlightOption) {
  const carrier=[row.airline,row.flightNumber].filter(Boolean).join(' · ');
  const legs=(segments:ReceiptFlightOption['segments'],label:string)=>segments?.map(s=>
    [label,s.airline,s.number,s.from,s.departure,'→',s.to,s.arrival].filter(Boolean).join(' '));
  const route=[result.from||'出发地待核对',result.to||'目的地待核对'].join(' → ');
  const offset=offerDayOffset(row);
  const times=[row.departure||'起飞时间待核对',row.arrival||'到达时间待核对'].join(' → ')+
    (offset && !row.arrival?.includes('-')?' ('+(offset>0?'+':'')+offset+' 天)':'');
  const source=row.referenceFare?.sourceUrl||row.sourceUrl||result.sourceUrl;
  const body=[
    carrier,
    result.date && '查询出发日 '+result.date,
    result.returnDate && '查询返程日 '+result.returnDate,
    ...(legs(row.segments,'去程') ?? [route,times]),
    ...(legs(row.returnSegments,'返程') ?? []),
    row.durationMinutes && durationText(row.durationMinutes),
    row.stops===0 && !row.via?'直飞':row.stops?row.stops+' 次中转':undefined,row.via,
    offerPrice(row),
    row.referenceFare?referenceLabel(row.referenceFare):row.priceBasis,row.additionalPrice,source,
    ...(row.otherQuotes||[]).map(q=>[fareText(q.price,q.currency),q.priceBasis,q.sourceUrl].filter(Boolean).join(' · ')),
    result.checkedAt && '查价时间 '+result.checkedAt,
  ].filter(Boolean).join('\n');
  return {title:carrier,body};
}

export function FlightAdvice({choice}:{choice:FlightChoice}){
  return <div className="qfc-advice"><strong>我推荐 {choice.title}</strong><span>{choice.reason}</span></div>;
}

export function ReceiptFlightOptions({result,receipt,choose,pick,tagFor}:{result:ReceiptFlightResults;receipt?:FlightReceipt;choose?:(fields:Fields)=>void;pick?:(selection:ReferenceSelection)=>void;tagFor?:(row:ReceiptFlightOption)=>string|undefined}){
  const fields=receiptSearchFields(result),route=[fields.from||result.from,fields.to||result.to].filter(Boolean).join('–');
  const rows=result.offers;
  return <div className="qfc-agent-list">
    {rows.map((o,i)=>{
      const from=clockTime(o.departure),to=clockTime(o.arrival),date=o.departure&&o.departure.length>10?o.departure.slice(0,10):result.date;
      const outbound=o.segments?.length ? o.segments[0].from+'–'+o.segments.at(-1)!.to : route;
      const back=o.returnSegments?.[0],end=o.returnSegments?.at(-1);
      const returning=back&&end&&o.returnSegments?{
        times:clockTime(back.departure)+'–'+clockTime(end.arrival),
        dayOffset:offerDayOffset({...back,arrival:end.arrival}),route:back.from+'–'+end.to,
        duration:o.returnDurationMinutes?durationText(o.returnDurationMinutes):'时长待核对',
        carriers:o.returnSegments,carrier:[back.airline,o.returnSegments.map(s=>s.number).filter(Boolean).join(' / ')].filter(Boolean).join(' · '),
        stops:o.returnSegments.length===1?'直飞':(o.returnSegments.length-1)+' 次中转',
      }:undefined;
      const ref=o.referenceFare;
      const source=ref?.sourceUrl||o.sourceUrl||result.sourceUrl,manual=choose&&manualFields(fields,o);
      const selection=pick && selectReference(result,o,{from:fields.from,to:fields.to});
      const carrier=o.airline.replace(/\s*等航司$/,'');
      const basis=ref?referenceLabel(ref):o.startingPrice?o.priceBasis?.replace('往返起价','往返'):o.priceBasis;
      const provider=source&&sourceName(source);
      return <FlightOptionRow key={[o.airline,o.departure,o.arrival,i].join('|')} tag={tagFor?.(o)} carriers={o.segments?.length?o.segments:[{airline:carrier,number:o.flightNumber||''}]} offeredLogo={o.airlineLogo}
        actions={receipt?.projectId && receipt.taskId && <div className="qfc-agent-actions">
          <small>{date||'日期待核对'}{source?' · '+sourceName(source):''}</small>
          <SaveProjectFlight receipt={receipt} material={partialMaterial(result,o)}/>
        </div>}
        date={date?date.slice(5).replace('-','/'): '日期待核对'} bound="出发航班" times={from||to?(from||'待查')+'–'+(to||'待查'):'时间待核对'} returning={returning}
        dayOffset={offerDayOffset(o)} carrier={[o.airline,o.flightNumber].filter(Boolean).join(' · ')} duration={o.durationMinutes?durationText(o.durationMinutes):'时长待核对'}
        route={outbound} stops={o.stops===0&&!o.via?'直飞':o.stops!==undefined&&o.stops>0?o.stops+' 次中转':o.via?'转机':'经停待核对'}
        via={o.via==='转机'?undefined:o.via} price={offerPrice(o)} priceBasis={provider && (o.price!==undefined||o.startingPrice||ref) ? [basis,!basis?.includes(provider)&&provider].filter(Boolean).join(' · ') : o.additionalPrice||basis||'参考价'}>
        {o.segments && <FlightSegments segments={o.segments}/>}
        {o.returnSegments && <FlightSegments segments={o.returnSegments}/>}
        <div className="qfc-agent-detail">
          {!o.segments && <span>{date||'日期待核对'}{route?' · '+route:''} · 机场当地时间</span>}
          {ref?<span>{basis}，实际价格以预订页为准。</span>:o.priceBasis&&<span>{o.priceBasis}</span>}
          {source&&<a href={source} target="_blank" rel="noreferrer">{sourceName(source)} · 查看来源 ↗</a>}
          {o.otherQuotes?.map(quote=><a key={quote.sourceUrl} href={quote.sourceUrl} target="_blank" rel="noreferrer">{sourceName(quote.sourceUrl)} · {fareText(quote.price,quote.currency)} ↗</a>)}
          {selection?<button type="button" className="qd-flight-primary" onClick={()=>pick?.(selection)}>选这班</button>:manual&&<button type="button" className="qfc-light" onClick={()=>choose?.(manual)}>核对并加入行程</button>}
        </div>
      </FlightOptionRow>;
    })}
    {result.references?.length?<FlightPriceReferences receipt={receipt} rows={result.references.map(r=>({
      ...r,queryDate:result.date,queryReturnDate:result.returnDate
    }))}/>:!rows.length&&<p className="qfc-agent-empty">{result.queryText?'暂未识别出完整航段，可查看下方原文。':result.directOnly?'这次回复没有可核实的直飞航班。':'这次回复没有列出可核实的航班。'}</p>}
  </div>;
}
