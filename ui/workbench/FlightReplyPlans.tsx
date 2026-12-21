import {useEffect,useRef,useState,type ReactNode} from 'react';
import {completeFlightOffer} from '../../src/data/flightReplyFormats';
import {referenceLabel} from '../../src/data/flightReferenceFare';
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
    const source=row.referenceFare?.sourceUrl || row.sourceUrl || result.sourceUrl;
    const sources=source?[{url:source,label:quoteProvider(source)+(row.referenceFare?'参考价':row.price!==undefined?'报价':'时刻表')}]:[];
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
    quote:{sources,legFares,notes,caveats,conditions,referenceFare:row.referenceFare,direct:row.stops===0 && !row.via},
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

function otherDate({result}:Plan){
  const offer=result.offers[0];
  return (result.date && result.date!==offer.segments![0].departure.slice(0,10)) ||
    (result.returnDate && offer.returnSegments && result.returnDate!==offer.returnSegments[0].departure.slice(0,10));
}

function bounds(plan:Plan){
  const offer=plan.result.offers[0];
  return offer.returnSegments?[offer.segments!,offer.returnSegments]:[offer.segments!];
}

// Render only the timetable until an option is expanded. Its detail is the same
// ticket, quote and collection action as in the side-by-side comparison.
function ScheduleRow({plan,children}:{plan:Plan;children:ReactNode}){
  const offer=plan.result.offers[0];
  const amount=offer.referenceFare||offer;
  const [expanded,setExpanded]=useState(false);
  return <details className="qfp-schedule-row" onToggle={e=>setExpanded(e.currentTarget.open)}>
    <summary>
      <span className="qfp-directions">
        {bounds(plan).map((legs,index)=>{
          const first=legs[0],last=legs.at(-1)!;
          const day=first.departure.slice(0,10);
          const offset=(Date.parse(last.arrival.slice(0,10))-Date.parse(day))/86400000;
          const carriers=[...new Set(legs.map(leg=>leg.airline).filter(Boolean))].join(' / ');
          return <span key={index} className="qfp-direction">
            <AirlineLogos segments={legs} offered={index===0?offer.airlineLogo:undefined}/>
            <span><b>{first.departure.slice(11,16)} – {last.arrival.slice(11,16)}
              {!!offset&&<sup>{offset>0?'+':''}{offset}</sup>}</b>
              <small>{carriers} {legs.map(leg=>leg.number).join(' / ')}</small></span>
            <span><span>{first.from} → {last.to}</span>
              <small>{[day.slice(5).replace('-','/'),legs.length>1?(legs.length-1)+' 次中转':offer.via && index===0?offer.via:offer.stops===0?'直飞':''].filter(Boolean).join(' · ')}</small></span>
          </span>;
        })}
      </span>
      <span className="qfp-cost">
        <b>{amount.price!==undefined && amount.currency?quotePrice(amount.price,amount.currency):'价格待核对'}</b>
        {offer.referenceFare?<small>{referenceLabel(offer.referenceFare)}</small>:offer.priceBasis&&<small>{offer.priceBasis}</small>}
        {otherDate(plan)&&<small className="qfc-reference-mismatch">其他日期</small>}
      </span>
      <Icon name="chevron-down" size={14}/>
    </summary>
    {expanded&&children}
  </details>;
}

function PlanCard({plan,fields,receipt,inline,listMode}:{fields:Fields;listMode?:boolean;plan:ReplyPlan;receipt:TravelReply;inline:boolean}){
  const {reference,onSave}=plan;
  const [dialog,open]=useState<{selection?:ReferenceSelection}>();
  const {result}=plan,offer=result.offers[0];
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
      <div className="qfp-badges"><span>{title}</span>{label && <span>{label}</span>}{otherDate(plan)&&<span>其他日期</span>}</div>
      <div className="qfp-heading">
        <AirlineLogos segments={outbound} offered={offer.airlineLogo}/>
        <div><strong>{route}</strong><span>{dates}</span></div>
      </div>
      <FlightItineraryCard key={fields.itinerary} fields={fields} actions={!listMode &&
        <SaveProjectFlight compact className="qfc-primary" receipt={receipt} fields={fields}/>}/>
      {(canSearch || selection) && <div className="qfp-search">
        {canSearch && <button type="button" onClick={()=>open({})}>查看航班 <Icon name="arrow-right" size={13}/></button>}
        {selection && <button type="button" onClick={()=>open({selection})}>选这班 <Icon name="arrow-right" size={13}/></button>}
      </div>}
      {dialog && <CheckFlightDialog fields={search} onSave={onSave} reference={reference || result}
        initialSelection={dialog.selection} onClose={()=>open(undefined)}/>}
    </article>;
}

export function FlightReplyPlans({data,receipt,inline,inbound}:{
  inbound:ReadonlySet<Plan>;
  data:Omit<FlightReplyPresentation,'plans'> & {plans:ReplyPlan[]};receipt:TravelReply;inline:boolean;
}) {
  const rail=useRef<HTMLDivElement>(null);
  const comparison=useRef<HTMLDetailsElement>(null);
  const [compare,setCompare]=useState(false);
  const [carrier,setCarrier]=useState('');
  const many=data.plans.length>2 || inbound.size>0 && inbound.size<data.plans.length;
  const listMode=many && !compare;
  const airlines=[...new Set(data.plans.flatMap(p=>bounds(p).flatMap(legs=>legs.map(s=>s.airline).filter(Boolean))))];
  const filter=many && airlines.includes(carrier)?carrier:'';
  const [bound,setBound]=useState('');
  const matching=data.plans.map((plan,index)=>{
    const offer=plan.result.offers[0];
    const direction=offer.returnSegments?'往返':inbound.has(plan)?'返程':'去程';
    return {plan,index,direction};
  }).filter(({plan})=>!filter || bounds(plan).some(legs=>legs.some(s=>s.airline===filter)));
  const groups=Array.from(new Set(matching.map(p=>p.direction)));
  const split=many && groups.length>1 && inbound.size>0;
  const current=split && groups.includes(bound)?bound:'';
  const visible=matching.filter(p=>!current || p.direction===current);
  const [edges,setEdges]=useState({start:true,end:true});
  useEffect(()=>{
    if(listMode)return;
    const list=rail.current!;
    list.scrollLeft=0;
    function update(){
      const start=list.scrollLeft<1,end=list.scrollWidth-list.clientWidth-list.scrollLeft<1;
      setEdges(old=>old.start===start && old.end===end?old:{start,end});
    }
    const observer=new ResizeObserver(update);
    observer.observe(list);
    list.addEventListener('scroll',update);
    return ()=>{observer.disconnect();list.removeEventListener('scroll',update);};
  },[data.plans.length,listMode,filter,current]);
  function move(direction:number){
    const list=rail.current!;
    const options=list.querySelectorAll<HTMLElement>('.qfp-option');
    if(options.length>1)list.scrollBy({left:direction*(options[1].offsetLeft-options[0].offsetLeft)});
  }
  function show(i:number){
    if(comparison.current)comparison.current.open=false;
    setCarrier('');setBound('');
    requestAnimationFrame(()=>{
      const row=rail.current?.querySelectorAll<HTMLDetailsElement>('.qfp-schedule-row')[i];
      if(row)row.open=true;
      const target=row?.querySelector('summary') || rail.current?.querySelectorAll<HTMLElement>('.qfp-option')[i];
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
    });
  }
  const sources=[...new Set(data.plans.flatMap(p=>p.sources.map(s=>s.label+' '+s.url)))];
  return <SaveProjectFlightScope>
    <section className="qfp-plans" aria-label="航班方案">
      {many && <div className="qfp-switch">
        <strong>本次查到 {visible.length}{filter||current?' / '+data.plans.length:''} 个方案</strong>
        {airlines.length>1&&<select aria-label="筛选航空公司" value={filter} onChange={e=>{setCarrier(e.target.value);setBound('');}}>
          <option value="">全部航司</option>
          {airlines.map(name=><option key={name}>{name}</option>)}
        </select>}
        <button type="button" className="qfc-light" onClick={()=>setCompare(!compare)}>
          {compare?'全部班次':'并排对比'}
        </button>
      </div>}
      {split && <div className="qfp-bounds" role="group" aria-label="按行程筛选">
        {['',...groups].map(label=><button type="button" key={label} aria-pressed={label===current} onClick={()=>setBound(label)}>
          {label||'全部'} {matching.filter(row=>!label||row.direction===label).length}
        </button>)}
      </div>}
      {!listMode && (!edges.start || !edges.end) && <div className="qfp-navigation">
        {!many && <span>{visible.length} 个航班方案</span>}
        <button type="button" aria-label="上一方案" disabled={edges.start} onClick={()=>move(-1)}><Icon name="chevron-left" size={15}/></button>
        <button type="button" aria-label="下一方案" disabled={edges.end} onClick={()=>move(1)}><Icon name="chevron-right" size={15}/></button>
      </div>}
      <div className={listMode?'qfp-schedule':'qfp-rail'} ref={rail}>
        {visible.map(({plan,index,direction},i)=>{
          const key=plan.title+'|'+index;
          const fields=planFields(plan,data);
          fields.direction=direction;
          const card=<PlanCard key={key} plan={plan} fields={fields} receipt={receipt} inline={inline} listMode={listMode}/>;
          if(!listMode)return card;
          const start=inbound.size>0 && direction!==visible[i-1]?.direction;
          return <div key={key} className="qfp-choice">
            {start && <strong className="qfp-group-heading">{direction}</strong>}
            <ScheduleRow plan={plan}>{card}</ScheduleRow>
            <SaveProjectFlight compact className="qfc-light qfp-collect" receipt={receipt} fields={fields}/>
          </div>;
        })}
      </div>
      {data.comparisons.length>0 && <details ref={comparison} className="qfp-more">
        <summary>全部比价 · {data.comparisons.length} 项 <Icon name="chevron-down" size={14}/></summary>
        <FareComparison data={data} receipt={receipt} show={show}/>
      </details>}
      {data.recommendation && <details className="qfp-advice">
        <summary>选班建议 <Icon name="chevron-down" size={14}/></summary>
        <div><strong>Agent 建议</strong><SaveProjectFlight receipt={receipt}
          material={{title:'航班建议',body:[data.conditions,data.recommendation,...sources,...data.caveats].filter(Boolean).join('\n')}}/></div>
        <QuoteText text={data.recommendation}/>
      </details>}
    </section>
  </SaveProjectFlightScope>;
}
