import {createPortal} from 'react-dom';
import {matchingReturns,quoteLabel,type ReferenceSelection,type SelectedFlight,type SourcedFare} from './flightReferenceSelection';
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { desktopHost, type FlightFare, type FlightOffer, type FlightQuery, type FlightServiceStatus } from '../../src/integration/desktop';
import './flight-booking.css';
import {AtlasModeIcon} from './routeAtlasModes';
import {FlightSegments} from './FlightSegments';
import {AirlineLogos} from './AirlineLogo';
import {FlightOptionRow} from './FlightOptionRow';
import {FlightSearchForm, type FlightSearchDraft} from './FlightSearchForm';

import {airportNames as airports, flightCabins as cabins, boundFromOffer, durationText as duration, fareText as money, savedFlightFields, type SavedBound} from './flightItinerary';
import {flightSearchLinks} from '../../src/data/flightSearchLinks';
import type {ReceiptFlightResults} from '../../src/data/receiptFlightResults';
import {ReceiptFlightOptions,receiptSearchFields} from './ReceiptFlightOptions';
const initialRoute = { from:'HKG', to:'DXB' };
const code = (value: string) => value.trim().split(/\s/)[0].toUpperCase();
const name = (code: string) => airports[code] || code;
const validAirport = (value: string) => /^[A-Z]{3}$/.test(value);
const time = (value: string) => value.slice(11, 16);
function localDate(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
}
export function savedFlightSearch(fields: Record<string,string>) {
  const from=code(fields.from||''), to=code(fields.to||''), date=fields.date?.slice(0,10), returnDate=fields.end?.slice(0,10);
  if (!validAirport(from) || !validAirport(to) || from===to || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date<localDate() ||
      (returnDate && (!/^\d{4}-\d{2}-\d{2}$/.test(returnDate) || returnDate<date))) return;
  const query={from,to,date,returnDate,adults:Number(fields.adults)||1,cabin:Number(fields.cabin)||1};
  return flightSearchLinks({...query,nonstop:fields.directOnly==='true'});
}

function exampleFlights(query: FlightQuery): FlightOffer[] {
  const rows = [
    { id:'demo-a', airline:'示例航司 A', number:'示例 A1', leave:'10:00', land:'14:35', minutes:515, price:2900, via:'' },
    { id:'demo-b', airline:'示例航司 B', number:'示例 B1', leave:'09:00', land:'19:00', minutes:840, price:2200, via:'DOH' },
  ];
  return rows.map(({id, airline, number, leave, land, minutes, price, via}) => {
    const departure = query.date+' '+leave, arrival = query.date+' '+land;
    return {id, airline, number, departure, arrival, minutes, price, currency:'CNY', stops:via ? 1 : 0, segments:via ? [
      {airline,number,from:query.from,to:via,departure,arrival:query.date+' 15:00'},
      {airline,number:'示例 B2',from:via,to:query.to,departure:query.date+' 17:00',arrival},
    ] : [{airline,number,from:query.from,to:query.to,departure,arrival}]};
  });
}
function exampleFares(offer: SelectedFlight): FlightFare[] {
  return [
    {id:'demo-basic',provider:offer.airline,name:'基础经济舱',price:offer.price,currency:offer.currency,baggage:['含 1 件手提行李','托运行李另购'],billingCurrencies:[],canBook:false},
    {id:'demo-flex',provider:offer.airline,name:'灵活经济舱',price:offer.price+450,currency:offer.currency,baggage:['含 1 件手提行李','含 1 件托运行李'],billingCurrencies:[],canBook:false},
  ];
}

const flightDate=(value:string)=>new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric',weekday:'short'}).format(new Date(value.slice(0,10)+'T12:00:00'));
const dayDifference=(from:string,to:string)=>Math.round((Date.parse(to.slice(0,10))-Date.parse(from.slice(0,10)))/86400000);
function FlightBoundRow({bound,label}:{bound:SavedBound;label:string}){
  const legs=bound.segments,first=legs[0],last=legs[legs.length-1];
  const overnight=legs.slice(1).some((s,i)=>s.departure.slice(0,10)>legs[i].arrival.slice(0,10));
  return <article className="qd-flight-row qd-flight-itinerary-row">
    <div className="qd-itinerary-leg-head"><strong><AtlasModeIcon mode="flight" size={14}/>{label}</strong>{bound.minutes!==undefined&&<small>总时长 {duration(bound.minutes)}</small>}</div>
    <details><summary>
      <span className="qd-itinerary-airline"><AirlineLogos segments={legs} offered={bound.airlineLogo}/><small>{first.airline||first.number}</small></span>
      <span className="qd-itinerary-airport"><span className="qfc-mobile-logo"><AirlineLogos segments={legs} offered={bound.airlineLogo}/></span><strong>{first.from}</strong><span>{airports[first.from]}</span><small>{time(first.departure)} · {first.departure.slice(5,10)}</small></span>
      <Icon name="arrow-right" size={19}/>
      <span className="qd-itinerary-airport"><strong>{last.to}</strong><span>{airports[last.to]}</span><small>{time(last.arrival)} · {last.arrival.slice(5,10)}</small></span>
      <span className="qd-itinerary-stops"><small>{legs.length>1?(legs.length-1)+' 次中转':'直飞'}</small>{overnight&&<small>过夜转机</small>}</span>
      <Icon className="qd-flight-chevron" name="chevron-down" size={15}/>
    </summary><FlightSegments segments={legs}/></details>
  </article>;
}
function FlightRow({offer,bound,itinerary,tag,price,footer}:{offer:SelectedFlight;bound?:string;itinerary?:boolean;tag?:string;price?:string;footer?:React.ReactNode}){
  if(itinerary)return <FlightBoundRow bound={boundFromOffer(offer)} label={bound||'去程'}/>;
  const start=offer.segments[0],end=offer.segments[offer.segments.length-1];
  const days=dayDifference(offer.departure,offer.arrival);
  return <FlightOptionRow carriers={offer.segments} offeredLogo={offer.airlineLogo} date={flightDate(offer.departure)}
    bound={bound||'去程'} times={time(offer.departure)+'–'+time(offer.arrival)} dayOffset={days}
    carrier={[offer.airline,offer.number].filter(Boolean).join(' · ')} duration={offer.minutes===undefined?'':duration(offer.minutes)} route={start.from+'–'+end.to}
    stops={offer.stops?offer.stops+' 次中转':'直飞'} via={offer.segments.slice(0,-1).map(s=>s.to).join(' · ')}
    price={price?money(offer.price,offer.currency):undefined} priceBasis={price} tag={tag}>
    <FlightSegments segments={offer.segments}/>{footer}
  </FlightOptionRow>;
}

function PriceDetails({fare}:{fare:SourcedFare}) {
  return <dl className="qd-fare-price-details">
    <div><dt>航班报价</dt><dd>{money(fare.price,fare.currency)}</dd></div>
    <div><dt>税费明细</dt><dd>{/含税/.test(fare.priceBasis||'')?'已含税，来源未拆分':'来源未列明'}</dd></div>
    {fare.priceBasis&&<div><dt>报价口径</dt><dd>{fare.priceBasis}</dd></div>}
  </dl>;
}

function CurrencyNote({fare}:{fare:FlightFare}) {
  const currencies = [...new Set(fare.billingCurrencies)].filter(code=>code!==fare.currency);
  if(!currencies.length)return null;
  return <p className="qd-fare-currency"><Icon name="alert" size={16}/>
    <span>报价以 {fare.currency} 显示。{currencies.length>0 && `供应商另有 ${currencies.join('、')} 报价。`}实际扣款金额和币种以结账页为准。</span>
  </p>;
}

function FlightServiceSettings() {
  const host = desktopHost();
  const [status,setStatus] = useState<FlightServiceStatus>();
  const [key,setKey] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(()=>{
    let active = true;
    void host?.flightServiceStatus?.().then(value=>{if(active)setStatus(value);}).catch(()=>{if(active)setError('暂时无法读取服务状态。');});
    return ()=>{active=false;};
  },[host]);
  async function change(remove: boolean) {
    setError(''); setBusy(true);
    try {
      const next = remove ? await host?.clearFlightServiceKey?.() : await host?.saveFlightServiceKey?.(key.trim());
      if (next) { setStatus(next); setKey(''); }
    } catch { setError('无法更新密钥，请检查格式和系统钥匙串。'); }
    finally { setBusy(false); }
  }
  if (!host?.flightServiceStatus) return null;
  return <details className="qd-flight-service">
    <summary>供应商报价设置{status?.configured?' · 已连接':''}</summary>
    <form className="qd-flight-actions" onSubmit={event=>{event.preventDefault();void change(false);}}>
      <label>SerpApi 密钥<input type="password" autoComplete="off" value={key} onChange={event=>setKey(event.target.value)}/></label>
      <button type="submit" disabled={busy||!key.trim()} className="qd-flight-primary">保存密钥</button>
      {status?.stored&&<button type="button" disabled={busy} className="qd-flight-link" onClick={()=>void change(true)}>清除本机密钥</button>}
    </form>
    {error&&<p role="alert">{error}</p>}
  </details>;
}

export function matchesSearch(fields:Record<string,string>,query:FlightQuery) {
  return fields.from===query.from && fields.to===query.to && fields.date?.slice(0,10)===query.date &&
    (fields.end?.slice(0,10)||'')===(query.returnDate||'') && (Number(fields.adults)||1)===(query.adults||1) &&
    (Number(fields.cabin)||1)===(query.cabin||1);
}

export function FlightSearch({fields,save,reference,chooseReference,initialSelection,reviewHeader}: {
  reviewHeader?:HTMLElement|null;
  fields: Record<string,string>; save?: (fields: Record<string,string>)=>void;
  initialSelection?:ReferenceSelection; reference?:ReceiptFlightResults; chooseReference?:(fields:Record<string,string>)=>void;
}) {
  const [from,setFrom]=useState(fields.from || '');
  const [to,setTo]=useState(fields.to || '');
  const [date,setDate]=useState(fields.date?.slice(0,10) || '');
  const [returnDate,setReturnDate]=useState(fields.end?.slice(0,10) || '');
  const [round,setRound]=useState(!!returnDate);
  const [adults,setAdults]=useState(Number(fields.adults) || 1);
  const [cabin,setCabin]=useState(Number(fields.cabin) || 1);
  const [query,setQuery]=useState<FlightQuery|undefined>(()=>initialSelection?{from:code(fields.from||''),to:code(fields.to||''),date:fields.date,returnDate:fields.end||undefined,adults,cabin}:undefined);
  const request=useRef(0);
  const [source,setSource]=useState<'provider'|'agent'|'web'>();
  const [foundReference,setFoundReference]=useState<ReceiptFlightResults>();
  const [searchStatus,setSearchStatus]=useState('');
  useEffect(()=>()=>{request.current++;},[]);
  const [outbound,setOutbound]=useState<FlightOffer[]>([]);
  const [returning,setReturning]=useState<FlightOffer[]>([]);
  const [leave,setLeave]=useState<SelectedFlight|undefined>(initialSelection?.offer);
  const [back,setBack]=useState<SelectedFlight>();
  const [publicReturns,setPublicReturns]=useState<ReferenceSelection[]>(()=>initialSelection?matchingReturns(reference,initialSelection,{from,to}):[]);
  const [fares,setFares]=useState<SourcedFare[]>(initialSelection?.fares||[]);
  const [fareId,setFareId]=useState(initialSelection?.fares[0]?.id||'');
  const [step,setStep]=useState<'search'|'return'|'fares'|'confirm'>(initialSelection?.returning?'return':initialSelection?'fares':'search');
  const [demo,setDemo]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [sort,setSort]=useState('best');
  const [maximumMinutes,setMaximumMinutes]=useState('');
  const [maxRows,setMaxRows]=useState(4);
  const [currencyFilter,setCurrencyFilter]=useState('');
  const [filter,setFilter]=useState('');
  const [direct,setDirect]=useState(fields.directOnly==='true');
  const [priceLimit,setPriceLimit]=useState('');
  const [timeAfter,setTimeAfter]=useState('');
  const fareGroup=useId();
  const draft = { from:code(from),to:code(to),date,returnDate:round ? returnDate : undefined,adults,cabin };
  const draftLinks=flightSearchLinks({...draft,nonstop:direct});
  const resultLinks=query?flightSearchLinks({...query,nonstop:direct}):undefined;
  const original=reference && matchesSearch(receiptSearchFields(reference),draft) ? reference : undefined;
  const visibleReference=demo || (source==='provider' && outbound.length) ? undefined : foundReference||original;
  const valid = validAirport(draft.from) && validAirport(draft.to) && draft.from!==draft.to && date>=localDate() && (!round || returnDate>=date);
  const selected = fares.find(fare=>fare.id===fareId);
  const fareGroups = new Map<string, SourcedFare[]>();
  for (const fare of fares) {
    const group = fareGroups.get(fare.provider);
    if (group) group.push(fare);
    else fareGroups.set(fare.provider, [fare]);
  }
  const cabinName = cabins[cabin-1];
  const host = desktopHost();
  const offers = step==='return' ? (publicReturns.length?publicReturns.map(choice=>choice.returning!):returning) : outbound;
  const currentQuery=query||draft;
  const referenceRows=step==='search' && visibleReference ? visibleReference.offers : undefined;
  const currencies=[...new Set((referenceRows||offers).map(o=>o.currency).filter((unit):unit is string=>!!unit))];
  const currencyScope=currencies.includes(currencyFilter)?currencyFilter:currencies.length===1?currencies[0]:'';
  // Money from different currencies or different party sizes cannot be compared numerically.
  const priceComparable=!!currencyScope && ((!referenceRows && !publicReturns.length) || (currentQuery.adults||1)===1);
  type Criteria={stops?:number;price?:number;currency?:string;departure?:string;durationMinutes?:number;minutes?:number;via?:string};
  function applyFilters<T extends Criteria>(rows:T[]) {
    const minutes=(row:T)=>row.durationMinutes??row.minutes??Infinity;
    return rows.filter(row=>{
      const departure=row.departure?.match(/(?:^|[ T])(\d{1,2}:\d{2})/)?.[1].padStart(5,'0');
      return (!direct || (row.stops===0 && !row.via)) && (!currencyScope || currencies.length===1 || row.currency===currencyScope)
        && (!priceComparable || !priceLimit || (row.price!==undefined && row.price<=Number(priceLimit)))
        && (!timeAfter || (!!departure && departure>=timeAfter)) && (!maximumMinutes || minutes(row)<=Number(maximumMinutes)*60);
    }).sort((a,b)=>sort==='minutes'?minutes(a)-minutes(b):sort==='price' && priceComparable?(a.price??Infinity)-(b.price??Infinity):0);
  }
  const filtered=applyFilters(offers), shownReferences=referenceRows&&applyFilters(referenceRows);
  const shownRows=shownReferences||filtered;
  const amounts=shownRows.flatMap(o=>o.price===undefined?[]:[o.price]);
  const lowest=priceComparable && amounts.length>1 && Math.min(...amounts)!==Math.max(...amounts)?Math.min(...amounts):undefined;
  function selectQuote(choice:ReferenceSelection) {
    setQuery(draft);setLeave(choice.offer);setBack(undefined);setFares(choice.fares);setFareId(choice.fares[0].id);setError('');
    if(choice.returning){setPriceLimit('');setTimeAfter('');setMaximumMinutes('');setCurrencyFilter('');setPublicReturns(matchingReturns(visibleReference,choice,draft));setMaxRows(4);setFilter('');setStep('return');}
    else {setPublicReturns([]);setStep('fares');}
  }

  async function run(work:()=>Promise<void>) {
    setBusy(true); setError('');
    try { await work(); }
    catch (reason) { setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': Error: /,'') : '航班服务暂时不可用。'); }
    finally { setBusy(false); }
  }
  function resetSearch() {
    request.current++;
    setSource(undefined);setFoundReference(undefined);setSearchStatus('');setBusy(false);
    setDemo(false); setFilter(''); setCurrencyFilter(''); setPublicReturns([]); setMaxRows(4); setQuery(undefined); setStep('search'); setOutbound([]); setReturning([]); setLeave(undefined); setBack(undefined); setError('');
  }
  function changeDraft(patch:Partial<FlightSearchDraft>) {
    if (busy || demo || Object.keys(patch).some(key=>key!=='direct')) resetSearch();
    if (patch.from!==undefined) setFrom(patch.from);
    if (patch.to!==undefined) setTo(patch.to);
    if (patch.date!==undefined) setDate(patch.date);
    if (patch.returnDate!==undefined) setReturnDate(patch.returnDate);
    if (patch.round!==undefined) setRound(patch.round);
    if (patch.adults!==undefined) setAdults(patch.adults);
    if (patch.cabin!==undefined) setCabin(patch.cabin);
    if (patch.direct!==undefined) setDirect(patch.direct);
  }
  async function search() {
    if (!valid) { setError('请选择不同的机场，并填写有效的出发和返程日期。'); return; }
    if(busy)return;
    if(demo)resetSearch();
    const sequence=++request.current;
    const current=()=>request.current===sequence;
    const queryConditions={...draft,nonstop:direct};
    setDemo(false);setQuery(draft);setBusy(true);setError('');setMaxRows(4);
    setSearchStatus('正在查询航班…');
    try {
      const providerReady=!host?.flightServiceStatus || (await host.flightServiceStatus().catch(()=>undefined))?.configured;
      if(!current())return;
      if(host?.searchFlights && providerReady){
        try {
          const next=await host.searchFlights(queryConditions);
          if(!current())return;
          setOutbound(next);setFoundReference(undefined);setSource('provider');setSearchStatus('');
          return;
        } catch {if(!current())return;}
      }
      if(host?.lookupFlightReferences){
        setSearchStatus('正在核对所选日期的航班和票价…');
        const result=await host.lookupFlightReferences(queryConditions);
        if(!current())return;
        if(result.card?.offers.length){
          const card={...result.card,directOnly:result.card.directOnly===true};
          if(!matchesSearch(receiptSearchFields(card),draft))throw Error('查询结果与当前航班条件不一致。');
          setFoundReference(card);setSource('agent');setOutbound([]);setSearchStatus(result.message||'');
          return;
        }
        setSearchStatus(result.message||'暂未查到有来源的航班，可打开下方页面按当前条件查价。');
      }else if(!host){
        window.open(draftLinks.google,'_blank','noopener,noreferrer');
        setSearchStatus('可在 Google Flights 查看此次查询，或在 KAYAK 比价。');
      }else{
        setSearchStatus('可在 Google Flights 或 KAYAK 按当前条件查看最新航班。');
      }
    } catch {
      if(!current())return;
      setSearchStatus('本次未能核实新报价，可重试或按当前条件打开比价。');
    } finally {
      if(current())setBusy(false);
    }
    if(current())setSource(previous=>previous||'web');
  }
  function example() {
    const day=new Date(); day.setDate(day.getDate()+42);
    const sample={...initialRoute,date:localDate(day),adults:1,cabin:1};
    setFrom(sample.from); setTo(sample.to); setDate(sample.date); setRound(false); setAdults(1); setCabin(1);
    resetSearch(); setQuery(sample); setSource('provider'); setDemo(true); setDirect(false); setPriceLimit(''); setTimeAfter(''); setSort('best'); setMaximumMinutes(''); setOutbound(exampleFlights(sample));
  }
  async function loadFares(last:SelectedFlight) {
    if (!query) return;
    await run(async()=>{
      const next = demo ? exampleFares(last) : last.bookingToken && host?.flightBookingFares ?
        await host.flightBookingFares({...query,bookingToken:last.bookingToken}) : [];
      if(next.every(f=>f.currency===next[0]?.currency))next.sort((a,b)=>a.price-b.price);
      setFares(next); setFareId(next[0]?.id ?? ''); setStep('fares');
    });
  }
  async function pick(offer: SelectedFlight) {
    if (!query) return;
    if (step==='return') {
      setBack(offer);
      const paired=publicReturns.find(choice=>choice.returning===offer);
      if(paired){setFares(paired.fares);setFareId(paired.fares[0].id);setStep('fares');return;}
      await loadFares(offer);
      return;
    }
    setLeave(offer); setBack(undefined);
    if (!query.returnDate) { await loadFares(offer); return; }
    await run(async()=>{
      if (!host?.searchFlights || !offer.departureToken) throw Error('该去程的返程报价暂不可用，可在 Google Flights 继续查看。');
      setReturning(await host.searchFlights({...query,nonstop:direct,departureToken:offer.departureToken})); setPriceLimit(''); setTimeAfter(''); setMaximumMinutes(''); setCurrencyFilter(''); setMaxRows(4); setFilter(''); setStep('return');
    });
  }
  async function confirmFare() {
    if(!query||!selected)return;
    if(!demo && selected.canBook && host?.flightBookingFares) {
      const bookingToken=(back||leave)?.bookingToken;
      if(!bookingToken)return;
      await run(async()=>{
        const latest=await host.flightBookingFares!({...query,bookingToken});
        const matches=latest.filter(f=>f.provider===selected.provider && f.name===selected.name && f.currency===selected.currency &&
          JSON.stringify(f.baggage)===JSON.stringify(selected.baggage));
        const match=matches.find(f=>f.price===selected.price && f.canBook) || matches[0];
        setFares(latest);setFareId(match?.id||latest[0]?.id||'');
        if(!match || !match.canBook){setError('所选预订方案已失效，请重新选择报价。');return;}
        if(match.price!==selected.price){setError('票价已从 '+money(selected.price,selected.currency)+' 更新为 '+money(match.price,match.currency)+'，请重新确认。');return;}
        setStep('confirm');
      });
      return;
    }
    setError('');setStep('confirm');
  }
  function saveQuery() {
    if (!valid) return;
    const sameRoute=matchesSearch(fields,draft);
    save?.({
      ...(sameRoute ? {} : { title:'',departure:'',arrival:'',price:'',currency:'',airline:'',source:'',details:'',itinerary:'' }),
      category:'航班',from:draft.from,to:draft.to,date:draft.date,end:draft.returnDate||'',
      fromCity:sameRoute?fields.fromCity||'':'',toCity:sameRoute?fields.toCity||'':'',
      viaCities:sameRoute?fields.viaCities||'':'',directOnly:String(direct),
      flightReference:visibleReference?JSON.stringify({...visibleReference,kind:'flights'}):'',
      adults:String(draft.adults),cabin:String(draft.cabin),
    });
  }
  function saveFlight() {
    if(!leave||!query||demo)return;
    const fare=selected?{name:selected.name,provider:selected.provider,price:selected.price,currency:selected.currency,baggage:selected.baggage,
      sourceUrl:selected.sourceUrl,checkedAt:selected.checkedAt,priceBasis:selected.priceBasis}:undefined;
    save?.(savedFlightFields({version:1,outbound:boundFromOffer(leave),returning:back&&boundFromOffer(back),fare},{
      adults:String(query.adults||1),cabin:String(query.cabin||1),source:demo?'示例票价':'查询时报价',details:fare?.name||''}));
  }
  const surface=useRef<HTMLElement>(null);
  useEffect(()=>{surface.current?.closest('dialog')?.scrollTo(0,0);},[step]);
  return <section ref={surface} className="qd-flight" data-stage={step} aria-label="航班预订">
    {demo&&<p className="qd-flight-notice" role="status">示例数据 · 航班和价格均为演示</p>}
    {step==='search'&&<FlightSearchForm value={{from,to,date,returnDate,round,adults,cabin,direct}}
      onChange={changeDraft} onSearch={search} busy={busy} empty={!query&&!visibleReference&&!busy&&!error}/>}
    {step==='search'&&searchStatus&&<p role="status" className="qd-flight-notice">{searchStatus}</p>}
    {((step==='search' && (visibleReference || (query && source==='provider' && (!busy||outbound.length>0)))) || step==='return')&&<section className={referenceRows?'qfc-agent-page':undefined} aria-label={referenceRows?'参考航班':'航班搜索结果'}>
      {step==='return'&&leave&&<FlightRow offer={leave} bound="已选去程" />}
      <div className="qd-flight-filter"><div className="qfc-filter-pills">
        {['全部筛选','中转','价格','起飞时间','时长'].map(item=><button type="button" key={item} aria-expanded={filter===item} aria-pressed={item==='中转'?direct:item==='价格'?!!(priceLimit||currencyFilter):item==='起飞时间'?!!timeAfter:item==='时长'?!!maximumMinutes:undefined} onClick={()=>setFilter(filter===item?'':item)}>{item==='全部筛选'&&<Icon name="sliders" size={13}/>} {item}{item!=='全部筛选'&&<Icon name="chevron-down" size={12}/>}</button>)}
      </div>{filter&&<div className="qfc-filter-panel">
        {(filter==='全部筛选'||filter==='中转')&&<label className="qd-flight-check"><input type="checkbox" checked={direct} onChange={e=>setDirect(e.target.checked)}/>仅直飞</label>}
        {(filter==='全部筛选'||filter==='价格')&&<>{currencies.length>1&&<label>报价币种<select aria-label="报价币种" value={currencyFilter} onChange={e=>{setCurrencyFilter(e.target.value);setPriceLimit('');}}><option value="">全部币种</option>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>}
          {priceComparable&&<label>最高价（{currencyScope}）<input type="number" min="0" placeholder="不限" value={priceLimit} onChange={e=>setPriceLimit(e.target.value)}/></label>}</>}
        {(filter==='全部筛选'||filter==='起飞时间')&&<label>最早起飞<input type="time" value={timeAfter} onChange={e=>setTimeAfter(e.target.value)}/></label>}
        {(filter==='全部筛选'||filter==='时长')&&<label>最长时长（小时）<input type="number" min="0" step=".5" value={maximumMinutes} onChange={e=>setMaximumMinutes(e.target.value)}/></label>}
        <button type="button" className="qd-flight-link" onClick={()=>setFilter('')}>完成</button>
      </div>}</div>
      <header className="qd-flight-section"><h3>{step==='return'?'推荐返程航班':'推荐出发航班'}</h3><div className="qd-flight-actions">
        {step==='return'&&<button type="button" className="qd-flight-link" disabled={busy} onClick={()=>{setStep('search');setError('');}}>返回去程</button>}
        <select aria-label="航班排序" value={sort==='price'&&!priceComparable?'best':sort} onChange={e=>setSort(e.target.value)}><option value="best">综合排序</option><option value="price" disabled={!priceComparable}>价格从低到高</option><option value="minutes">用时最短</option></select></div>
      </header>
      {referenceRows&&visibleReference?.checkedAt&&<small className="qfc-quote-time">查价于 {new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(visibleReference.checkedAt))}</small>}
      {!shownRows.length&&<p>{(referenceRows||offers).length?'没有符合当前筛选的航班。':'当前条件没有搜到航班。'}</p>}
      {shownReferences&&visibleReference ? shownReferences.length>0&&<ReceiptFlightOptions result={{...visibleReference,offers:shownReferences.slice(0,maxRows)}} pick={selectQuote} choose={chooseReference}
        tagFor={o=>lowest!==undefined && o.price===lowest?'最低价':undefined}/> :
      <div className="qd-flight-results">{filtered.slice(0,maxRows).map((offer,index)=><FlightRow key={offer.id+'-'+index} offer={offer} bound={step==='return'?'返程':'去程'}
        tag={lowest!==undefined&&offer.price===lowest?'最低价':offer.recommended&&offers.length>1?'推荐':undefined} price={currentQuery.returnDate?'往返':'单程'}
        footer={<button type="button" className="qd-flight-primary" disabled={busy} onClick={()=>void pick(offer)}>选这班</button>}/>)}</div>}
      {shownRows.length>maxRows&&<button type="button" className="qd-flight-secondary qfc-more" onClick={()=>setMaxRows(n=>n+4)}>更多航班 <Icon name="chevron-down" size={12}/></button>}
    </section>}
    {query&&leave&&(step==='fares'||step==='confirm')&&<>
      <div className="qfc-selection-heading">
        {step==='confirm'&&reviewHeader?createPortal(<>
          <button type="button" className="qfc-back-to-fares" aria-label="返回票价" title="返回票价" disabled={busy} onClick={()=>{setStep('fares');setError('');}}><Icon name="chevron-left" size={18}/></button>
          <span className="qfc-review-brand">QuanDeck</span>
          {selected&&<span className="qfc-review-provider">报价来源 · {selected.provider}</span>}
        </>,reviewHeader):<button type="button" className="qd-flight-link" disabled={busy} onClick={()=>{setStep(step==='confirm'?'fares':query.returnDate?'return':'search');setError('');}}><Icon name="chevron-left" size={12}/>{step==='confirm'?'返回票价':'返回航班'}</button>}
        <div><h3>{step==='confirm'?name(query.to)+'行程摘要':<>{name(query.from)} {query.returnDate?'⇄':'→'} {name(query.to)}</>}</h3>
        {step==='fares'&&<strong>{money(selected?.price??(back||leave).price,selected?.currency??(back||leave).currency)}</strong>}</div>
        {step==='fares'&&<p>{query.returnDate?'往返':'单程'} · {cabins[(query.cabin||1)-1]} · {query.adults} 位成人</p>}
      </div>
      {step==='fares'?<section className="qd-fare-options" aria-label="预订选项">
        <h3>已选航班</h3><div className="qd-flight-results"><FlightRow offer={leave} bound="去程"/>{back&&<FlightRow offer={back} bound="回程"/>}</div>
        <header className="qd-flight-section"><h3>预订选项</h3></header>
        {fareGroups.size ? [...fareGroups].map(([provider, options])=><section className="qd-fare-provider" key={provider}>
          <header><span className="qd-fare-provider-icon"><AirlineLogos segments={[leave.segments.find(s=>s.airline===provider)||{airline:provider,number:''}]}/></span><div>
            <h4>{provider}</h4><p>{[leave.number,back?.number].filter(Boolean).join(' · ')}</p>
          </div>{options[0].sourceUrl&&options.every(f=>f.sourceUrl===options[0].sourceUrl)&&<a href={options[0].sourceUrl} target="_blank" rel="noreferrer">查看报价来源 ↗</a>}</header>
          <div className="qd-flight-fares">{options.map(fare=><label className="qd-flight-fare" key={fare.id} data-selected={fareId===fare.id}>
            <span className="qd-fare-card-meta"><span>{provider}</span><span>{query.from} {query.returnDate?'⇄':'→'} {query.to}</span></span>
            <input type="radio" name={fareGroup} checked={fareId===fare.id} onChange={()=>setFareId(fare.id)}/>
            <span className="qd-fare-card-name"><strong>{fare.name || '供应商报价'}</strong><small>{cabinName}</small></span>
            <ul className="qd-fare-benefits">
              {(fare.baggage.length ? fare.baggage : ['行李额度待确认']).map((item,i)=><li key={i}>
                <Icon name={/^(no |无|不含)|另购/i.test(item)?'close':/待确认/.test(item)?'alert':'check'} size={14}/>{item}
              </li>)}
              <li><Icon name="pencil" size={14}/>退改条件以供应商为准</li>
            </ul>
            {fare.priceBasis&&<small className="qfc-quote-basis">{fare.priceBasis}</small>}
            <strong className="qd-fare-card-total">{money(fare.price,fare.currency)}</strong>
          </label>)}</div>
        </section>) : <p>当前航班没有可直接打开的票价方案，可以在 Google Flights 继续查询。</p>}
        <footer className="qd-flight-dock">
          <div className="qd-fare-dock-row">
            <div><h4>{selected?quoteLabel(selected,query.adults||1):'航班参考价'}</h4><span>{query.adults} 位成人</span></div>
            <strong>{money(selected?.price ?? (back || leave).price,selected?.currency ?? (back || leave).currency)}</strong>
          </div>
          <div className="qd-fare-dock-row qd-fare-dock-actions">
            {selected&&<details className="qd-fare-breakdown"><summary>查看费用明细</summary><PriceDetails fare={selected}/></details>}
            <div className="qd-flight-actions">{save&&<button type="button" disabled={demo || busy} title={demo?'示例航班不加入行程':undefined} className="qd-flight-secondary" onClick={saveFlight}><Icon name="plus" size={14}/>加入行程</button>}
              {selected?<button type="button" className="qd-flight-primary" disabled={busy} onClick={()=>void confirmFare()}>{selected.canBook?'继续预订':'核对行程'}</button>:
                <a href={resultLinks?.google} target="_blank" rel="noreferrer">在 Google Flights 查看 ↗</a>}</div>
          </div>
          {selected&&<CurrencyNote fare={selected}/>}
        </footer>
      </section>:selected&&<section className="qd-flight-review" aria-label="行程与费用确认">
        <div className="qd-flight-itinerary">
          <h3>行程</h3>
          <FlightRow offer={leave} bound="去程" itinerary/>{back&&<FlightRow offer={back} bound="回程" itinerary/>}
          <section className="qd-fare-rules">
            <h3>票规与权益</h3>
            <dl>
              <div><dt>退票</dt><dd>退票资格和费用以供应商为准</dd></div>
              <div><dt>改签</dt><dd>改签规则和补差以供应商为准</dd></div>
              <div><dt>行李</dt><dd>{selected.baggage.join('；') || '待确认'}</dd></div>
              <div><dt>选座</dt><dd>可选座位及费用以供应商为准</dd></div>
            </dl>
          </section>
        </div>
        <aside className="qd-flight-cost">
          <h3>费用摘要</h3><small>{query.adults} 位成人 · {cabinName}</small>
          <div className="qd-fare-channel"><strong>{selected.name || '供应商报价'}</strong><small>{selected.provider}</small></div>
          {selected.checkedAt&&<small className="qfc-quote-time">查价于 {new Date(selected.checkedAt).toLocaleString('zh-CN')}</small>}
          <PriceDetails fare={selected}/>
          <div className="qd-fare-due"><span>{quoteLabel(selected,query.adults||1)}</span><strong>{money(selected.price,selected.currency)}</strong></div>
          {selected.phone&&<p>电话预订 · {selected.phone}</p>}
          {!demo&&selected.canBook&&host?.proceedFlightBooking ? <button type="button" disabled={busy} className="qd-flight-primary" onClick={()=>void run(async()=>{await host.proceedFlightBooking!(selected.id);})}>前往供应商预订 ↗</button>:
            selected.sourceUrl?<a className="qd-flight-primary" href={selected.sourceUrl} target="_blank" rel="noreferrer">查看报价来源 ↗</a>:null}
          {save&&<button type="button" disabled={demo} title={demo?'示例航班不加入行程':undefined} className="qd-flight-secondary" onClick={saveFlight}><Icon name="plus" size={14}/>加入行程</button>}
          <CurrencyNote fare={selected}/>
        </aside>
      </section>}
    </>}
    {step==='search'&&valid&&<div className="qd-flight-actions qfc-search-helpers">
        {save&&valid&&!demo&&<button type="button" className="qd-flight-secondary" onClick={saveQuery}>保存查询到笔记</button>}
        {valid&&<a href={draftLinks.google} target="_blank" rel="noreferrer">打开 Google Flights ↗</a>}
        {valid&&<a href={draftLinks.kayak} target="_blank" rel="noreferrer">在 KAYAK 比价 ↗</a>}
      </div>}
    {step==='search'&&<footer className="qfc-options"><FlightServiceSettings/><details><summary>演示</summary><button type="button" className="qd-flight-link" onClick={example}>体验香港 → 迪拜示例</button></details></footer>}
    {busy&&step!=='search'&&<p role="status">正在读取或打开预订选项…</p>}
    {error&&<p className="qd-flight-error" role="alert">{error} {query&&step!=='search'&&<a href={resultLinks?.google} target="_blank" rel="noreferrer">打开 Google Flights ↗</a>}</p>}
  </section>;
}
