import {createContext, useContext, useEffect, useId, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import {DialogCloseButton, ModalDialog} from '../../src/components/ui/ModalDialog';
import {MAX_TRIP_DAYS} from '../../src/data/tripPlan';
import {flightCabins} from './flightItinerary';
import {localTime} from './MonthGrid';
import './flight-search-form.css';

export type FlightSearchDraft={
  from:string;to:string;date:string;returnDate:string;round:boolean;adults:number;cabin:number;direct:boolean;
};
type AirportGroup={city:string;region:string;aliases:string;airports:[string,string,string][]};
const airportGroups:AirportGroup[]=[
  {city:'迪拜',region:'阿联酋',aliases:'Dubai UAE United Arab Emirates',airports:[['DXB','迪拜国际机场','Dubai International'],['DWC','阿勒马克图姆国际机场','Al Maktoum Dubai World Central'],['SHJ','沙迦国际机场','Sharjah International']]},
  {city:'香港',region:'中国',aliases:'China Hong Kong Hongkong',airports:[['HKG','香港国际机场','Hong Kong International Chek Lap Kok']]},
  {city:'东京',region:'日本',aliases:'Japan Tokyo',airports:[['HND','羽田机场','Haneda'],['NRT','成田国际机场','Narita']]},
  {city:'大阪',region:'日本',aliases:'Japan Osaka Kyoto 京都',airports:[['KIX','关西国际机场','Kansai'],['ITM','大阪伊丹机场','Itami']]},
  {city:'首尔',region:'韩国',aliases:'South Korea Seoul',airports:[['ICN','仁川国际机场','Incheon'],['GMP','金浦国际机场','Gimpo']]},
  {city:'上海',region:'中国',aliases:'China Shanghai',airports:[['PVG','浦东国际机场','Pudong'],['SHA','虹桥国际机场','Hongqiao']]},
  {city:'北京',region:'中国',aliases:'China Beijing Peking',airports:[['PEK','首都国际机场','Capital'],['PKX','大兴国际机场','Daxing']]},
  {city:'广州',region:'中国',aliases:'China Guangzhou Canton',airports:[['CAN','白云国际机场','Baiyun']]},
  {city:'新加坡',region:'新加坡',aliases:'Singapore',airports:[['SIN','樟宜机场','Changi']]},
  {city:'阿布扎比',region:'阿联酋',aliases:'Abu Dhabi UAE United Arab Emirates',airports:[['AUH','扎耶德国际机场','Zayed International']]},
  {city:'多哈',region:'卡塔尔',aliases:'Qatar Doha',airports:[['DOH','哈马德国际机场','Hamad']]},
  {city:'马斯喀特',region:'阿曼',aliases:'Oman Muscat',airports:[['MCT','马斯喀特国际机场','Muscat International']]},
  {city:'曼谷',region:'泰国',aliases:'Thailand Bangkok',airports:[['BKK','素万那普国际机场','Suvarnabhumi'],['DMK','廊曼国际机场','Don Mueang']]},
  {city:'普吉',region:'泰国',aliases:'Thailand Phuket',airports:[['HKT','普吉国际机场','Phuket International']]},
  {city:'伦敦',region:'英国',aliases:'London UK United Kingdom',airports:[['LHR','希思罗机场','Heathrow'],['LGW','盖特威克机场','Gatwick'],['STN','斯坦斯特德机场','Stansted'],['LTN','卢顿机场','Luton'],['LCY','伦敦城市机场','London City']]},
  {city:'巴黎',region:'法国',aliases:'Paris France',airports:[['CDG','戴高乐机场','Charles de Gaulle'],['ORY','奥利机场','Orly']]},
  {city:'纽约',region:'美国',aliases:'New York US USA United States',airports:[['JFK','肯尼迪国际机场','John F. Kennedy'],['LGA','拉瓜迪亚机场','LaGuardia'],['EWR','纽瓦克自由国际机场','Newark Liberty']]},
  {city:'伊斯坦布尔',region:'土耳其',aliases:'Istanbul Turkey Türkiye',airports:[['IST','伊斯坦布尔机场','Istanbul'],['SAW','萨比哈格克琴国际机场','Sabiha Gokcen']]},
  {city:'苏黎世',region:'瑞士',aliases:'Zurich Switzerland',airports:[['ZRH','苏黎世机场','Zurich']]},
];
const knownCodes=new Set(airportGroups.flatMap(group=>group.airports.map(([code])=>code)));
let catalogPromise:Promise<AirportGroup[]>|undefined;
function airportCatalog() {
  return catalogPromise??=(import('./flight-airports.tsv?raw').then(({default:data})=>{
    const countries=new Intl.DisplayNames(['zh-CN'],{type:'region'}),english=new Intl.DisplayNames(['en'],{type:'region'});
    const groups=new Map<string,AirportGroup>();
    for(const line of data.split('\n')) {
      if(!line||line.startsWith('#'))continue;
      const [code,region,municipality,name]=line.split('\t');
      if(knownCodes.has(code)||!region||!name)continue;
      const city=municipality||name, key=region+'|'+city;
      let group=groups.get(key);
      if(!group){group={city,region:countries.of(region)||region,aliases:region+' '+(english.of(region)||''),airports:[]};groups.set(key,group);}
      group.airports.push([code,name,'']);
    }
    return [...airportGroups,...groups.values()];
  }).catch(error=>{catalogPromise=undefined;throw error;}));
}
/** Preserve a multi-airport city as an editable search term until a specific airport is picked. */
export function airportDraft(place:string){
  const group=airportGroups.find(g=>g.city===place);
  return group?.airports.length===1?group.airports[0][0]:place;
}
const fold=(s:string)=>s.normalize('NFKD').replace(/\p{M}+/gu,'').toLocaleLowerCase();
function AirportField({label,value,onChange,departure}:{label:string;value:string;onChange:(next:string)=>void;departure?:boolean}){
  const id=useId();
  const [open,setOpen]=useState(false),[expanded,setExpanded]=useState<string>(),[active,setActive]=useState(-1);
  const term=fold(value.trim());
  const [catalog,setCatalog]=useState(airportGroups);
  useEffect(()=>{
    if(!open)return;
    let current=true;
    void airportCatalog().then(loaded=>{if(current)setCatalog(loaded);}).catch(()=>{ /* Regional suggestions and direct IATA input stay available. */ });
    return ()=>{current=false;};
  },[open]);
  const groups=(term?catalog:airportGroups).flatMap(group=>{
    const cityMatch=fold([group.city,group.region,group.aliases].join(' ')).includes(term);
    const matches=group.airports.filter(airport=>cityMatch||fold(airport.join(' ')).includes(term));
    return matches.length?[{...group,airports:matches}]:[];
  });
  if(term.length===3)groups.sort((a,b)=>Number(b.airports.some(([code])=>code.toLowerCase()===term))-Number(a.airports.some(([code])=>code.toLowerCase()===term)));
  const rows=groups.slice(0,30).flatMap(group=>{
    const key=group.region+'|'+group.city;
    const show=expanded===key || (expanded===undefined && (!!term || groups.length===1));
    return [{key,text:group.city+'，'+group.region,group:true,expanded:show,secondary:group.airports.map(([code])=>code).join(' · ')},
      ...(show?group.airports.map(([code,title])=>({key:code,text:title,group:false,expanded:false,secondary:code})):[])];
  });
  if(/^[a-z]{3}$/i.test(term)&&!groups.some(group=>group.airports.some(([code])=>code===term.toUpperCase())))
    rows.push({key:term.toUpperCase(),text:'使用机场代码',group:false,expanded:false,secondary:term.toUpperCase()});
  function choose(i:number){
    const row=rows[i];if(!row)return;
    if(row.group){setExpanded(row.expanded?'':row.key);setActive(i);return;}
    onChange(row.key);setOpen(false);setActive(-1);
  }
  return <div className="qfs-airport" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)){setOpen(false);setActive(-1);}}}>
    <Icon name={departure?'dot':'map-pin'} size={16}/>
    <input role="combobox" aria-label={label} aria-expanded={open} aria-autocomplete="list" aria-controls={id}
      aria-activedescendant={open&&active>=0?id+'-'+active:undefined} autoComplete="off" placeholder={label} required value={value}
      onFocus={e=>{setOpen(true);e.target.select();}} onClick={()=>setOpen(true)}
      onChange={e=>{onChange(e.target.value);setActive(-1);setExpanded(undefined);setOpen(true);}}
      onKeyDown={e=>{
        if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setOpen(false);setActive(-1);}
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);const idx=Math.max(0,Math.min(rows.length-1,active+(e.key==='ArrowDown'?1:-1)));setActive(idx);document.getElementById(id+'-'+idx)?.scrollIntoView({block:'nearest'});}
        if(e.key==='Enter'&&open){const index=active>=0?active:rows.findIndex(row=>!row.group);if(index>=0){e.preventDefault();choose(index);}}
      }}/>
    {open&&<div id={id} role="listbox" aria-label={label+'列表'} className="qfs-airport-menu">
      {rows.map((row,i)=><div key={row.key} role="option" aria-selected={active===i} id={id+'-'+i}
        className={row.group?'qfs-city':'qfs-airport-option'} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(i)}>
        <Icon name={row.group?'map-pin':'airplane'} size={15}/><div><strong>{row.text}</strong>{row.group&&<small>{row.secondary}</small>}</div>
        {row.group?<span aria-hidden="true">{row.expanded?'−':'+'}</span>:<b>{row.secondary}</b>}
      </div>)}
      {!rows.length&&<p>输入机场三字码，或搜索城市和机场名称。</p>}
    </div>}
  </div>;
}

type DateRange={date:string;returnDate:string};
export const FlightTripDates=createContext<{start:string;end:string;extend:(start:string,end:string)=>Promise<boolean>}|undefined>(undefined);
const dateKey=(d:Date)=>localTime(d).slice(0,10);
function monthStart(date:Date,offset=0){return new Date(date.getFullYear(),date.getMonth()+offset,1,12);}
const shortDate=new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric'});
function pretty(date:string){return date?shortDate.format(new Date(date+'T12:00:00')):'选择日期';}

export function FlightDatesDialog({date,returnDate,round,pickReturn=false,apply,close}:{date:string;returnDate:string;round:boolean;pickReturn?:boolean;apply:(v:DateRange)=>void;close:()=>void}){
  const trip=useContext(FlightTripDates);
  const [range,setRange]=useState<DateRange>({date,returnDate:round?returnDate:''});
  const [pickingEnd,setPickingEnd]=useState(round&&pickReturn&&!!date);
  const [month,setMonth]=useState(()=>monthStart(new Date(((pickReturn&&returnDate)||date||dateKey(new Date()))+'T12:00:00')));
  const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const today=dateKey(new Date());
  function pick(day:string){
    if(round&&pickingEnd&&day>=range.date){setRange({...range,returnDate:day});setPickingEnd(false);}
    else {setRange({date:day,returnDate:''});setPickingEnd(round);}
  }
  const start=trip && range.date<trip.start?range.date:trip?.start||range.date;
  const end=trip && (range.returnDate||range.date)>trip.end?(range.returnDate||range.date):trip?.end||range.returnDate||range.date;
  const withinLimit=(Date.parse(end)-Date.parse(start))/86400000+1<=MAX_TRIP_DAYS;
  function submit(){if(trip&&(start!==trip.start||end!==trip.end)){setConfirm(true);return;}apply(range);}
  async function extend(){if(!trip||busy)return;setBusy(true);try{if(await trip.extend(start,end))apply(range);else setError('行程日期未能更新，请重试。');}catch{setError('行程日期未能更新，请重试。');}finally{setBusy(false);}}
  return createPortal(<ModalDialog aria-label={confirm?'延长旅行日期':'选择航班日期'} className={'qfs-date-dialog'+(confirm?' qfs-extend':'')} busy={busy} dismissOnBackdrop onDismiss={close}>
    <header><DialogCloseButton label="关闭日期选择" className="qfs-icon" onClick={close} disabled={busy}/><strong>{confirm?'延长旅行日期？':(range.date?pretty(range.date)+(round?' – '+pretty(range.returnDate):''):'选择航班日期')}</strong></header>
    {confirm?<><p>航班日期超出当前行程（{pretty(trip!.start)} – {pretty(trip!.end)}）。{withinLimit?'要将行程调整为 '+pretty(start)+' – '+pretty(end)+' 吗？':'行程最多支持 '+MAX_TRIP_DAYS+' 天。'}</p>{error&&<p role="alert">{error}</p>}
      <footer><button type="button" disabled={busy} onClick={()=>apply(range)}>保留原行程日期</button><button type="button" className="qfs-primary" disabled={busy||!withinLimit} onClick={()=>void extend()}>延长行程</button></footer></>:<>
      <div className="qfs-months"><button type="button" className="qfs-prev" aria-label="上个月" onClick={()=>setMonth(monthStart(month,-1))}><Icon name="chevron-left" size={16}/></button>
      {[0,1].map(offset=>{const first=monthStart(month,offset);return <section key={dateKey(first)}><h4>{first.getFullYear()} 年 {first.getMonth()+1} 月</h4>
        <div className="qfs-days">{Array.from('一二三四五六日',s=><small key={s}>{s}</small>)}{Array.from({length:(first.getDay()+6)%7},(_,i)=><span key={'gap'+i}/>)}
          {Array.from({length:new Date(first.getFullYear(),first.getMonth()+1,0).getDate()},(_,i)=>{
            const day=dateKey(new Date(first.getFullYear(),first.getMonth(),i+1,12));
            const endpoint=day===range.date||day===range.returnDate;
            return <button type="button" key={day} aria-label={day} aria-pressed={endpoint} disabled={day<today} data-between={!!range.returnDate&&day>range.date&&day<range.returnDate||undefined} onClick={()=>pick(day)}>{i+1}</button>;
          })}</div></section>;})}
      <button type="button" className="qfs-next" aria-label="下个月" onClick={()=>setMonth(monthStart(month,1))}><Icon name="chevron-right" size={16}/></button></div>
      <footer><button type="button" className="qfs-clear" onClick={()=>{setRange({date:'',returnDate:''});setPickingEnd(false);}}>清空</button><button type="button" className="qfs-primary" disabled={!range.date||range.date<today||(round&&(!range.returnDate||range.returnDate<range.date))} onClick={submit}>更新日期</button></footer>
    </>}
  </ModalDialog>,document.body);
}

export function FlightSearchForm({value,onChange,onSearch,busy,empty,children}:{value:FlightSearchDraft;onChange:(v:Partial<FlightSearchDraft>)=>void;onSearch:()=>void;busy:boolean;empty?:boolean;children?:ReactNode}){
  const [calendar,setCalendar]=useState<'depart'|'return'>();
  const today=dateKey(new Date());
  function dateControl(label:string,key:'date'|'returnDate'){
    const side=key==='date'?'depart':'return';
    return <label className={"qfs-date"+(key==="returnDate"?" qfs-return":"")}>{key==="date"?<Icon name="calendar" size={15}/>:<span aria-hidden="true">–</span>}<input type="date" aria-label={label} required min={key==='date'?today:value.date||today} value={value[key]}
      onClick={e=>{e.preventDefault();setCalendar(side);}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setCalendar(side);}}} onChange={e=>onChange({[key]:e.target.value})}/></label>;
  }
  return <form className="qfs-form" onSubmit={e=>{e.preventDefault();onSearch();}}>
    <div className="qfs-prefs"><label><Icon name="refresh" size={14}/><select aria-label="行程" value={value.round?'round':'one'} onChange={e=>onChange({round:e.target.value==='round'})}><option value="one">单程</option><option value="round">往返</option></select></label>
      <label><Icon name="user" size={14}/><select aria-label="人数" value={value.adults} onChange={e=>onChange({adults:Number(e.target.value)})}>{Array.from({length:9},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select></label>
      <label><select aria-label="舱等" value={value.cabin} onChange={e=>onChange({cabin:Number(e.target.value)})}>{flightCabins.map((c,i)=><option value={i+1} key={c}>{c}</option>)}</select></label>
      <label className="qfs-nonstop"><input type="checkbox" name="nonstop" checked={value.direct} onChange={e=>onChange({direct:e.target.checked})}/>仅直飞</label>
    </div><div className="qfs-query">
      <AirportField label="出发机场" value={value.from} onChange={from=>onChange({from})} departure/><button type="button" className="qfs-swap" aria-label="交换出发和到达机场" onClick={()=>onChange({from:value.to,to:value.from})}>⇄</button>
      <AirportField label="到达机场" value={value.to} onChange={to=>onChange({to})}/>
      {dateControl('出发日期','date')}{value.round&&dateControl('返程日期','returnDate')}
      <button type="submit" className="qfs-primary" disabled={busy}>{busy?'查询中…':'搜索航班'}</button>
    </div>{children}
    {empty&&<div className="qfs-empty"><span aria-hidden="true">👋</span><div><h3>一起找航班吧！</h3><p>选择机场和日期，查看可选航班。</p></div></div>}
    {calendar&&<FlightDatesDialog date={value.date} returnDate={value.returnDate} round={value.round} pickReturn={calendar==='return'} apply={range=>{onChange(range);setCalendar(undefined);}} close={()=>setCalendar(undefined)}/>}
  </form>;
}
