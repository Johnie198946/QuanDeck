import {useState} from 'react';
import type {TravelReply} from '../../src/data/noteFlightReferences';
import {SaveProjectFlight,SaveProjectFlightScope} from './SaveProjectFlight';
import {AtlasModeIcon} from './routeAtlasModes';
import {CheckFlightDialog} from './CheckFlight';
import {ReceiptFlightOptions,receiptSearchFields} from './ReceiptFlightOptions';
import {airportNames} from './flightItinerary';
import {quoteProvider, type ReferenceSelection} from './flightReferenceSelection';
import {safeDiscussionUrl} from '../../src/data/discussion';
import type {FlightPriceReference,ReceiptFlightResults} from '../../src/data/receiptFlightResults';

type Fields=Record<string,string>;
function PriceReference({item,source,compact,receipt}:{receipt?:TravelReply;item:FlightPriceReference;source?:string;compact:boolean}) {
  const url=safeDiscussionUrl(item.sourceUrl || source);
  const summary=<>
      <span>{item.route}</span>
      <span className="qfc-offer-price"><strong>{item.fare}</strong><small>参考价</small></span>
  </>;
  const collect=receipt?.projectId && receipt.taskId && <SaveProjectFlight receipt={receipt} material={{
    title:item.route,body:[item.route,item.fare,item.detail,url].filter(Boolean).join('\n'),
  }}/>;
  const detail=(item.detail || url || collect) && <div className="qfc-agent-detail">
      {item.detail && <span>{item.detail}</span>}
      {url && <a href={url} target="_blank" rel="noreferrer">{quoteProvider(url)} · 查看来源 ↗</a>}
      {collect}
  </div>;
  if(compact && detail)return <details className="qfc-fare-reference">
    <summary className="qfc-reference-summary">{summary}</summary>
    {detail}
  </details>;
  return <div className="qfc-fare-reference">
    <div className="qfc-reference-summary">{summary}</div>
    {detail}
  </div>;
}

export function ReceiptFlightCards({result,onSave,inline=false,savedQuery=false,receipt}:{receipt?:TravelReply;result:ReceiptFlightResults;inline?:boolean;savedQuery?:boolean;onSave?:(fields:Fields)=>Promise<boolean>}) {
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
  return <section className={'qfc-ticket qfc-agent'+(inline?' qfc-inline-preview':'')} aria-label={title}>
    <header>
      <AtlasModeIcon mode="flight" size={17}/><strong>{title}</strong>
      {route && <span>{route}</span>}
      {result.date && <time dateTime={result.date}>{result.date} 出发</time>}
      {sharedReturn && (returnFrom!==fields.to || returnTo!==fields.from) && <span>{airportNames[returnFrom] || returnFrom} → {airportNames[returnTo] || returnTo}</span>}
      {result.returnDate && <time dateTime={result.returnDate}>{result.returnDate} 返程</time>}
    </header>
    {!result.offers.length && result.queryText && <div className="qfc-agent-query">{result.queryText}</div>}
    {!!result.references?.length && <SaveProjectFlightScope><div className="qfc-reference-list">
      {result.references.map((item,index,rows)=><PriceReference receipt={receipt} key={index} item={item} source={result.sourceUrl} compact={rows.length>1}/>)}
    </div></SaveProjectFlightScope>}
    <ReceiptFlightOptions result={result} compact pick={inline?undefined:selection=>setPage({selection})} choose={openManual}/>
    {inline&&(savedQuery||result.checkedAt)&&<small className="qfc-saved-query">{[savedQuery?'已保存的查询':'',
      result.checkedAt?'查价于 '+new Date(result.checkedAt).toLocaleString('zh-CN'):undefined].filter(Boolean).join(' · ')}</small>}
    {!inline && canOpen && <button className="qfc-light" type="button" onClick={()=>setPage({})}>{result.offers.length>3?'查看全部 '+result.offers.length+' 个航班':'查看航班'}</button>}
    {page&&<CheckFlightDialog fields={page.manual??fields} onSave={onSave}
      initialManual={Boolean(page.manual)} initialSelection={page.selection} reference={result} onClose={()=>setPage(undefined)}/>}
  </section>;
}
