import {useSurfaceChange} from '../../../src/components/ui/surfaceMotion';
import {pendingArrival,travelRemark} from '../../../src/data/travelTime';
import {currentReminder} from '../../../src/data/tripReminders';
import {useLayoutEffect,useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {tripChecks} from '../../../src/data/studioConnections';
import {travelDay,modeName,type RailOffer} from '../../../src/data/travelStudio';
import {directions,travelConnections,visitWindow,legNotice} from '../../../src/data/maps/studioRoute';
import {checkedService,money,priceBasis} from '../../../src/data/studioBudget';
import {replaceRide} from '../../../src/data/studioStore';
import {rideConflict} from '../../../src/data/studioSchedule';
import {compactDate,week} from './Schedule';
import {itemIcon} from '../../../src/data/maps/transportShapes';
import {BudgetButton} from './Budget';
import {useStudio,message} from './context';

type Leg=ReturnType<typeof travelConnections>['legs'][number];
export function Ticket({leg,lookup}:{leg:Leg;lookup:(id:string)=>void}){
  const {plan,result,note,notify,arrange,legId,entries}=useStudio();
  const record=entries.get(leg.item),quote=record?.price,link=record?.connection;
  const {day,item,before,after}=leg;
  const j=item.journey!,remark=record?.body??travelRemark(item);
  const priced=checkedService(item,day,plan,result),service=priced?.selected;
  const [start,end]=visitWindow(item).split('–');
  const match=legId===item.id;
  const [pending,wait]=useState(false);
  const url=directions(item),gap=legNotice(item,before);
  const one=useRef<HTMLElement>(null);
  const alternatives=useRef<HTMLDetailsElement>(null);
  useLayoutEffect(()=>{
    if(!match||!one.current)return;
    if(alternatives.current)alternatives.current.open=true;
    const frame=requestAnimationFrame(()=>one.current?.scrollIntoView({block:'nearest'}));
    return ()=>cancelAnimationFrame(frame);
  },[match]);
  async function select(r:RailOffer){
    if(pending)return;
    wait(true);
    try{await replaceRide(note,item.id,day,r.dep,r.arr);notify('班次、票价和行程已同步')}
    catch(e){notify(message(e),true)}finally{wait(false)}
  }
  return <article ref={one} className="qds-ticket" data-active={match||undefined}>
    <header><span className="qds-mode" data-color={j.mode==='train'?'rail':'walk'}><Icon name={itemIcon(item)} size={19}/></span>
      <span><strong>{item.title}</strong><small>{[modeName[j.mode],service?.train||service?.line,
        j.basis==='dated'?'日期有出处':service?.operator?'运营方时刻':j.basis==='reference'?'班次参考':'建议时段'].filter(Boolean).join(' · ')}</small></span>
      {quote?<b className="qds-ticket-tag">{money(quote)}</b>:
        <b className="qds-ticket-tag">{j.basis==='plan'?'建议时段':'票价待核'}</b>}
      <button type="button" className="qds-icon" onClick={()=>arrange(item,day)} aria-label={'调整 '+item.title}><Icon name="pencil" size={14}/></button>
    </header>
    <div className="qds-axis-times">
      <div><b>{start}</b><span>{j.from||'出发地待定'}</span>{service?.platform&&<small>站台 {service.platform}</small>}</div>
      <div><i/>{item.visitTime&&!pendingArrival(item)&&<small>{item.visitTime.minutes} 分钟</small>}</div>
      <div><b>{end||'待查'}</b><span>{j.to||'目的地待定'}</span>{service?.out&&<small>站台 {service.out}</small>}</div>
    </div>
    {remark&&<p>{remark}</p>}
    {quote?<p className="qds-leg-fare">{priceBasis[quote.unit]}　{money(quote)} · {quote.note}
      {quote.source&&<>　<a href={quote.source} rel="noreferrer" target="_blank">票价依据 ↗</a></>}</p>:
      j.fare&&<p className="qds-leg-fare">{j.fare}</p>}
    {link&&<div className="qds-through" data-risk={link.slack<0||link.tight||undefined}>
      <span><Icon name="clock" size={14}/>{link.text}</span>
      {link.alternate&&<a href={link.alternate.url} target="_blank" data-risk={link.remaining<0||undefined} rel="noreferrer">
        {link.backup} ↗</a>}
    </div>}
    {!!j.backup&&<p className="qds-meta">备选　{j.backup}</p>}
    <div className="qds-actions">
      {record?.changes?record.changes.map(p=><a key={p.url} href={p.url} target="_blank" rel="noreferrer">{p.label} <Icon name="external" size={12}/></a>):url&&<a href={url} target="_blank" rel="noreferrer"><Icon name="map" size={14}/>看路线 <Icon name="external" size={12}/></a>}
      {service?.url&&<a href={service.url} target="_blank" rel="noreferrer">时刻表 <Icon name="external" size={12}/></a>}
      <button type="button" className="qds-text" onClick={()=>lookup(item.id)}>比较方案 <Icon name="chevron-right" size={12}/></button>
    </div>
    <details className="qds-ticket-check" ref={alternatives}>
      <summary>{priced?'对照 '+priced.options.length+' 个班次':'前后安排与来源'}{gap&&<small className={gap.risk?'qds-risk':''}>{gap.text}</small>}<Icon name="chevron-down" size={13}/></summary>
      {before&&<p>前一项　{visitWindow(before)}　{before.title}</p>}
      {priced?.options.map((v,i)=>{
        const active=service&&v.dep===service.dep&&v.arr===service.arr;
        const conflict=plan&&rideConflict(plan.days[day],item,v);
        return <div className="qds-option" key={i}>
          <span><strong>{v.dep} → {v.arr}</strong><small>{v.train||v.line} {v.seat}</small></span>
          <a href={v.tariff||v.url} target="_blank" rel="noreferrer">{v.fare?'JPY '+v.fare.toLocaleString():'班次原页'} ↗</a>
          {active?<b className="qds-ok">当前班次</b>:conflict?<small className="qds-risk">{conflict}</small>:
            <button type="button" className="qds-action" disabled={pending} onClick={()=>void select(v)}>改乘</button>}
        </div>;
      })}
      {after&&<p>后一项　{visitWindow(after)}　{after.title}</p>}
      {record?.caution&&<small className="qds-risk">{record.caution}</small>}
      {(record?.citations??j.sources).map(([key,title,url])=><a key={key} href={url} target="_blank" rel="noreferrer">{title} ↗</a>)}
    </details>
  </article>;
}
export function TransportBoard({legs,lookup,newRide}:{legs:Leg[];lookup:(id:string)=>void;newRide:()=>void}){
  const {plan,day,selectDay,go,result,mapDay,chooseLeg,ledger}=useStudio();
  const rails=legs.filter(l=>l.item.journey?.mode!=='walk');
  const matched=rails.filter(l=>checkedService(l.item,l.day,plan,result)?.selected);
  const today=legs.filter(l=>l.day===day);
  const tickets=useSurfaceChange<HTMLElement>(day,'step');
  const days=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const host=days.current,b=host?.children[day] as HTMLElement|undefined;
    if(host&&b)host.scrollLeft=Math.max(0,b.offsetLeft+b.offsetWidth/2-host.clientWidth/2);
  },[day]);
  if(!plan)return null;
  const current=plan.days[day],start=plan.schedule?.startDate,tip=current&&currentReminder(current,day,result);
  const issues=tripChecks(plan,result);
  const checks=issues.filter(c=>c.day>0&&c.day<=plan.days.length);
  return <>
    <div className="qds-metrics">
      <span>{rails.length} 段交通</span>{matched.length>0&&<span>{matched.length} 段有同日班次</span>}
      {ledger.allRails>0&&<span>铁路票价 {ledger.railCount} / {ledger.allRails}</span>}
      {!!issues.length&&<button type="button" className="qds-risk" onClick={()=>checks.length?document.querySelector('.qds-inspect')?.scrollIntoView({block:'nearest'}):go('sources')}>{issues.length} 处待核 <Icon name="chevron-down" size={12}/></button>}
    </div>
    <div className="qds-date-strip" role="group" aria-label="按天查交通" ref={days}>
      {plan.days.map((d,i)=>{
        const date=travelDay(start,i);
        return <button type="button" key={d.id} title={d.title} aria-pressed={day===i} data-hint={checks.some(c=>c.day===i+1)||undefined} onClick={()=>selectDay(i)}>
          <small>{week(date)||'第 '+(i+1)+' 天'}</small><b>{compactDate(date,i)}</b>
        </button>;
      })}
    </div>
    <div className="qds-transport-grid">
      <section ref={tickets}>
        <div className="qds-section-head"><h3>{current.title||'当天交通'}</h3><button type="button" className="qds-text" onClick={newRide}><Icon name="plus" size={14}/>存路线</button></div>
        {today.map(leg=><Ticket key={leg.item.id} leg={leg} lookup={lookup}/>)}
        {!today.length&&<div className="qds-empty">当天没有单独安排交通。<button type="button" className="qds-action" onClick={()=>go('schedule')}>查看行程</button></div>}
      </section>
      <aside>
        {checks.length>0&&<div className="qds-inspect"><b><Icon name="bell" size={15}/>检查衔接 · {checks.length}</b>
          {checks.map((v,i)=><button type="button" key={i} onClick={()=>v.id?chooseLeg(v.id,v.day-1):selectDay(v.day-1)}><b>{compactDate(travelDay(start,v.day-1),v.day-1)}</b>
            <span>{v.why}</span><Icon name="chevron-right" size={12}/></button>)}</div>}
        <div className="qds-context">
          <strong>当天准备</strong>
          {tip&&<p>{tip}</p>}{current.advice?.base&&<p><Icon name="bed" size={14}/>{current.advice.base}</p>}
          {current.advice?.food&&<p><Icon name="fork-knife" size={14}/>{current.advice.food}</p>}
        </div>
        <button type="button" className="qds-summary-link" onClick={()=>mapDay(day)}><Icon name="map" size={14}/>当天路线<Icon name="chevron-right" size={13}/></button>
        <BudgetButton detail/>
      </aside>
    </div>
  </>;
}

export function TransportList({legs,detail}:{legs:Leg[];detail:(id:string)=>void}){
  const {plan,result,entries}=useStudio();
  if(!plan)return null;
  return <div className="qds-transport-list">
    <div className="qds-section-head"><span>{legs.length} 段 · 当地时间</span><BudgetButton/></div>
    {plan.days.map((d,i)=>{
      const rows=legs.filter(x=>x.day===i);
      return <section key={d.id}>
        <h3>{compactDate(travelDay(plan.schedule?.startDate,i),i)}　{d.title}</h3>
        {!rows.length&&<p className="qds-meta">未安排交通</p>}
        {rows.map(({item,before})=>{
          const {from,to,mode}=item.journey!;
          const service=checkedService(item,i,plan,result)?.selected;
          const notice=legNotice(item,before);
          return <button key={item.id} type="button" onClick={()=>detail(item.id)}>
            <time>{visitWindow(item)}</time>
            <span>{from} → {to}<small>{service?.train||item.title} · {modeName[mode]}</small></span>
            <span>{entries.get(item)?.fare||'—'}
              {notice&&<small className={notice.risk?'qds-risk':''}>{notice.text}</small>}</span><Icon name="chevron-right" size={13}/>
          </button>;
        })}
      </section>;
    })}
  </div>;
}
