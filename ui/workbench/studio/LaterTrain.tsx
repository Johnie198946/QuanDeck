import {clockMinutes,transferLabel} from '../../../src/data/travelTime';
import {useLayoutEffect,useRef,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import type {RailOffer} from '../../../src/data/travelStudio';
import {lookupStop,sameRequest,earlierTrainQuery,directChoice,type MissedRide,type ChangeRide} from '../../../src/data/nextDeparture';
import {Icon} from '../../../src/components/ui/Icon';

type Props={direct?:boolean;query:MissedRide;value?:ChangeRide;onChange:(v?:ChangeRide)=>void};

export function LaterTrain({direct,query,value,onChange}:Props){
  const [rows,setRows]=useState<RailOffer[]>(),[loading,setLoading]=useState(false);
  const [failed,error]=useState(false);
  const lookup=desktopHost()?.laterTrains;
  const panel=useRef<HTMLElement>(null);
  const [earlier,setEarlier]=useState(false);
  const picked=(direct?directChoice(query,value):sameRequest(query,value))?.offer;
  useLayoutEffect(()=>{
    const el=panel.current;
    if(!el||!rows?.length||picked)return;
    // The extra rows open below a calendar. Reveal the results without
    // interrupting somebody who already moved on to another input.
    const active=document.activeElement;
    if(active&&active!==document.body&&!el.contains(active))return;
    el.querySelector<HTMLButtonElement>('.qds-later-choice')?.focus({preventScroll:true});
    el.scrollIntoView({block:'nearest',inline:'nearest'});
  },[rows,picked]);
  if(!lookup)return null;
  const {from,to,day,after,kind}=query;
  const source=lookupStop(from),destination=lookupStop(to);
  const early=direct?earlierTrainQuery(query):undefined;
  const active=earlier&&early||query;
  const load=async(prior=false)=>{
    if(loading)return;
    const check=prior&&early||query;
    error(false);setLoading(true);setEarlier(prior);setRows(undefined);
    try{
      const options=await lookup({from:source,to:destination,day,after:check.after,kind,connections:true});
      setRows(options.filter(offer=>(!prior||clockMinutes(offer.dep)<clockMinutes(after))&&
        sameRequest(check,{...check,offer})));
    }catch{error(true)}
    finally{setLoading(false)}
  };
  return <section ref={panel} className={'qds-later-train'+(direct?' qds-impact':'')} aria-label={direct?'核对列车班次':'后续列车'}>
    <strong>{source} → {destination}</strong>
    {(source!==from||destination!==to)&&<small>按铁路车站查询，不含往返站台的步行。</small>}
    {picked?<><p>{picked.dep}–{picked.arr} · {picked.train||picked.line}</p>
      {picked.change&&<p>{transferLabel(picked.change)}</p>}
      <small>{picked.timetable}，出发前请复核</small>
      <button type="button" className="qds-text" onClick={()=>onChange()}>重选班次</button></>:
      !rows?.length?<>{failed?<p>查询未完成，可重试或请 Agent 复核。</p>:
        rows&&<p>{earlier?'这段时间没查到更早的可用车次。':'未找到合适班次，可请 Agent 复核。'}</p>}
        <button type="button" className="qds-text" disabled={loading} onClick={()=>void load()}>
          <Icon name="ride-rail" size={15}/>{loading?'正在查班次…':'查 '+after+(direct?' 起的班次':' 后的班次')}</button></>:
        <><small>{day} · {rows[0].timetable} · {rows[0].change?'全程票价':rows[0].operator?'临行前复核':'仅直达'}</small>
          {rows.map((v,i)=><button type="button" className="qds-later-choice" key={i}
            aria-label={'改乘 '+v.dep+' '+(v.change?'经'+v.change.station+' ':'')+(v.train||v.line)} onClick={()=>onChange({...active,offer:v})}>
            <b>{v.dep} → {v.arr}</b><span>{v.train||v.line}{direct?' · '+(clockMinutes(v.arr)-clockMinutes(v.dep))+' 分钟':' · 余 '+(clockMinutes(v.dep)-clockMinutes(after))+' 分钟'}</span>
            {v.change&&<span className="qds-connection-via">{transferLabel(v.change)}</span>}
            <small>{v.fare?'¥ '+(v.icFare&&v.icFare!==v.fare?v.icFare+'–':'')+v.fare:'票价待查'}</small>
          </button>)}
        </>}
    {rows?.length?<footer><a href={rows[0].url} target="_blank" rel="noreferrer">时刻表 ↗</a>
      {rows[0].tariff&&rows[0].tariff!==rows[0].url&&<a href={rows[0].tariff} target="_blank" rel="noreferrer">票价依据 ↗</a>}</footer>:null}
    {!picked&&early&&!loading&&(earlier&&rows?.length?
      <button type="button" className="qds-text" onClick={()=>void load()}>查 {after} 起的班次</button>:
      <button type="button" className="qds-text" onClick={()=>void load(true)}>查更早班次 · {early.after}–{after}</button>)}
  </section>;
}
