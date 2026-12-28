import {useId,useMemo,useState,type FormEvent,type ReactNode} from 'react';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import { DialogCloseButton, ModalDialog } from '../../src/components/ui/ModalDialog';
import {nextDate} from '../../src/data/timeline';
import {Icon} from '../../src/components/ui/Icon';
import {PlaceThumb,ReadingPlaceSearch} from './ReadingPlaceSearch';
import {mapQuery,notePlaces,type ReadingPlace} from '../../src/data/maps/readingPlace';

export type CalendarSlot={date:string;start:string;duration?:number};

export type CalendarEventDraft=CalendarSlot & {title:string; minutes:number; dayIndex?:number; place?:ReadingPlace; itemId?:string};
export interface CalendarChoice {id:string; title:string; location:string; dayIndex?:number; preview?:ReactNode}
export function CalendarEventDialog({slot,zone,onClose,onSave,choices,selected,range,undatedDays,details,quickPlace=false}:{
  details?:ReactNode;
  choices?:CalendarChoice[]; selected?:{id:string;title:string;minutes?:number};
  range?:{first:string;last:string}; undatedDays?:string[]; quickPlace?:boolean;
  slot:CalendarSlot; zone:string; onClose:()=>void;
  onSave:(event:CalendarEventDraft)=>Promise<void>;
}){
  const heading=useId();
  const [mode,setMode]=useState<'search'|'existing'|'custom'>(selected ? 'existing' : 'search');
  const [place,setPlace]=useState<ReadingPlace>();
  const [searching,setSearching]=useState(false);
  const [title,setTitle]=useState(selected?.title??'');
  const [itemId,setItemId]=useState(selected?.id);
  const [dayIndex,setDayIndex]=useState(0);
  const [query,setQuery]=useState('');
  const [date,setDate]=useState(slot.date);
  const [start,setStart]=useState(slot.start);
  const [minutes,setMinutes]=useState(selected?.minutes??slot.duration??60);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const {library}=useKnowledgeLibrary();
  const places=useMemo(()=>library.notes.filter(n=>!n.archivedAt).flatMap(n=>notePlaces(n.body)),[library.notes]);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!title.trim() || mode==='search'&&!place)return;
    await save({date,start,title:title.trim(),minutes,dayIndex:undatedDays?dayIndex:undefined,place:mode==='search' ? place : undefined,itemId:mode==='existing' ? itemId : undefined});
  }
  async function save(draft:CalendarEventDraft){
    if(saving)return;
    setSaving(true);
    setError('');
    try {await onSave({...draft,place:draft.place && {...draft.place,url:draft.place.url??mapQuery(draft.place)}});}
    catch(cause){setError(cause instanceof Error?cause.message:'事件未保存');setSaving(false);}
  }
  function changeSource(next:typeof mode){
    if(saving || next===mode)return;
    setMode(next);setSearching(false);setPlace(undefined);setItemId(undefined);setTitle('');setQuery('');setDayIndex(0);
  }
  const pickingExisting=mode==='existing';
  const choosing=mode==='search' && !place || pickingExisting && !itemId;
  const matches=choices?.filter(row=>(row.title+' '+row.location).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const submitLabel=selected?'保存安排':'添加事件';
  return <ModalDialog className="qpa-new-collection qpa-calendar-dialog" data-trip-picker={quickPlace && !selected || undefined} aria-labelledby={heading} initialFocus={quickPlace && !selected ? '.qr-place-query input' : undefined} onDismiss={onClose} busy={saving} dismissOnBackdrop>
    <header><h2 id={heading}>{selected?'调整日历安排':'新增日历事件'}</h2>
      <DialogCloseButton label="关闭新增事件" onClick={onClose} disabled={saving}/></header>
    <form onSubmit={submit}>
      {!selected && <div className="qpa-collection-tabs" role="group" aria-label="事件来源">
        <button type="button" aria-pressed={mode==='search'} onClick={()=>changeSource('search')}>搜索地点</button>
        {choices && <button type="button" aria-pressed={mode==='existing'} onClick={()=>changeSource('existing')}>收藏</button>}
        {!quickPlace && <button type="button" aria-pressed={mode==='custom'} onClick={()=>changeSource('custom')}>自定义</button>}
        {quickPlace && <span className="qpa-cal-slot-summary">{date} · {start} · {minutes} 分钟</span>}
      </div>}
      {pickingExisting && !itemId && <div className="qpa-calendar-place">
        <input type="search" aria-label="搜索收藏" placeholder="搜索收藏" value={query} onChange={e=>setQuery(e.target.value)}/>
        <ul className="qpa-cal-choices">{matches?.map(row=><li key={row.id}><button type="button" onClick={()=>{
          setItemId(row.id);setTitle(row.title);setDayIndex(row.dayIndex??0);
          if(quickPlace && !undatedDays)void save({date,start,title:row.title,minutes,itemId:row.id});
        }} disabled={saving}><span className="qpa-cal-choice-icon">{row.preview??<Icon name="bookmark" size={16}/>}</span><span className="qpa-cal-choice-copy"><strong>{row.title}</strong><small>{row.location}</small></span></button></li>)}</ul>
        {!matches?.length && <p className="qpa-cal-search-empty">{query.trim()?'没有匹配的收藏':'还没有可以安排的收藏'}</p>}
      </div>}
      {pickingExisting && itemId && !selected && <button type="button" className="qtrip-sub" onClick={()=>setItemId(undefined)}>更换条目</button>}
      {mode==='search' && choosing&&<div className="qpa-calendar-place">
        <ReadingPlaceSearch placesOnly={quickPlace} places={places} onDirty={setSearching} onChoose={(chosen,_,origin)=>{
          const value=origin==='direct'&&!chosen.url&&chosen.lat!=null?{...chosen,personalPin:true as const}:chosen;
          setPlace(value);setTitle(value.label);setSearching(false);
          if(quickPlace && !undatedDays)void save({date,start,title:value.label,minutes,place:value});
        }}/>
        {!searching&&<div className="qpa-cal-search-empty"><Icon name="search" size={24}/><p>搜索地点或地址</p></div>}
      </div>}
      {mode==='search' && place && <div className="qpa-cal-picked">
        <PlaceThumb place={place}/><div><strong>{place.label}</strong>{place.address&&<small>{place.address}</small>}</div>
        <button type="button" onClick={()=>{setPlace(undefined);setSearching(false);}}>更换地点</button>
      </div>}
      <fieldset className="qpa-cal-event-fields" disabled={choosing} hidden={choosing}>
        <label>事件名称<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={120} required/></label>
        <div className="qpa-calendar-fields">
          <label>日期<input type="date" min={range?.first} max={range?.last} value={date} onChange={e=>setDate(e.target.value)} required/></label>
          <label>开始时间<input type="time" value={start} onChange={e=>setStart(e.target.value)} required/></label>
          <label>时长（分钟）<input type="number" value={minutes||''} min={1} max={1440} onChange={e=>setMinutes(Number(e.target.value))} required/></label>
        </div>
        {undatedDays && <label>对应行程日<select value={dayIndex} onChange={e=>setDayIndex(Number(e.target.value))}>
          {undatedDays.map((day,index)=><option key={index} value={index}>{day}</option>)}</select></label>}
        {undatedDays && date && <p role="status">保存后，出发日期将设为 {nextDate(date,-dayIndex)}。</p>}
        <p className="qpa-calendar-zone-note">{zone}</p>
      </fieldset>
      {details}
      {error&&<p role="alert">{error}</p>}
      <footer hidden={choosing}><button type="button" disabled={saving} onClick={onClose}>取消</button>
        <button type="submit" disabled={saving||!title.trim()||mode==='search'&&!place}>{saving?'保存中…':submitLabel}</button></footer>
    </form>
  </ModalDialog>;
}
