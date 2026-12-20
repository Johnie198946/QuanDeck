import {useState} from 'react';
import {AtlasModeIcon} from './routeAtlasModes';
import {CheckFlightDialog} from './CheckFlight';
import {ReceiptFlightOptions,receiptSearchFields} from './ReceiptFlightOptions';
import {airportNames} from './flightItinerary';
import {type ReferenceSelection} from './flightReferenceSelection';
import type {FlightReceipt} from '../../src/data/receiptFlightCollection';
import {SaveProjectFlightScope} from './SaveProjectFlight';
import type {ReceiptFlightResults} from '../../src/data/receiptFlightResults';

type Fields=Record<string,string>;

export function ReceiptFlightCards({result,receipt,onSave,inline=false,savedQuery=false}:{result:ReceiptFlightResults;receipt?:FlightReceipt;inline?:boolean;savedQuery?:boolean;onSave?:(fields:Fields)=>Promise<boolean>}) {
  const [page,setPage]=useState<{selection?:ReferenceSelection;manual?:Fields}>();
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
  const options=<ReceiptFlightOptions result={result} receipt={receipt} pick={inline?undefined:selection=>setPage({selection})} choose={openManual}/>;
  return <section className={'qfc-ticket qfc-agent'+(inline?' qfc-inline-preview':'')} aria-label={title}>
    <header>
      <AtlasModeIcon mode="flight" size={17}/><strong>{title}</strong>
      {route && <span>{route}</span>}
      {result.date && <time dateTime={result.date}>{result.date} 出发</time>}
      {sharedReturn && (returnFrom!==fields.to || returnTo!==fields.from) && <span>{airportNames[returnFrom] || returnFrom} → {airportNames[returnTo] || returnTo}</span>}
      {result.returnDate && <time dateTime={result.returnDate}>{result.returnDate} 返程</time>}
    </header>
    {!result.offers.length && result.queryText && <div className="qfc-agent-query">{result.queryText}</div>}
    {receipt?.projectId && receipt.taskId && result.offers.length ? <SaveProjectFlightScope>{options}</SaveProjectFlightScope> : options}
    {(inline&&savedQuery||result.checkedAt)&&<small className="qfc-saved-query">{[savedQuery?'已保存的查询':'',
      result.checkedAt?'查价于 '+new Date(result.checkedAt).toLocaleString('zh-CN'):undefined].filter(Boolean).join(' · ')}</small>}
    {!inline && canOpen && <button className="qfc-light" type="button" onClick={()=>setPage({})}>{result.offers.length>3?'查看全部 '+result.offers.length+' 个航班':'查看航班'}</button>}
    {page&&<CheckFlightDialog fields={page.manual??fields} onSave={onSave}
      initialManual={Boolean(page.manual)} initialSelection={page.selection} reference={result} onClose={()=>setPage(undefined)}/>}
  </section>;
}
