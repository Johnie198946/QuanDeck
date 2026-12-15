import {useRef,useState} from 'react';
import {completeFlightOffer} from '../../src/data/flightReplyFormats';
import type {FlightReplyPresentation} from '../../src/data/flightReplyPresentation';
import type {TravelReply} from '../../src/data/noteFlightReferences';
import type {ReceiptFlightResults} from '../../src/data/receiptFlightResults';
import {Icon} from '../../src/components/ui/Icon';
import {CheckFlightDialog,FlightItineraryCard} from './CheckFlight';
import {quoteProvider,selectReference,type ReferenceSelection} from './flightReferenceSelection';
import {savedFlightFields} from './flightItinerary';
import {quotePrice} from './FlightQuoteFooter';
import {receiptSearchFields} from './ReceiptFlightOptions';
import {SaveProjectFlight,SaveProjectFlightScope} from './SaveProjectFlight';
import './flight-reply-plans.css';

type Plan=FlightReplyPresentation['plans'][number];
type Fields=Record<string,string>;

// A missing return must not silently turn a round-trip price into a one-way ticket.
export function flightPlansFromOffers(result:ReceiptFlightResults):FlightReplyPresentation|undefined {
  const complete=result.offers.filter(row=>completeFlightOffer(result,row));
  if(!complete.length)return;
  const plans=complete.map((row,i)=>{
    const source=row.sourceUrl || result.sourceUrl;
    const sources=source?[{url:source,label:quoteProvider(source)+'报价'}]:[];
    for(const q of row.otherQuotes||[])sources.push({url:q.sourceUrl,label:quoteProvider(q.sourceUrl)+' '+quotePrice(q.price,q.currency)});
    return {title:'方案 '+(i+1),sources,notes:row.additionalPrice?[row.additionalPrice]:[],result:{...result,offers:[row]}};
  });
  return {plans,comparisons:[],caveats:[]};
}

function planFields({result,sources,notes,legFares}:Plan,{caveats,conditions}:FlightReplyPresentation) {
  const row=result.offers[0],source=row.sourceUrl || result.sourceUrl;
  return savedFlightFields({
    version:1,outbound:{segments:row.segments!,minutes:row.durationMinutes,airlineLogo:row.airlineLogo},
    returning:row.returnSegments?.length?{segments:row.returnSegments,minutes:row.returnDurationMinutes}:undefined,
    fare:row.price!==undefined && row.currency?{price:row.price,currency:row.currency,priceBasis:row.priceBasis,
      provider:source?quoteProvider(source):'Agent',name:'查询报价',sourceUrl:source,baggage:[],checkedAt:result.checkedAt}:undefined,
    quote:{sources,legFares,notes,caveats,conditions,direct:row.stops===0 && !row.via},
  },{...receiptSearchFields(result),source:'航班报价'});
}

function QuoteText({text}:{text:string}) {
  const parts=text.split(/((?:HK\$|US\$|[¥￥€£])\s*\d[\d,]*(?:\.\d{1,2})?|\b\d{1,2}:\d{2}\b)/g);
  return <span className="qd-answer-content">{parts.map((value,i)=>i%2
    ? <strong key={i} data-answer-highlight={value.includes(':')?'blue':'amber'}>{value}</strong>:value)}</span>;
}

function FareComparison({data,receipt,show}:{data:FlightReplyPresentation;receipt:TravelReply;show:(i:number)=>void}) {
  return <div className="qfp-compare">
    {data.comparisons.map(({outbound,returning,fare,note},index)=>{
      const matches=data.plans.filter(plan=>plan.comparisonIndex===index);
      const plan=matches.length===1?matches[0]:undefined;
      return <div className="qfp-row" key={index}>
        <div><strong>{outbound} · {returning}</strong><div>{note}</div></div>
        <b>{fare}</b>
        {plan?<button className="qfc-light" type="button" onClick={()=>show(data.plans.indexOf(plan))}>
          查看{plan.title.split(/[|｜]/)[0]} <Icon name="arrow-right" size={13}/></button>:
          <SaveProjectFlight receipt={receipt} material={{title:outbound+' · '+returning,
            body:[data.conditions,outbound,returning,fare,note,...data.caveats].filter(Boolean).join('\n')}}/>}
      </div>;
    })}
  </div>;
}

export function FlightReplyPlans({data,receipt,inline,onSave,reference}:{
  data:FlightReplyPresentation;receipt:TravelReply;inline:boolean;onSave?:(fields:Fields)=>Promise<boolean>;reference?:ReceiptFlightResults;
}) {
  const [index,choose]=useState(0);
  const picker=useRef<HTMLDivElement>(null);
  const comparison=useRef<HTMLDetailsElement>(null);
  function show(i:number){
    choose(i);
    if(comparison.current)comparison.current.open=false;
    const button=picker.current?.querySelectorAll('button')[i];
    button?.focus({preventScroll:true});
    (button || comparison.current?.closest('.qfp-plans'))?.scrollIntoView({block:'start'});
  }
  const [dialog,open]=useState<{selection?:ReferenceSelection}>();
  const plan=data.plans[index] || data.plans[0];
  const {result}=plan,offer=result.offers[0];
  const fields=planFields(plan,data);
  const search=receiptSearchFields(result);
  const selection=!inline && selectReference(result,offer,{from:search.from,to:search.to});
  const canSearch=!inline && search.from && search.to && search.date && search.from!==search.to &&
    search.from===fields.from && search.to===fields.to && search.date===fields.date &&
    (!offer.returnSegments || (search.end && search.end===fields.end && offer.returnSegments[0]?.from===search.to && offer.returnSegments.at(-1)?.to===search.from));
  const sources=[...new Set(data.plans.flatMap(p=>p.sources.map(s=>s.label+' '+s.url)))];
  return <SaveProjectFlightScope>
    <section className="qfp-plans" aria-label="航班方案">
      {data.summary && <div className="qfp-summary"><QuoteText text={data.summary}/></div>}
      {data.plans.length>1 && <div ref={picker} className="qfp-picker" role="group" aria-label="切换航班方案">
        {data.plans.map(({title,result},i)=>{
          const row=result.offers[0];
          return <button key={i} type="button" aria-pressed={plan===data.plans[i]} onClick={()=>choose(i)}>
            <span>{title}</span><strong>{row.price!==undefined && row.currency?quotePrice(row.price,row.currency):row.segments?.[0].number}</strong>
          </button>;
        })}
      </div>}
      <FlightItineraryCard key={fields.itinerary} fields={fields} actions={
        <SaveProjectFlight className="qfc-primary" receipt={receipt} fields={fields}/>}/>
      {(canSearch || selection) && <div className="qfp-search">
        {canSearch && <button type="button" onClick={()=>open({})}>查看航班 <Icon name="arrow-right" size={13}/></button>}
        {selection && <button type="button" onClick={()=>open({selection})}>选这班 <Icon name="arrow-right" size={13}/></button>}
      </div>}
      {data.comparisons.length>0 && <details ref={comparison} className="qfp-more">
        <summary>全部比价 · {data.comparisons.length} 项 <Icon name="chevron-down" size={14}/></summary>
        <FareComparison data={data} receipt={receipt} show={show}/>
      </details>}
      {data.recommendation && <div className="qfp-advice">
        <div><strong>Agent 建议</strong><SaveProjectFlight receipt={receipt}
          material={{title:'航班建议',body:[data.conditions,data.recommendation,...sources,...data.caveats].filter(Boolean).join('\n')}}/></div>
        <QuoteText text={data.recommendation}/>
      </div>}
      {dialog && <CheckFlightDialog fields={search} onSave={onSave} reference={reference || result}
        initialSelection={dialog.selection} onClose={()=>open(undefined)}/>}
    </section>
  </SaveProjectFlightScope>;
}
