import {publicImageLink as publicLink} from './publicImageLink';

export interface FlightQuote {price:number;currency:string;sourceUrl:string;priceBasis?:string}

// A tool endpoint or checkout session is not a public quote source.
export function tripFareLink(value?:string) {
  const href=publicLink(value);
  if(!href)return;
  const url=new URL(href);
  if(!/(^|\.)trip\.com$/i.test(url.hostname) || url.hostname==='ext-agent-api.trip.com' ||
    /\/mcp(?:\/|$)/i.test(url.pathname) || [...url.searchParams.keys()].some(key=>
      /auth|token|secret|password|credential|session|signature|key|^sig$|^code$|^x-amz-/i.test(key)))return;
  url.hash='';
  return url.href;
}

// Result pages may format the amount as "¥12,345". Require the currency
// reported by the site and never infer it from the locale or the hostname.
function displayedAmount(value:unknown,unit:string) {
  if(typeof value==='number')return value;
  if(typeof value!=='string'||value.length>40)return;
  const match=/^(?:([A-Z]{3}|HK\$|US\$|[¥￥])\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if(!match)return;
  const mark=match[1];
  if(mark&&mark!==unit&&!(mark==='HK$'&&unit==='HKD')&&!(mark==='US$'&&unit==='USD')&&
    !(/[¥￥]/.test(mark)&&['CNY','JPY'].includes(unit)))return;
  return Number(match[2].replace(/,/g,'')+'.'+(match[3]||'0'));
}

// A displayed amount belongs to a particular result row, outside selectable
// fares. A bare yen sign, a discount or a search-page URL alone is not a fare.
export const invalidFareBasis=(basis:string)=>
  /差价|差額|差额|补差|補差|优惠|折扣|节省|另加|加价|日历|日曆|航线起价|全站|参考区间|discount|surcharge|calendar|save\b/i.test(basis);

export function readReferenceFare(raw:unknown,fallbackUrl?:string):FlightQuote|undefined {
  if(!raw||typeof raw!=='object')return;
  const {price:value,currency,sourceUrl,priceBasis}=raw as Partial<FlightQuote>;
  const url=publicLink(sourceUrl??fallbackUrl);
  const unit=typeof currency==='string'?currency.trim().toUpperCase():'';
  const price=displayedAmount(value,unit);
  if(!url||!Number.isFinite(price)||!price||price<=0||price>999999999||
    !/^[A-Z]{3}$/.test(unit)||unit==='XXX'||unit==='TBD')return;
  const basis=typeof priceBasis==='string'?priceBasis.trim():'';
  if(basis.length>60||invalidFareBasis(basis))return;
  return {price,currency:unit,sourceUrl:url,priceBasis:basis||'网页展示价'};
}

export function unpairedBasis(basis=''){
  if(/单程|返程未选|返程不限时段|one[ -]?way/i.test(basis))return basis;
  const party=/每人|单人|per (?:adult|person)/i.test(basis)?'每人':basis.match(/\d+\s*人/)?.[0]||'';
  return party+'往返 · 返程未选';
}

export function referenceLabel(quote:FlightQuote){
  const [basis, ...detail]=(typeof quote.priceBasis==='string'?quote.priceBasis:'').split('·').map(s=>s.trim())
    .filter(s=>s&&s!=='网页展示价'&&s!=='参考价');
  const name=basis?.replace(/(?:网页)?参考价$/,'')||'';
  return [name+'参考价',...detail].join(' · ');
}
