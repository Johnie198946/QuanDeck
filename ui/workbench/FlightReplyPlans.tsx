import {useEffect,useRef,useState} from 'react';
import {completeFlightOffer} from '../../src/data/flightReplyFormats';
import type {FlightReplyPresentation} from '../../src/data/flightReplyPresentation';
import type {TravelReply} from '../../src/data/noteFlightReferences';
import type {ReceiptFlightResults} from '../../src/data/receiptFlightResults';
import {Icon} from '../../src/components/ui/Icon';
import {AirlineLogos} from './AirlineLogo';
import {CheckFlightDialog,FlightItineraryCard} from './CheckFlight';
import {quoteProvider,selectReference,type ReferenceSelection} from './flightReferenceSelection';
import {airportNames,savedFlightFields} from './flightItinerary';
import {quotePrice} from './FlightQuoteFooter';
import {receiptSearchFields} from './ReceiptFlightOptions';
import {SaveProjectFlight,SaveProjectFlightScope} from './SaveProjectFlight';
import './flight-reply-plans.css';

type Plan=FlightReplyPresentation['plans'][number];
type Fields=Record<string,string>;
export type ReplyPlan=Plan & {reference?:ReceiptFlightResults;onSave?:(fields:Fields)=>Promise<boolean>};

// A missing return must not silently turn a round-trip price into a one-way ticket.
export function flightPlansFromOffers(result:ReceiptFlightResults,offset:number,onSave?:ReplyPlan['onSave']):ReplyPlan[] {
  const complete=result.offers.filter(row=>completeFlightOffer(result,row));
  return complete.map((row,i)=>{
    const source=row.sourceUrl || result.sourceUrl;
    const sources=source?[{url:source,label:quoteProvider(source)+'报价'}]:[];
    for(const q of row.otherQuotes||[])sources.push({url:q.sourceUrl,label:quoteProvider(q.sourceUrl)+' '+quotePrice(q.price,q.currency)});
    return {title:'方案 '+(offset+i+1),reference:result,onSave,sources,notes:row.additionalPrice?[row.additionalPrice]:[],result:{...result,offers:[row]}};
  });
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

function PlanCard({plan,data,receipt,inline}:{plan:ReplyPlan;data:FlightReplyPresentation;receipt:TravelReply;inline:boolean}){
  const {reference,onSave}=plan;
  const [dialog,open]=useState<{selection?:ReferenceSelection}>();
  const {result}=plan,offer=result.offers[0];
  const fields=planFields(plan,data);
  const search=receiptSearchFields(result);
  const selection=!inline && selectReference(result,offer,{from:search.from,to:search.to});
  const canSearch=!inline && search.from && search.to && search.date && search.from!==search.to &&
    search.from===fields.from && search.to===fields.to && search.date===fields.date &&
    (!offer.returnSegments || (search.end && search.end===fields.end && offer.returnSegments[0]?.from===search.to && offer.returnSegments.at(-1)?.to===search.from));
  const outbound=offer.segments!,back=offer.returnSegments;
  const start=outbound[0].from,end=outbound.at(-1)!.to;
  const city=(code:string)=>airportNames[code] || code;
  const symmetric=back?.[0]?.from===end && back.at(-1)?.to===start;
  const route=city(start)+(symmetric?' ↔ ':' → ')+city(end);
  const title=plan.title.split(/[|｜，,]/)[0];
  const date=outbound[0].departure.slice(0,10),returnDate=back?.[0]?.departure.slice(0,10);
  const dates=returnDate?date+' – '+(date.slice(0,4)===returnDate.slice(0,4)?returnDate.slice(5):returnDate):date;
  const label=back && !symmetric?'异地返程':offer.stops===0 && !offer.via && (!back || back.length===1)?'直飞':'';
  return <article className="qfp-option" tabIndex={-1} aria-label={title+' '+route}>
      <div className="qfp-badges"><span>{title}</span>{label && <span>{label}</span>}</div>
      <div className="qfp-heading">
        <AirlineLogos segments={outbound} offered={offer.airlineLogo}/>
        <div><strong>{route}</strong><span>{dates}</span></div>
      </div>
      <FlightItineraryCard key={fields.itinerary} fields={fields} actions={
        <SaveProjectFlight compact className="qfc-primary" receipt={receipt} fields={fields}/>}/>
      {(canSearch || selection) && <div className="qfp-search">
        {canSearch && <button type="button" onClick={()=>open({})}>查看航班 <Icon name="arrow-right" size={13}/></button>}
        {selection && <button type="button" onClick={()=>open({selection})}>选这班 <Icon name="arrow-right" size={13}/></button>}
      </div>}
      {dialog && <CheckFlightDialog fields={search} onSave={onSave} reference={reference || result}
        initialSelection={dialog.selection} onClose={()=>open(undefined)}/>}
    </article>;
}

export function FlightReplyPlans({data,receipt,inline}:{
  data:Omit<FlightReplyPresentation,'plans'> & {plans:ReplyPlan[]};receipt:TravelReply;inline:boolean;
}) {
  const rail=useRef<HTMLDivElement>(null);
  const comparison=useRef<HTMLDetailsElement>(null);
  const [edges,setEdges]=useState({start:true,end:true});
  useEffect(()=>{
    const list=rail.current!;
    function update(){
      const start=list.scrollLeft<1,end=list.scrollWidth-list.clientWidth-list.scrollLeft<1;
      setEdges(old=>old.start===start && old.end===end?old:{start,end});
    }
    const observer=new ResizeObserver(update);
    observer.observe(list);
    list.addEventListener('scroll',update);
    return ()=>{observer.disconnect();list.removeEventListener('scroll',update);};
  },[data.plans.length]);
  function move(direction:number){
    const list=rail.current!;
    const options=list.querySelectorAll<HTMLElement>('.qfp-option');
    if(options.length>1)list.scrollBy({left:direction*(options[1].offsetLeft-options[0].offsetLeft)});
  }
  function show(i:number){
    if(comparison.current)comparison.current.open=false;
    const card=rail.current?.querySelectorAll<HTMLElement>('.qfp-option')[i];
    card?.focus({preventScroll:true});
    card?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  const sources=[...new Set(data.plans.flatMap(p=>p.sources.map(s=>s.label+' '+s.url)))];
  return <SaveProjectFlightScope>
    <section className="qfp-plans" aria-label="航班方案">
      {data.summary && <div className="qfp-summary"><QuoteText text={data.summary}/></div>}
      {(!edges.start || !edges.end) && <div className="qfp-navigation">
        <span>{data.plans.length} 个航班方案</span>
        <button type="button" aria-label="上一方案" disabled={edges.start} onClick={()=>move(-1)}><Icon name="chevron-left" size={15}/></button>
        <button type="button" aria-label="下一方案" disabled={edges.end} onClick={()=>move(1)}><Icon name="chevron-right" size={15}/></button>
      </div>}
      <div className="qfp-rail" ref={rail}>
        {data.plans.map((plan,i)=><PlanCard key={i} plan={plan} data={data} receipt={receipt} inline={inline}/>)}
      </div>
      {data.comparisons.length>0 && <details ref={comparison} className="qfp-more">
        <summary>全部比价 · {data.comparisons.length} 项 <Icon name="chevron-down" size={14}/></summary>
        <FareComparison data={data} receipt={receipt} show={show}/>
      </details>}
      {data.recommendation && <div className="qfp-advice">
        <div><strong>Agent 建议</strong><SaveProjectFlight receipt={receipt}
          material={{title:'航班建议',body:[data.conditions,data.recommendation,...sources,...data.caveats].filter(Boolean).join('\n')}}/></div>
        <QuoteText text={data.recommendation}/>
      </div>}
    </section>
  </SaveProjectFlightScope>;
}
