import {useState} from 'react';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {checkedBrief,period,suggestBrief,type TripBrief} from '../../../src/data/tripBrief';
import {dateInZone} from '../../../src/data/timeline';
import {ReviewCalendarGrid} from '../ReviewDatePicker';
import {message} from './context';
import './planning.css';

type Props={initial:TripBrief;saveOnly?:boolean;context?:string;editing?:boolean;close:()=>void;save:(value:TripBrief)=>Promise<unknown>};
export function TripSetup({initial,editing,close,saveOnly,context,save}:Props){
  const [draft,set]=useState(initial),[calendar,open]=useState(false);
  const [issue,warn]=useState(''),[busy,pending]=useState(false);
  const today=dateInZone(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
  const change=(patch:Partial<TripBrief>)=>{set(d=>({...d,...patch}));warn('')};
  const {destination,companions,when,start,days}=draft;
  const typed=!start&&when.trim()?suggestBrief(when):undefined;
  const submit=async()=>{
    if(busy)return;
    pending(true);
    try{
      if(typed?.start&&typed.days&&days&&typed.days!==days)throw Error('日期范围为 '+typed.days+' 天，请核对天数或调整日期。');
      const confirmed=typed?.start?{...draft,start:typed.start,days:typed.days||days,when:period(typed.start,typed.days||days||1)}:draft;
      await save(checkedBrief(confirmed));close();
    }catch(e){warn(message(e));pending(false)}
  };
  return <ModalDialog aria-label="旅行条件" className="qds-modal qds-trip-setup" busy={busy} onDismiss={close} initialFocus="input">
    <header><strong>{editing?'调整旅行条件':'一起规划旅行'}</strong><DialogCloseButton label="返回" onClick={close}/></header>
    <form className="qds-dialog-scroll" onSubmit={e=>{e.preventDefault();void submit()}} id="qds-trip-setup">
      {context&&<p className="qds-meta">{context}</p>}
      <label>想去哪里？<input value={destination} placeholder="城市、地区，也可以是沿途的一条铁路线" maxLength={180} onChange={e=>change({destination:e.target.value})}/></label>
      <div className="qds-pills"><button type="button" aria-pressed={destination==='一起找目的地'} onClick={()=>change({destination:'一起找目的地'})}>还没想好</button></div>
      <div className="qds-brief-time"><label>什么时候出发？<input maxLength={180} placeholder="例如春节、明年二月" value={when}
          onChange={e=>change({when:e.target.value,start:undefined})}/></label>
        <label>共几天<input type="number" min="1" max="60" value={days??''} placeholder="待定"
          onChange={e=>{const n=e.target.value?+e.target.value:undefined;change({days:n,...start?{when:period(start,n||1)}:{}})}}/></label></div>
      <div className="qds-pills">
        <button type="button" aria-expanded={calendar} onClick={()=>open(!calendar)}><Icon name="calendar" size={14}/>选日期</button>
        <button type="button" aria-pressed={when==='日期灵活'} onClick={()=>{change({when:'日期灵活',start:undefined});open(false)}}>日期灵活</button>
      </div>
      {typed?.start&&<p className="qds-meta">按 {period(typed.start,typed.days||days||1)} 出发</p>}
      {calendar&&<ReviewCalendarGrid value={start||typed?.start||today} today={today} marked={new Set()} onPick={date=>{
        change({start:date,when:period(date,days||1)});open(false);
      }}/>}
      <label>和谁一起？<input maxLength={180} value={companions} placeholder="人数、同行人，或需要照顾的偏好" onChange={e=>change({companions:e.target.value})}/></label>
      <div className="qds-pills">{['一个人','两个人','和家人','和朋友','稍后决定'].map(c=>
        <button type="button" key={c} aria-pressed={companions===c} onClick={()=>change({companions:c})}>{c}</button>)}</div>
    </form>
    {issue&&<p role="alert" className="qds-risk">{issue}</p>}
    <footer><small className="qds-meta">{editing?'修改日期后会重新核对衔接':'先看想法，选好后再排日程'}</small>
      <button form="qds-trip-setup" type="submit" className="qr-primary-action" disabled={busy}>{editing?'保存条件':saveOnly?'创建旅行笔记':'开始梳理'}<Icon name="arrow-right" size={13}/></button></footer>
  </ModalDialog>;
}
