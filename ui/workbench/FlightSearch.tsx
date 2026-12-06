import { useEffect, useId, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { desktopHost, type FlightFare, type FlightOffer, type FlightQuery, type FlightServiceStatus } from '../../src/integration/desktop';
import './flight-booking.css';

const airports: Record<string,string> = {
  HKG:'香港', DXB:'迪拜', DWC:'迪拜阿勒马克图姆', AUH:'阿布扎比', DOH:'多哈', BKK:'曼谷',
  NRT:'东京成田', HND:'东京羽田', KIX:'大阪关西', ITM:'大阪伊丹', PEK:'北京首都',
  PVG:'上海浦东', SIN:'新加坡', LHR:'伦敦希思罗', JFK:'纽约肯尼迪',
};
const cabins = ['经济舱','高端经济舱','商务舱','头等舱'];
const cabinSearch = ['economy','premium economy','business class','first class'];
const initialRoute = { from:'HKG', to:'DXB' };
const code = (value: string) => value.trim().split(/\s/)[0].toUpperCase();
const name = (code: string) => airports[code] || code;
const validAirport = (value: string) => /^[A-Z]{3}$/.test(value);
const money = (value: number, currency: string) => currency + ' ' + value.toLocaleString('zh-CN', {maximumFractionDigits: 2});
const duration = (minutes: number) => Math.floor(minutes / 60) + ' 小时 ' + minutes % 60 + ' 分';
const time = (value: string) => value.slice(11, 16);
const stamp = (value: string) => value.slice(0,10) + ' ' + time(value);
function localDate(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
}
function googleFlights(query: FlightQuery) {
  const itinerary = query.returnDate ? `round trip returning ${query.returnDate}` : 'one way';
  const params = new URLSearchParams({
    q: `Flights from ${query.from} to ${query.to} on ${query.date} ${itinerary} ${query.adults || 1} adults in ${cabinSearch[(query.cabin || 1)-1]}`,
    hl: 'en', curr: 'CNY',
  });
  return 'https://www.google.com/travel/flights?' + params;
}

function kayakFlights(query: FlightQuery) {
  const dates = query.date + (query.returnDate ? '/' + query.returnDate : '');
  const travelClass = ['', 'premium', 'business', 'first'][(query.cabin || 1)-1];
  const options = [travelClass, query.adults && query.adults>1 ? query.adults+'adults' : ''].filter(Boolean);
  return 'https://www.kayak.com/flights/' + [query.from+'-'+query.to, dates, ...options].join('/') + '?sort=price_a';
}

export function savedFlightSearch(fields: Record<string,string>) {
  const from=code(fields.from||''), to=code(fields.to||''), date=fields.date?.slice(0,10), returnDate=fields.end?.slice(0,10);
  if (!validAirport(from) || !validAirport(to) || from===to || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date<localDate() ||
      (returnDate && (!/^\d{4}-\d{2}-\d{2}$/.test(returnDate) || returnDate<date))) return;
  const query={from,to,date,returnDate,adults:Number(fields.adults)||1,cabin:Number(fields.cabin)||1};
  return { google:googleFlights(query), kayak:kayakFlights(query) };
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
function exampleFares(offer: FlightOffer): FlightFare[] {
  return [
    {id:'demo-basic',provider:offer.airline,name:'基础经济舱',price:offer.price,currency:offer.currency,baggage:['含 1 件手提行李','托运行李另购'],billingCurrencies:[],canBook:false},
    {id:'demo-flex',provider:offer.airline,name:'灵活经济舱',price:offer.price+450,currency:offer.currency,baggage:['含 1 件手提行李','含 1 件托运行李'],billingCurrencies:[],canBook:false},
  ];
}

function FlightRow({offer, bound, itinerary, footer}: {offer: FlightOffer; bound?: string; itinerary?: boolean; footer?: React.ReactNode}) {
  const start=offer.segments[0], end=offer.segments[offer.segments.length-1];
  const acrossDays = offer.departure.slice(0,10)!==offer.arrival.slice(0,10);
  return <article className={itinerary?'qd-flight-row qd-flight-itinerary-row':'qd-flight-row'}>
    {itinerary&&<div className="qd-itinerary-leg-head"><strong>{bound}</strong><small>行程 {duration(offer.minutes)}</small></div>}
    <details>
      <summary>{itinerary ? <>
        <span className="qd-itinerary-airline"><Icon name="plane" size={18}/><small>{offer.airline}</small></span>
        <span className="qd-itinerary-airport"><strong>{start.from}</strong><span>{name(start.from)}</span><small>{stamp(offer.departure)}</small></span>
        <Icon name="arrow-right" size={17}/>
        <span className="qd-itinerary-airport"><strong>{end.to}</strong><span>{name(end.to)}</span><small>{stamp(offer.arrival)}</small></span>
        <span className="qd-itinerary-stops"><small>{offer.stops ? offer.stops+' 次中转' : '直飞'}</small>{acrossDays&&<small>跨日</small>}</span>
        <Icon className="qd-flight-chevron" name="chevron-down" size={16}/>
      </> : <>
        <span className="qd-flight-carrier"><i><Icon name="plane" size={18}/></i><span><strong>{offer.airline || offer.number}</strong><small>{bound || offer.number}</small></span></span>
        <span className="qd-flight-time"><strong>{time(offer.departure)} <span aria-hidden="true">→</span> {time(offer.arrival)}</strong>
          <small>{start.from} → {end.to}{acrossDays && ' · 跨日'}</small></span>
        <span className="qd-flight-duration"><strong>{duration(offer.minutes)}</strong><small>{offer.stops ? `${offer.stops} 次中转 · ${offer.segments.slice(0,-1).map(leg=>leg.to).join(' / ')}` : '直飞'}</small></span>
        <Icon className="qd-flight-chevron" name="chevron-down" size={16}/>
      </>}</summary>
      <ol className="qd-flight-segments">
        {offer.segments.map((segment, index)=><li key={index}>
          <strong>{segment.from} → {segment.to}</strong><span>{stamp(segment.departure)} → {stamp(segment.arrival)}</span>
          <small>{segment.airline} · {segment.number} · 机场当地时间</small>
        </li>)}
      </ol>
    </details>
    {footer}
  </article>;
}

function PriceDetails({fare}:{fare:FlightFare}) {
  return <dl className="qd-fare-price-details">
    <div><dt>航班报价</dt><dd>{money(fare.price,fare.currency)}</dd></div>
    <div><dt>税费明细</dt><dd>以供应商结账页为准</dd></div>
  </dl>;
}

function CurrencyNote({fare}:{fare:FlightFare}) {
  const currencies = [...new Set(fare.billingCurrencies)];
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
    <summary>实时票价服务{status ? (status.configured ? ' · 已配置' : ' · 未配置') : ''}</summary>
    <form className="qd-flight-actions" onSubmit={event=>{event.preventDefault();void change(false);}}>
      <label>SerpApi 密钥<input type="password" autoComplete="off" value={key} onChange={event=>setKey(event.target.value)}/></label>
      <button type="submit" disabled={busy||!key.trim()} className="qd-flight-primary">保存密钥</button>
      {status?.stored&&<button type="button" disabled={busy} className="qd-flight-link" onClick={()=>void change(true)}>清除本机密钥</button>}
    </form>
    {error&&<p role="alert">{error}</p>}
  </details>;
}

export function FlightSearch({fields, save}: {
  fields: Record<string,string>; save: (fields: Record<string,string>)=>void;
}) {
  const [from,setFrom]=useState(fields.from || '');
  const [to,setTo]=useState(fields.to || '');
  const [date,setDate]=useState(fields.date?.slice(0,10) || '');
  const [returnDate,setReturnDate]=useState(fields.end?.slice(0,10) || '');
  const [round,setRound]=useState(!!returnDate);
  const [adults,setAdults]=useState(Number(fields.adults) || 1);
  const [cabin,setCabin]=useState(Number(fields.cabin) || 1);
  const [query,setQuery]=useState<FlightQuery>();
  const [outbound,setOutbound]=useState<FlightOffer[]>([]);
  const [returning,setReturning]=useState<FlightOffer[]>([]);
  const [leave,setLeave]=useState<FlightOffer>();
  const [back,setBack]=useState<FlightOffer>();
  const [fares,setFares]=useState<FlightFare[]>([]);
  const [fareId,setFareId]=useState('');
  const [step,setStep]=useState<'search'|'return'|'fares'|'confirm'>('search');
  const [demo,setDemo]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [sort,setSort]=useState('price');
  const [direct,setDirect]=useState(false);
  const [priceLimit,setPriceLimit]=useState('');
  const [timeAfter,setTimeAfter]=useState('');
  const airportList=useId(), fareGroup=useId();
  const draft = { from:code(from),to:code(to),date,returnDate:round ? returnDate : undefined,adults,cabin };
  const valid = validAirport(draft.from) && validAirport(draft.to) && draft.from!==draft.to && date>=localDate() && (!round || returnDate>=date);
  const selected = fares.find(fare=>fare.id===fareId);
  const fareGroups = new Map<string, FlightFare[]>();
  for (const fare of fares) {
    const group = fareGroups.get(fare.provider);
    if (group) group.push(fare);
    else fareGroups.set(fare.provider, [fare]);
  }
  const cabinName = cabins[cabin-1];
  const host = desktopHost();
  const offers = step==='return' ? returning : outbound;
  const filtered = offers.filter(offer=>(!direct || offer.stops===0) && (!priceLimit || offer.price<=Number(priceLimit))
    && (!timeAfter || time(offer.departure)>=timeAfter))
    .sort((a,b)=>sort==='minutes' ? a.minutes-b.minutes || a.price-b.price : a.price-b.price || a.minutes-b.minutes);
  const lowest = Math.min(...offers.map(offer=>offer.price));

  async function run(work:()=>Promise<void>) {
    setBusy(true); setError('');
    try { await work(); }
    catch (reason) { setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': Error: /,'') : '航班服务暂时不可用。'); }
    finally { setBusy(false); }
  }
  function resetSearch() {
    setDemo(false); setQuery(undefined); setStep('search'); setOutbound([]); setReturning([]); setLeave(undefined); setBack(undefined); setError('');
  }
  async function search() {
    if (!valid) { setError('请选择不同的机场，并填写有效的出发和返程日期。'); return; }
    resetSearch();
    setQuery(draft);
    await run(async()=>{
      if (!host?.searchFlights) throw Error('实时票价服务需要在桌面端配置。可以在 Google Flights 查询。');
      setOutbound(await host.searchFlights(draft));
    });
  }
  function example() {
    const day=new Date(); day.setDate(day.getDate()+42);
    const sample={...initialRoute,date:localDate(day),adults:1,cabin:1};
    setFrom(sample.from); setTo(sample.to); setDate(sample.date); setRound(false); setAdults(1); setCabin(1);
    resetSearch(); setQuery(sample); setDemo(true); setDirect(false); setPriceLimit(''); setTimeAfter(''); setSort('price'); setOutbound(exampleFlights(sample));
  }
  async function loadFares(last:FlightOffer) {
    if (!query) return;
    await run(async()=>{
      const next = demo ? exampleFares(last) : last.bookingToken && host?.flightBookingFares ?
        await host.flightBookingFares({...query,bookingToken:last.bookingToken}) : [];
      next.sort((a,b)=>a.price-b.price);
      setFares(next); setFareId(next[0]?.id ?? ''); setStep('fares');
    });
  }
  async function pick(offer: FlightOffer) {
    if (!query) return;
    if (step==='return') {
      setBack(offer);
      await loadFares(offer);
      return;
    }
    setLeave(offer); setBack(undefined);
    if (!query.returnDate) { await loadFares(offer); return; }
    await run(async()=>{
      if (!host?.searchFlights || !offer.departureToken) throw Error('该去程的返程报价暂不可用，可在 Google Flights 继续查看。');
      setReturning(await host.searchFlights({...query,departureToken:offer.departureToken})); setDirect(false); setPriceLimit(''); setTimeAfter(''); setStep('return');
    });
  }
  function saveQuery() {
    if (!valid) return;
    const sameRoute = fields.from===draft.from && fields.to===draft.to && fields.date?.slice(0,10)===draft.date &&
      (fields.end?.slice(0,10)||'')===(draft.returnDate||'') && (Number(fields.adults)||1)===draft.adults &&
      (Number(fields.cabin)||1)===draft.cabin;
    save({
      ...(sameRoute ? {} : { title:'',departure:'',arrival:'',price:'',currency:'',airline:'',source:'',details:'' }),
      category:'航班',from:draft.from,to:draft.to,date:draft.date,end:draft.returnDate||'',
      adults:String(draft.adults),cabin:String(draft.cabin),
    });
  }
  function saveFlight() {
    if (!leave || !query || !selected || !save) return;
    save({category:'航班',title:leave.number,from:query.from,to:query.to,date:query.date,end:query.returnDate || '',
      adults:String(query.adults||1),cabin:String(query.cabin||1),departure:leave.departure,arrival:leave.arrival,price:String(selected.price),currency:selected.currency,airline:leave.airline,
      source:demo?'示例票价':'查询时报价',details:[selected.provider,selected.name,query.returnDate && back?.number].filter(Boolean).join(' · ')});
  }
  return <section className="qd-flight" aria-label="航班预订">
    <ol className="qd-flight-progress" aria-label="预订步骤">
      <li aria-current={step==='search'||step==='return'?'step':undefined}>搜索航班</li><li aria-current={step==='fares'?'step':undefined}>选择票价</li><li aria-current={step==='confirm'?'step':undefined}>核对与预订</li>
    </ol>
    {step==='search'&&<FlightServiceSettings/>}
    {demo&&<p className="qd-flight-notice" role="status">示例数据 · 航班和价格均为演示</p>}
    {step==='search'&&<form onSubmit={event=>{event.preventDefault();void search();}} className="qd-flight-form">
      <fieldset disabled={busy}>
        <datalist id={airportList}>{Object.entries(airports).map(([code,city])=><option key={code} value={code} label={city}/>)}</datalist>
        <label>行程<select value={round?'round':'one'} onChange={event=>setRound(event.target.value==='round')}><option value="one">单程</option><option value="round">往返</option></select></label>
        <label>人数<input type="number" min="1" max="9" required value={adults || ''} onChange={event=>setAdults(Number(event.target.value))}/></label>
        <label>舱等<select value={cabin} onChange={event=>setCabin(Number(event.target.value))}>{cabins.map((label,i)=><option value={i+1} key={label}>{label}</option>)}</select></label>
        <label>出发机场<input list={airportList} placeholder="机场三字代码" required value={from} onChange={event=>setFrom(event.target.value)}/></label>
        <button type="button" className="qd-flight-swap" aria-label="交换出发和到达机场" onClick={()=>{setFrom(to);setTo(from);}}>⇄</button>
        <label>到达机场<input list={airportList} placeholder="机场三字代码" required value={to} onChange={event=>setTo(event.target.value)}/></label>
        <label>出发日期<input type="date" min={localDate()} required value={date} onChange={event=>setDate(event.target.value)}/></label>
        {round&&<label>返程日期<input type="date" min={date||localDate()} required value={returnDate} onChange={event=>setReturnDate(event.target.value)}/></label>}
        <div className="qd-flight-actions">
          <button className="qd-flight-primary" type="submit">{busy?'正在查询…':'搜索航班'}</button>
          {valid&&<button type="button" className="qd-flight-secondary" onClick={saveQuery}>保存查询到笔记</button>}
          {valid&&<a href={googleFlights(draft)} target="_blank" rel="noreferrer">打开 Google Flights ↗</a>}
          {valid&&<a href={kayakFlights(draft)} target="_blank" rel="noreferrer">在 KAYAK 比价 ↗</a>}
          <button type="button" className="qd-flight-link" onClick={example}>体验香港 → 迪拜示例</button>
        </div>
      </fieldset>
    </form>}
    {query&&((step==='search'&&(!busy||outbound.length>0)&&!error)||step==='return')&&<section aria-label="航班搜索结果">
      {step==='return'&&leave&&<FlightRow offer={leave} bound="已选去程" />}
      <header className="qd-flight-section"><h3>{step==='return'?'选择回程':'选择去程'}<small>{offers.length} 班 · {step==='return'?query.returnDate:query.date} · {step==='return'?query.to:query.from} → {step==='return'?query.from:query.to}</small></h3>
        {step==='return'&&<button type="button" className="qd-flight-link" disabled={busy} onClick={()=>{setStep('search');setError('');}}>返回去程</button>}
      </header>
      <div className="qd-flight-filter">
        <label>排序<select value={sort} onChange={event=>setSort(event.target.value)}><option value="price">价格从低到高</option><option value="minutes">用时最短</option></select></label>
        <label>最高价<input type="number" min="0" placeholder="不限" value={priceLimit} onChange={event=>setPriceLimit(event.target.value)}/></label>
        <label>最早起飞<input type="time" value={timeAfter} onChange={event=>setTimeAfter(event.target.value)}/></label>
        <label className="qd-flight-check"><input type="checkbox" checked={direct} onChange={event=>setDirect(event.target.checked)}/>仅直飞</label>
      </div>
      {!filtered.length && <p>{offers.length ? '没有符合当前筛选的航班。' : '当前条件没有搜到航班。'}</p>}
      <div className="qd-flight-results">{filtered.map(offer=><FlightRow key={offer.id} offer={offer} footer={<div className="qd-flight-row-price">
        <span>{offer.price===lowest&&offers.length>1&&<small>最低价</small>}<strong>{money(offer.price,offer.currency)}</strong><small>{query.returnDate?'往返参考价':'单程参考价'}</small></span>
        <button type="button" className="qd-flight-primary" disabled={busy} onClick={()=>void pick(offer)}>选这班</button>
      </div>}/>)}</div>
    </section>}
    {query&&leave&&(step==='fares'||step==='confirm')&&<>
      <div className="qd-flight-section"><div><h3>{name(query.from)} {query.returnDate?'⇄':'→'} {name(query.to)}</h3>
        <p>{query.returnDate?'往返':'单程'} · {cabins[(query.cabin||1)-1]} · {query.adults} 位成人</p></div>
        <button type="button" className="qd-flight-link" disabled={busy} onClick={()=>{setStep(step==='confirm'?'fares':query.returnDate?'return':'search');setError('');}}>{step==='confirm'?'返回票价':'返回航班'}</button>
      </div>
      {step==='fares'?<section className="qd-fare-options" aria-label="预订选项">
        <div className="qd-flight-results"><FlightRow offer={leave} bound="去程"/>{back&&<FlightRow offer={back} bound="回程"/>}</div>
        <header className="qd-flight-section"><h3>预订选项</h3></header>
        {fareGroups.size ? [...fareGroups].map(([provider, options])=><section className="qd-fare-provider" key={provider}>
          <header><span className="qd-fare-provider-icon"><Icon name="plane" size={19}/></span><div>
            <h4>{provider}</h4><p>{[leave.number,back?.number].filter(Boolean).join(' · ')}</p>
          </div></header>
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
            <strong className="qd-fare-card-total">{money(fare.price,fare.currency)}</strong>
          </label>)}</div>
        </section>) : <p>当前航班没有可直接打开的票价方案，可以在 Google Flights 继续查询。</p>}
        <footer className="qd-flight-dock">
          <div className="qd-fare-dock-row">
            <div><h4>{selected?'所选方案总价':'航班参考价'}</h4><span>{query.adults} 位成人</span></div>
            <strong>{money(selected?.price ?? (back || leave).price,selected?.currency ?? (back || leave).currency)}</strong>
          </div>
          <div className="qd-fare-dock-row qd-fare-dock-actions">
            {selected&&<details className="qd-fare-breakdown"><summary>查看费用明细</summary><PriceDetails fare={selected}/></details>}
            <div className="qd-flight-actions">{selected&&<button type="button" className="qd-flight-secondary" onClick={saveFlight}>添加到笔记</button>}
              {selected?<button type="button" className="qd-flight-primary" onClick={()=>{setStep('confirm');setError('');}}>核对行程</button>:
                <a href={googleFlights(query)} target="_blank" rel="noreferrer">在 Google Flights 查看 ↗</a>}</div>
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
          <PriceDetails fare={selected}/>
          <div className="qd-fare-due"><span>待确认总价</span><strong>{money(selected.price,selected.currency)}</strong></div>
          {selected.phone&&<p>电话预订 · {selected.phone}</p>}
          {selected.canBook&&host?.proceedFlightBooking ? <button type="button" disabled={busy} className="qd-flight-primary" onClick={()=>void run(async()=>{await host.proceedFlightBooking!(selected.id);})}>前往供应商预订 ↗</button>:
            <a className="qd-flight-primary" href={googleFlights(query)} target="_blank" rel="noreferrer">打开 Google Flights ↗</a>}
          {!selected.canBook&&<a href={kayakFlights(query)} target="_blank" rel="noreferrer">在 KAYAK 查这条航线 ↗</a>}
          <CurrencyNote fare={selected}/>
        </aside>
      </section>}
    </>}
    {busy&&step!=='search'&&<p role="status">正在读取或打开预订选项…</p>}
    {error&&<p className="qd-flight-error" role="alert">{error} {query&&step!=='search'&&<a href={googleFlights(query)} target="_blank" rel="noreferrer">打开 Google Flights ↗</a>}</p>}
  </section>;
}
