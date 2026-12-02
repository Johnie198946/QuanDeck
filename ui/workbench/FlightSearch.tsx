import {useId,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {MonthGrid,localTime} from './MonthGrid';
import {desktopHost,type FlightOffer} from '../../src/integration/desktop';

const airports=['NRT 东京成田','HND 东京羽田','KIX 大阪关西','ITM 大阪伊丹','PEK 北京首都','PVG 上海浦东','HKG 香港','SIN 新加坡','LHR 伦敦希思罗','JFK 纽约肯尼迪'];
declare const __QUANDECK_PREVIEW_FARES__:FlightOffer[];
const example = typeof __QUANDECK_PREVIEW_FARES__ === 'undefined' ? undefined : __QUANDECK_PREVIEW_FARES__;
export function FlightSearch({fields,save}:{fields:Record<string,string>;save:(fields:Record<string,string>)=>void}){
  const [from,setFrom]=useState(fields.from||''),[to,setTo]=useState(fields.to||''),[date,setDate]=useState(fields.date?.slice(0,10)||'');
  const [offers,setOffers]=useState<FlightOffer[]>(),[demo,setDemo]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[sort,setSort]=useState('price');
  const [picking,setPicking]=useState(false);
  const airportList=useId();
  const code=(input:string)=>input.trim().split(' ')[0].toUpperCase();
  const liveLink=/^[A-Z]{3}$/.test(code(from)) && /^[A-Z]{3}$/.test(code(to)) && code(from)!==code(to) && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? 'https://www.kayak.com/flights/'+code(from)+'-'+code(to)+'/'+date+'?sort=price_a' : undefined;
  async function search(){
    setError('');setDemo(false);setOffers(undefined);
    if(!/^[A-Z]{3}$/.test(code(from))||!/^[A-Z]{3}$/.test(code(to))||code(from)===code(to)||!date){setError('请选择出发机场、不同的到达机场和出发日期。');return;}
    const host=desktopHost();if(!host?.searchFlights){setError('实时查询需要已配置票价服务的桌面版。');return;}
    setBusy(true);
    try{setOffers(await host.searchFlights({from:code(from),to:code(to),date}));}catch(e){setError(e instanceof Error?e.message:'航班搜索失败');}finally{setBusy(false);}
  }
  function sample(){
    setFrom('NRT');setTo('KIX');setDate('2026-12-06');setError('');setDemo(true);setOffers(example);
  }
  function reset(){setOffers(undefined);setDemo(false);setError('');}
  return <div className="qnb-flight"><h3>{offers?'航班比价':'搜索航班'}</h3>
    {offers?<><div className="qnb-flight-route"><strong>{code(from)} → {code(to)}</strong><small>{date} · {demo?'示例票价':'查询时报价'} · 人民币</small></div>
      <div className="qnb-flight-tools"><button onClick={reset}>修改搜索</button><select aria-label="排序" value={sort} onChange={e=>setSort(e.target.value)}><option value="price">价格从低到高</option><option value="minutes">飞行时间最短</option></select></div>
      {!offers.length&&<p>没有找到航班，请调整日期或机场。</p>}
      <div className="qnb-offers" aria-label="可选航班" tabIndex={0}>{[...offers].sort((a,b)=>sort==='price'?a.price-b.price:a.minutes-b.minutes).map((o,i)=><article key={o.number+i}>
        <div className="qnb-fare-tags">{o.price===Math.min(...offers.map(f=>f.price))&&<small>最低价</small>}{!o.stops&&<small>直飞</small>}</div>
        <header><strong>{code(from)} → {code(to)}</strong><small>{date} · 单程</small></header>
        <div className="qnb-leg"><small>{o.airline}<span>{o.number}</span></small><div><b>{code(from)}</b><em>{Math.floor(o.minutes/60)}小时{o.minutes%60}分</em><b>{code(to)}</b></div>
          <div><strong>{o.departure.slice(-5)}</strong><strong>{o.arrival.slice(-5)}</strong></div><small>{o.stops?o.stops+' 次中转':'直飞'}</small></div>
        <footer><b>¥{o.price.toLocaleString()}</b><button onClick={()=>save({category:'航班',title:o.number,from:code(from),to:code(to),date,departure:o.departure,arrival:o.arrival,price:String(o.price),airline:o.airline,source:demo?'示例票价':'查询时报价'})}>添加到笔记</button></footer></article>)}</div></>:
    <form onSubmit={e=>{e.preventDefault();void search();}}><fieldset disabled={busy}><datalist id={airportList}>{airports.map(a=><option key={a} value={a}/>)}</datalist>
      <label>出发机场<input list={airportList} placeholder="城市或三字代码" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>到达机场<input list={airportList} placeholder="城市或三字代码" value={to} onChange={e=>setTo(e.target.value)}/></label>
      <div className="qnb-date-field"><button type="button" aria-label="出发日期" aria-expanded={picking} onClick={()=>setPicking(!picking)}><Icon name="calendar" size={17}/><span><small>出发日期</small><strong>{date||'选择日期'}</strong></span></button>
        {picking&&<div className="qnb-date-panel"><MonthGrid value={(date||localTime().slice(0,10))+'T12:00'} onChange={v=>{setDate(v.slice(0,10));setPicking(false);}}/></div>}</div>
      <footer>{example && <button type="button" onClick={sample}>体验示例比价</button>}<button type="submit">{busy?'查询中…':'搜索航班'}</button></footer></fieldset>{error&&<p role="alert">{error}</p>}</form>}
    {liveLink && <a href={liveLink} target="_blank" rel="noreferrer">在 KAYAK 查看实时比价 ↗</a>}
  </div>;
}
