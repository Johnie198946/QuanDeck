import {safeDiscussionUrl} from '../../src/data/discussion';
import type {FlightReceipt} from '../../src/data/receiptFlightCollection';
import type {FlightPriceReference} from '../../src/data/receiptFlightResults';
import {SaveProjectFlight,SaveProjectFlightScope} from './SaveProjectFlight';
import {quoteProvider} from './flightReferenceSelection';
import {AtlasModeIcon} from './routeAtlasModes';
import './flight-price-references.css';

export type FlightReferenceRow=FlightPriceReference & {queryDate?:string;queryReturnDate?:string};

// Older receipts put the carrier and quoted travel dates in the leading clause.
// Never borrow search dates or treat a page's publication date as a travel date.
function referenceMeta(row:FlightReferenceRow) {
  let detail=row.detail?.trim()??'';
  const prefix=detail.match(/^([^，。；;、\s]{1,16}航空|香港快运|国泰|港航|国航|东航|南航|深航|海航)\s*参考价(?:[；;，。\s]+|$)/);
  const airline=row.airline||prefix?.[1];
  if(prefix && airline===prefix[1])detail=detail.slice(prefix[0].length);
  let {date,returnDate}=row;
  let sample=false;
  const dates=detail.match(/^(实际日期为|其中一组日期为|日期为)?\s*(\d{4}-\d\d-\d\d|\d{1,2}月\d{1,2}日)(?:\s*(?:去[、，]|至|到|[-–—~～])\s*(\d{4}-\d\d-\d\d|(?:\d{1,2}月)?\d{1,2}日)回?)?(?:出发日期参考价|出发|参考价)?(?:[，。；;]|$)/);
  if(dates&&((!date&&!returnDate)||(date===dates[2]&&returnDate===dates[3]))){
    sample=dates[1]==='其中一组日期为';
    date=dates[2];
    returnDate=dates[3]?.match(/^\d+日$/)?(date.match(/^\d+月/)?.[0]??'')+dates[3]:dates[3];
    detail=detail.slice(dates[0].length).trim();
  }
  function differs(value?:string,query?:string){
    if(!value||!query)return false;
    const md=value.match(/^(\d+)月(\d+)日$/);
    return md?Number(md[1])!==Number(query.slice(5,7))||Number(md[2])!==Number(query.slice(8)):value!==query;
  }
  // An isolated fare in a round trip can describe the inbound leg.
  const other=/并非指定日期|非查询日期|^其他日期(?:报价|参考价|[，。；;]|$)/.test(detail)
    || differs(returnDate,row.queryReturnDate)
    || (differs(date,row.queryDate) && (!row.queryReturnDate||!!returnDate||differs(date,row.queryReturnDate)));
  if(other)detail=detail.replace(/^并非指定日期[。；;，]?\s*/,'');
  const range=[date,returnDate].filter(Boolean).join(' – ');
  const when=sample?'其中一组 '+range:returnDate&&!date?'返程 '+range:range;
  return {detail,airline,when,other};
}

function ReferenceRow({item,receipt}:{item:FlightReferenceRow;receipt?:FlightReceipt}) {
  const {detail,airline,when,other}=referenceMeta(item);
  const url=safeDiscussionUrl(item.sourceUrl);
  const summary=<>
    <span className="qfc-reference-caption">
      <span>{item.route}</span>
      {(airline||when||other)&&<small>
        {airline&&!item.route.includes(airline)&&<span>{airline}</span>}
        {when&&!item.route.includes(when)&&<span>{when}</span>}
        {other&&<span className="qfc-reference-mismatch">其他日期</span>}
      </small>}
    </span>
    <span className="qfc-offer-price"><strong>{item.fare}</strong></span>
  </>;
  const canSave=receipt?.projectId&&receipt.taskId;
  if(!detail&&!url&&!canSave)return <div className="qfc-fare-reference"><div className="qfc-reference-summary">{summary}</div></div>;
  return <details className="qfc-fare-reference">
    <summary className="qfc-reference-summary">{summary}</summary>
    <div className="qfc-agent-detail">
      {detail&&<span>{detail}</span>}
      {url&&<a href={url} target="_blank" rel="noreferrer">{quoteProvider(url)} · 查看来源 ↗</a>}
      {canSave&&<SaveProjectFlight receipt={receipt} material={{
        title:item.route,body:[item.route,item.fare,item.airline,item.date,item.returnDate,item.detail,url].filter(Boolean).join('\n'),
      }}/>}
    </div>
  </details>;
}

export function FlightPriceReferences({rows,receipt}:{rows:FlightReferenceRow[];receipt?:FlightReceipt}) {
  if(!rows.length)return null;
  const matching:FlightReferenceRow[]=[],others:FlightReferenceRow[]=[];
  for(const row of rows)(referenceMeta(row).other?others:matching).push(row);
  const renderRow=(item:FlightReferenceRow,index:number)=>
    <ReferenceRow key={[item.route,item.fare,item.date,index].join('|')} item={item} receipt={receipt}/>;
  return <section className="qfc-ticket qfc-agent qfc-price-references" aria-label="参考票价">
    <header><AtlasModeIcon mode="flight" size={17}/><strong>参考票价</strong><span>这些报价未提供具体班次</span></header>
    <SaveProjectFlightScope><div className="qfc-reference-list">
      {matching.map(renderRow)}
      {!!others.length && <details className="qfc-other-dates">
        <summary>其他日期的参考价 · {others.length} 条</summary>
        {others.map(renderRow)}
      </details>}
    </div></SaveProjectFlightScope>
  </section>;
}
