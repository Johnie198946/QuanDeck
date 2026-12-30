import { FlightWebSearch } from './FlightWebSearch';
import { flightSourceRows } from '../../src/components/ui/ai/webSources';
import {createPortal} from 'react-dom';
import {matchingReturns,quoteLabel,type ReferenceSelection,type SelectedFlight,type SourcedFare} from './flightReferenceSelection';
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { desktopHost, type FlightFare, type FlightQuery } from '../../src/integration/desktop';
import './flight-booking.css';
import {AtlasModeIcon} from './routeAtlasModes';
import {FlightSegments} from './FlightSegments';
import {AirlineLogos} from './AirlineLogo';
import {FlightOptionRow} from './FlightOptionRow';
import {FlightSearchForm, type FlightSearchDraft} from './FlightSearchForm';

import {airportNames as airports, flightCabins as cabins, boundFromOffer, durationText as duration, fareText as money, savedFlightFields, type SavedBound} from './flightItinerary';
import type {ReceiptFlightResults} from '../../src/data/receiptFlightResults';
import {AgentAnswerMarkdown} from './AgentAnswerMarkdown';
import {FlightAdvice,ReceiptFlightOptions,receiptSearchFields} from './ReceiptFlightOptions';
import {displayFlights,fareScope,flightChoice,previewFlights} from '../../src/data/flightChoices';
const code = (value: string) => value.trim().split(/\s/)[0].toUpperCase();
const name = (code: string) => airports[code] || code;
const validAirport = (value: string) => /^[A-Z]{3}$/.test(value);
const time = (value: string) => value.slice(11, 16);
function localDate(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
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

import {matchesSearch} from '../../src/data/flightSearchContext';
export {matchesSearch} from '../../src/data/flightSearchContext';

export function FlightSearch({fields,sourceOnly,save,reference,chooseReference,initialSelection,reviewHeader}: {
  reviewHeader?:HTMLElement|null;
  sourceOnly?:FlightQuery['sourceOnly'];
  fields: Record<string,string>; save?: (fields: Record<string,string>)=>void;
  initialSelection?:ReferenceSelection; reference?:ReceiptFlightResults; chooseReference?:(fields:Record<string,string>)=>void;
}) {
  const [from,setFrom]=useState(fields.from || '');
  const [to,setTo]=useState(fields.to || '');
  const [date,setDate]=useState(fields.date?.slice(0,10) || '');
  const [returnDate,setReturnDate]=useState(fields.end?.slice(0,10) || '');
  const [round,setRound]=useState(!!returnDate||fields.round==='true');
  const [adults,setAdults]=useState(Number(fields.adults) || 1);
  const [cabin,setCabin]=useState(Number(fields.cabin) || 1);
  const request=useRef(0);
  const [reply,setReply]=useState<{card?:ReceiptFlightResults;message?:string;nonstop:boolean}>();
  const [preview,setPreview]=useState<ReceiptFlightResults>();
  useEffect(()=>()=>{request.current++;},[]);
  const [leave,setLeave]=useState<SelectedFlight|undefined>(initialSelection?.offer);
  const [back,setBack]=useState<SelectedFlight>();
  const [publicReturns,setPublicReturns]=useState<ReferenceSelection[]>(()=>initialSelection?matchingReturns(reference,initialSelection,{from,to}):[]);
  const [fares,setFares]=useState<SourcedFare[]>(initialSelection?.fares||[]);
  const [fareId,setFareId]=useState(initialSelection?.fares[0]?.id||'');
  const [step,setStep]=useState<'search'|'return'|'fares'|'confirm'>(initialSelection?.returning?'return':initialSelection?'fares':'search');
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
  const query = { from:code(from),to:code(to),date,returnDate:round ? returnDate : undefined,adults,cabin,nonstop:direct };
  const result=busy ? undefined : reply ?? {
    card:reference && matchesSearch(receiptSearchFields(reference),query) ? reference : undefined,
    message:matchesSearch(fields,query) ? fields.flightAnswer : undefined,
    nonstop:fields.directOnly==='true',
  };
  const visibleReference=result?.card;
  const current=busy&&preview?previewFlights([preview])[0]:undefined;
  const answer=result?.nonstop===direct ? result.message : undefined;
  const valid = validAirport(query.from) && validAirport(query.to) && query.from!==query.to && date>=localDate() && (!round || returnDate>=date);
  const selected = fares.find(fare=>fare.id===fareId);
  const fareGroups = new Map<string, SourcedFare[]>();
  for (const fare of fares) {
    const group = fareGroups.get(fare.provider);
    if (group) group.push(fare);
    else fareGroups.set(fare.provider, [fare]);
  }
  const cabinName = cabins[cabin-1];
  const offers=publicReturns.map(choice=>choice.returning!);
  const referenceRows=step==='search' && visibleReference ? visibleReference.offers : undefined;
  const currencies=[...new Set((referenceRows?.map(o=>o.currency||o.referenceFare?.currency)??offers.map(o=>o.currency)).filter((unit):unit is string=>!!unit))];
  const currencyScope=currencies.includes(currencyFilter)?currencyFilter:currencies.length===1?currencies[0]:'';
  // Money from different currencies or different party sizes cannot be compared numerically.
  const priceScopes=referenceRows?.filter(o=>o.price&&o.currency===currencyScope).map(row=>fareScope(row,visibleReference!))||[];
  const priceComparable=!!currencyScope&&(referenceRows?priceScopes.length>0&&priceScopes.every(Boolean)&&
    new Set(priceScopes).size===1:adults===1);
  type Criteria={referenceFare?:{currency:string};stops?:number;price?:number;currency?:string;departure?:string;durationMinutes?:number;minutes?:number;via?:string};
  function applyFilters<T extends Criteria>(rows:T[]) {
    const minutes=(row:T)=>row.durationMinutes??row.minutes??Infinity;
    return rows.filter(row=>{
      const departure=row.departure?.match(/(?:^|[ T])(\d{1,2}:\d{2})/)?.[1].padStart(5,'0');
      return (!direct || (row.stops===0 && !row.via)) && (!currencyScope || currencies.length===1 || (row.currency||row.referenceFare?.currency)===currencyScope)
        && (!priceComparable || !priceLimit || (row.price!==undefined && row.price<=Number(priceLimit)))
        && (!timeAfter || (!!departure && departure>=timeAfter)) && (!maximumMinutes || minutes(row)<=Number(maximumMinutes)*60);
    }).sort((a,b)=>sort==='minutes'?minutes(a)-minutes(b):sort==='price' && priceComparable?(a.price??Infinity)-(b.price??Infinity):0);
  }
  const filtered=applyFilters(offers), ranked=referenceRows&&applyFilters(referenceRows);
  const advice=ranked&&visibleReference&&sort==='recommend'?flightChoice([{...visibleReference,offers:ranked}]):undefined;
  const shownReferences=ranked&&visibleReference&&(sort==='best'||sort==='recommend')?
    displayFlights({...visibleReference,offers:ranked},advice?.pick):ranked;
  const shownRows=shownReferences||filtered;
  const amounts=shownRows.flatMap(o=>o.price===undefined?[]:[o.price]);
  const lowest=priceComparable && amounts.length>1 && Math.min(...amounts)!==Math.max(...amounts)?Math.min(...amounts):undefined;
  function selectQuote(choice:ReferenceSelection) {
    setLeave(choice.offer);setBack(undefined);setFares(choice.fares);setFareId(choice.fares[0].id);setError('');
    if(choice.returning){setPriceLimit('');setTimeAfter('');setMaximumMinutes('');setCurrencyFilter('');setPublicReturns(matchingReturns(visibleReference,choice,query));setMaxRows(4);setFilter('');setStep('return');}
    else {setPublicReturns([]);setStep('fares');}
  }

  function changeDraft(patch:Partial<FlightSearchDraft>) {
    request.current++;
    setBusy(false);
    setError('');
    if (patch.direct!==undefined) {
      setDirect(patch.direct);
      if (!busy) return;
    }
    setReply(undefined);
    setFilter('');
    setCurrencyFilter('');
    setPriceLimit('');
    setTimeAfter('');
    setMaximumMinutes('');
    setMaxRows(4);
    if (patch.from!==undefined) setFrom(patch.from);
    if (patch.to!==undefined) setTo(patch.to);
    if (patch.date!==undefined) setDate(patch.date);
    if (patch.returnDate!==undefined) setReturnDate(patch.returnDate);
    if (patch.round!==undefined) setRound(patch.round);
    if (patch.adults!==undefined) setAdults(patch.adults);
    if (patch.cabin!==undefined) setCabin(patch.cabin);
  }
  async function search() {
    if (!valid) { setError('请选择不同的机场，并填写有效的出发和返程日期。'); return; }
    if(busy)return;
    const host=desktopHost();
    if (!host?.lookupFlightReferences) {
      setError('请在 QuanDeck 桌面端搜索航班。');
      return;
    }
    const sequence=++request.current;
    setBusy(true);
    setPreview(undefined);
    setError('');
    setMaxRows(4);
    try {
      const result=await host.lookupFlightReferences(sourceOnly ? {...query,sourceOnly} : query,partial=>{
        if(sequence===request.current&&partial?.offers?.length&&matchesSearch(receiptSearchFields({...partial,directOnly:!!partial.directOnly}),query))
          setPreview({...partial,directOnly:!!partial.directOnly});
      });
      if (sequence!==request.current) return;
      const message=result.message?.trim();
      const card=result.card?.offers.length ? {...result.card,directOnly:result.card.directOnly===true} : undefined;
      if (card && !matchesSearch(receiptSearchFields(card),query)) {
        setReply({message,nonstop:direct});
        setError('返回的航班与当前查询条件不一致，请重新搜索。');
        return;
      }
      setReply({card,message,nonstop:direct});
      if (!card && !message) setError('Agent 未返回航班或说明，请重新搜索。');
    } catch (reason) {
      if (sequence!==request.current) return;
      setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': Error: /,'') : 'Agent 查询失败，请重试。');
    } finally {
      if (sequence===request.current) setBusy(false);
    }
  }
  function pickReturn(offer:SelectedFlight) {
    const paired=publicReturns.find(choice=>choice.returning===offer);
    if(!paired)return;
    setBack(offer);
    setFares(paired.fares);
    setFareId(paired.fares[0].id);
    setStep('fares');
  }
  function searchFields() {
    return {
      adults:String(adults),cabin:String(cabin),directOnly:String(direct),
      flightAnswer:answer||'',
      flightReference:visibleReference?JSON.stringify({...visibleReference,kind:'flights'}):'',
    };
  }
  function saveQuery() {
    if (!valid) return;
    const sameRoute=matchesSearch(fields,query);
    save?.({
      ...(sameRoute ? {} : { title:'',departure:'',arrival:'',price:'',currency:'',airline:'',source:'',details:'',itinerary:'' }),
      category:'航班',from:query.from,to:query.to,date:query.date,end:query.returnDate||'',
      fromCity:sameRoute?fields.fromCity||'':'',toCity:sameRoute?fields.toCity||'':'',
      viaCities:sameRoute?fields.viaCities||'':'',
      ...searchFields(),
    });
  }
  function saveFlight() {
    if(!leave)return;
    const fare=selected?{name:selected.name,provider:selected.provider,price:selected.price,currency:selected.currency,baggage:selected.baggage,
      sourceUrl:selected.sourceUrl,checkedAt:selected.checkedAt,priceBasis:selected.priceBasis}:undefined;
    save?.(savedFlightFields({version:1,outbound:boundFromOffer(leave),returning:back&&boundFromOffer(back),fare},{
      ...searchFields(),source:'查询时报价',details:fare?.name||''}));
  }
  const surface=useRef<HTMLElement>(null);
  useEffect(()=>{surface.current?.closest('dialog')?.scrollTo(0,0);},[step]);
  return <section ref={surface} className="qd-flight" data-stage={step} aria-label="航班预订">
    {step==='search'&&<FlightSearchForm value={{from,to,date,returnDate,round,adults,cabin,direct}}
      onChange={changeDraft} onSearch={search} busy={busy} empty={!visibleReference&&!answer&&!busy&&!error}/>}
    {error&&<p className="qd-flight-error" role="alert">{error}</p>}
    {step==='search'&&<FlightWebSearch searching={busy} cards={busy?(preview?[preview]:[]):visibleReference?[visibleReference]:[]}
      summary={busy?query.from+' → '+query.to+' · '+[query.date,query.returnDate].filter(Boolean).join(' 至 ')+' · '+adults+' 人'+cabinName:undefined}
      rows={flightSourceRows(visibleReference)}/>}
    {current&&<div className="qfc-agent-page qfc-inline-preview"><ReceiptFlightOptions result={{...current,offers:current.offers.slice(0,4)}}/></div>}
    {(referenceRows || step==='return')&&<section className={referenceRows?'qfc-agent-page':undefined} aria-label={referenceRows?'参考航班':'航班搜索结果'}>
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
      <header className="qd-flight-section"><h3>{step==='return'?'返程航班':'出发航班'}</h3><div className="qd-flight-actions">
        {step==='return'&&<button type="button" className="qd-flight-link" disabled={busy} onClick={()=>{setStep('search');setError('');}}>返回去程</button>}
        <select aria-label="航班排序" value={sort==='price'&&!priceComparable?'best':sort} onChange={e=>setSort(e.target.value)}><option value="best">综合排序</option>{visibleReference&&<option value="recommend">帮我选一班</option>}<option value="price" disabled={!priceComparable}>价格从低到高</option><option value="minutes">用时最短</option></select></div>
      </header>
      {advice&&<FlightAdvice choice={advice}/>}
      {referenceRows&&visibleReference?.checkedAt&&<small className="qfc-quote-time">{referenceRows.some(o=>o.price||o.startingPrice||o.referenceFare)||visibleReference.references?.length?'查价于 ':'时刻核对于 '}{new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(visibleReference.checkedAt))}</small>}
      {!shownRows.length&&!visibleReference?.references?.length&&<p>{(referenceRows||offers).length?'没有符合当前筛选的航班。':'当前条件没有搜到航班。'}</p>}
      {shownReferences&&visibleReference ? (shownReferences.length>0||!!visibleReference.references?.length)&&<ReceiptFlightOptions result={{...visibleReference,offers:shownReferences.slice(0,maxRows)}} pick={selectQuote} choose={chooseReference}
        tagFor={o=>advice?.pick===o?'推荐':lowest!==undefined && o.price===lowest?'最低价':undefined}/> :
      <div className="qd-flight-results">{filtered.slice(0,maxRows).map((offer,index)=><FlightRow key={offer.id+'-'+index} offer={offer} bound="返程"
        tag={lowest!==undefined&&offer.price===lowest?'最低价':undefined} price="往返"
        footer={<button type="button" className="qd-flight-primary" disabled={busy} onClick={()=>pickReturn(offer)}>选这班</button>}/>)}</div>}
      {shownRows.length>maxRows&&<button type="button" className="qd-flight-secondary qfc-more" onClick={()=>setMaxRows(n=>n+4)}>更多航班 <Icon name="chevron-down" size={12}/></button>}
    </section>}
    {step==='search'&&answer&&<div role="status"><AgentAnswerMarkdown className="qfc-answer" text={answer}/></div>}
    {leave&&(step==='fares'||step==='confirm')&&<>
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
        </section>) : <p>当前航班没有可核对的票价方案。</p>}
        <footer className="qd-flight-dock">
          <div className="qd-fare-dock-row">
            <div><h4>{selected?quoteLabel(selected,query.adults||1):'航班参考价'}</h4><span>{query.adults} 位成人</span></div>
            <strong>{money(selected?.price ?? (back || leave).price,selected?.currency ?? (back || leave).currency)}</strong>
          </div>
          <div className="qd-fare-dock-row qd-fare-dock-actions">
            {selected&&<details className="qd-fare-breakdown"><summary>查看费用明细</summary><PriceDetails fare={selected}/></details>}
            <div className="qd-flight-actions">{save&&<button type="button" className="qd-flight-secondary" onClick={saveFlight}><Icon name="plus" size={14}/>加入行程</button>}
              {selected&&<button type="button" className="qd-flight-primary" onClick={()=>setStep('confirm')}>核对行程</button>}</div>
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
          {selected.sourceUrl&&<a className="qd-flight-primary" href={selected.sourceUrl} target="_blank" rel="noreferrer">查看报价来源 ↗</a>}
          {save&&<button type="button" className="qd-flight-secondary" onClick={saveFlight}><Icon name="plus" size={14}/>加入行程</button>}
          <CurrencyNote fare={selected}/>
        </aside>
      </section>}
    </>}
    {step==='search'&&save&&valid&&<div className="qd-flight-actions qfc-search-helpers">
      <button type="button" className="qd-flight-secondary" disabled={busy} onClick={saveQuery}>保存查询到笔记</button>
    </div>}
  </section>;
}
