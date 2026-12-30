import {useState} from 'react';
import {AtlasModeIcon} from './routeAtlasModes';
import {CheckFlightDialog} from './CheckFlight';
import {FlightAdvice,ReceiptFlightOptions,receiptSearchFields} from './ReceiptFlightOptions';
import {airportNames} from './flightItinerary';
import {type ReferenceSelection} from './flightReferenceSelection';
import type {FlightReceipt} from '../../src/data/receiptFlightCollection';
import {SaveProjectFlightScope} from './SaveProjectFlight';
import type {AgentFlightCard,ReceiptFlightResults} from '../../src/data/receiptFlightResults';
import {displayFlights,flightChoice,previewFlights,type FlightChoice,type FlightPreference} from '../../src/data/flightChoices';

type Fields=Record<string,string>;

export function TravelFlightList({cards,inline=false,preference,recommend=false,afterWork=false}:{
  cards:AgentFlightCard[];inline?:boolean;preference?:FlightPreference;recommend?:boolean;afterWork?:boolean;
}){
  const ranked=inline?undefined:flightChoice(cards,preference,afterWork);
  const choice=recommend?ranked:undefined;
  const first=ranked&&cards.find(card=>card.offers.includes(ranked.pick));
  const ordered=inline?previewFlights(cards):first?[first,...cards.filter(c=>c!==first)]:cards;
  return <div className="qfc-travel-list">
    {choice&&<FlightAdvice choice={choice}/>}
    {ordered.map((card,index)=><ReceiptFlightCards key={[card.from,card.to,card.date,index].join('-')} choice={choice}
      first={ranked?.pick} preference={preference} afterWork={afterWork}
      limit={4} inline={inline} result={{...card,directOnly:!!card.directOnly}}/>)}
  </div>;
}

export function ReceiptFlightCards({result,receipt,onSave,inline=false,savedQuery=false,choice,limit,first,preference,afterWork}:{result:ReceiptFlightResults;receipt?:FlightReceipt;
  first?:FlightChoice['pick'];preference?:FlightPreference;afterWork?:boolean;
  inline?:boolean;savedQuery?:boolean;choice?:FlightChoice;limit?:number;onSave?:(fields:Fields)=>Promise<boolean>}) {
  const [page,setPage]=useState<{selection?:ReferenceSelection;manual?:Fields}>();
  const [expanded,setExpanded]=useState(false);
  const route=[result.from,result.to].map(p=>p&&airportNames[p]?airportNames[p]:p).filter(Boolean).join(' → ');
  const inbound=result.offers[0]?.returnSegments;
  const returnFrom=inbound?.[0]?.from, returnTo=inbound?.at(-1)?.to;
  const sharedReturn=returnFrom && returnTo && result.offers.every(o=>
    o.returnSegments?.[0]?.from===returnFrom && o.returnSegments.at(-1)?.to===returnTo);
  const title=result.directOnly?'直飞航班':result.offers.length?'航班选项':'航班查询';
  const fields=receiptSearchFields(result);
  // The search form supports one airport pair. Keep open-jaw quotes in the receipt.
  const canOpen=result.offers.length>0 && fields.from && fields.to && fields.from!==fields.to && fields.date &&
    result.offers.every(({segments,returnSegments})=>
      (!segments || (segments[0]?.from===fields.from && segments.at(-1)?.to===fields.to)) &&
      (!returnSegments || (fields.end && returnSegments[0]?.from===fields.to && returnSegments.at(-1)?.to===fields.from)));
  const openManual=onSave?(fields:Fields)=>setPage({manual:fields}):undefined;
  const rows=limit&&!inline?displayFlights(result,first,preference,afterWork):result.offers;
  const extra=limit?Math.max(0,rows.length-limit):0;
  const options=<ReceiptFlightOptions result={{...result,offers:extra&&!expanded?rows.slice(0,limit):rows}} receipt={receipt}
    tagFor={o=>choice?.pick===o?'推荐':choice?.lowest?.has(o)?'最低价':undefined}
    pick={inline?undefined:selection=>setPage({selection})} choose={openManual}/>;
  return <section className={'qfc-ticket qfc-agent'+(inline?' qfc-inline-preview':'')} aria-label={title}>
    <header>
      <AtlasModeIcon mode="flight" size={17}/><strong>{title}</strong>
      {route && <span>{route}</span>}
      {result.date && <time dateTime={result.date}>{result.date} 出发</time>}
      {sharedReturn && (returnFrom!==fields.to || returnTo!==fields.from) && <span>{airportNames[returnFrom] || returnFrom} → {airportNames[returnTo] || returnTo}</span>}
      {result.returnDate && <time dateTime={result.returnDate}>{result.returnDate} 返程</time>}
      {!!limit&&rows.length>1&&<span className="qfc-total">{rows.length} 个方案</span>}
    </header>
    {!result.offers.length && result.queryText && <div className="qfc-agent-query">{result.queryText}</div>}
    {receipt?.projectId && receipt.taskId && result.offers.length ? <SaveProjectFlightScope>{options}</SaveProjectFlightScope> : options}
    {extra>0&&<button className="qfc-expand" type="button" aria-expanded={expanded} onClick={()=>setExpanded(open=>!open)}>
      {expanded?'收起航班':'再看 '+extra+' 个方案'}</button>}
    {(inline&&savedQuery||result.checkedAt)&&<small className="qfc-saved-query">{[savedQuery?'已保存的查询':'',
      result.checkedAt?(result.offers.some(o=>o.price||o.startingPrice||o.referenceFare)||result.references?.length?'查价于 ':'时刻核对于 ')+new Date(result.checkedAt).toLocaleString('zh-CN'):undefined].filter(Boolean).join(' · ')}</small>}
    {!inline && canOpen && <button className="qfc-light" type="button" onClick={()=>setPage({})}>{extra?'筛选与排序':result.offers.length>3?'查看全部 '+result.offers.length+' 个航班':'查看航班'}</button>}
    {page&&<CheckFlightDialog fields={page.manual??fields} onSave={onSave}
      initialManual={Boolean(page.manual)} initialSelection={page.selection} reference={result} onClose={()=>setPage(undefined)}/>}
  </section>;
}
