import type {ReactNode} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {referenceLabel} from '../../src/data/flightReferenceFare';
import {fareText,flightCabins,type ItinerarySnapshot,type FlightQuoteInfo} from './flightItinerary';

export const quotePrice=(price:number,currency:string)=>currency==='CNY'
  ? '¥'+price.toLocaleString('zh-CN',{maximumFractionDigits:2}):fareText(price,currency);

export function FlightQuoteFooter({fields,quote,fare,children}:{
  fields:Record<string,string>;quote:FlightQuoteInfo;fare?:ItinerarySnapshot['fare'];children?:ReactNode;
}) {
  const amount=fare||quote.referenceFare;
  const conditions=[fields.adults && fields.adults+' 成人',flightCabins[Number(fields.cabin)-1],
    !fare&&quote.referenceFare?referenceLabel(quote.referenceFare):typeof fare?.priceBasis==='string'?fare.priceBasis:undefined].filter(Boolean);
  const details=[quote.conditions,...quote.notes,...quote.caveats].filter(Boolean);
  return <div className="qft-quote">
    <div className="qft-price-row">
      <div>
        <div className="qft-total"><strong>{amount?quotePrice(amount.price,amount.currency):'价格待核对'}</strong>
          <span>{fields.collectionStatus==='saved'?'已收藏 · ':''}未预订</span>
        </div>
        <div>{conditions.join(' · ')}</div>
      </div>
      {children}
    </div>
    {(quote.sources.length>0 || details.length>0) && <div className="qft-quote-links">
      {quote.sources.map(({url,label},i)=><a key={i} href={url} target="_blank" rel="noreferrer">{label}<Icon name="external" size={12}/></a>)}
      {details.length>0 && <details>
        <summary>报价说明{quote.notes.length?'与备选':''} <Icon name="chevron-down" size={13}/></summary>
        <div>{details.map((line,i)=><div key={i}>{line}</div>)}</div>
      </details>}
    </div>}
  </div>;
}
