import {useEffect,useId,useMemo,useRef,useState,type FormEvent} from 'react';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {Icon} from '../../src/components/ui/Icon';
import {ReadingPlaceSearch} from './ReadingPlaceSearch';
import {mapQuery,notePlaces,type ReadingPlace} from './readingPlace';

export type CalendarSlot={date:string;start:string};

export function CalendarEventDialog({slot,zone,onClose,onSave}:{
  slot:CalendarSlot; zone:string; onClose:()=>void;
  onSave:(slot:CalendarSlot,title:string,minutes:number,place?:ReadingPlace)=>Promise<void>;
}){
  const ref=useRef<HTMLDialogElement>(null), heading=useId();
  const [mode,setMode]=useState<'search'|'custom'>('search');
  const [place,setPlace]=useState<ReadingPlace>();
  const [searching,setSearching]=useState(false);
  const [title,setTitle]=useState('');
  const [date,setDate]=useState(slot.date);
  const [start,setStart]=useState(slot.start);
  const [minutes,setMinutes]=useState(60);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const {library}=useKnowledgeLibrary();
  const places=useMemo(()=>library.notes.filter(n=>!n.archivedAt).flatMap(n=>notePlaces(n.body)),[library.notes]);
  useEffect(()=>{
    const dialog=ref.current, previous=document.activeElement;
    dialog?.showModal();
    return ()=>{dialog?.close();if(previous instanceof HTMLElement)previous.focus({preventScroll:true});};
  },[]);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(saving || !title.trim() || mode==='search'&&!place)return;
    setSaving(true);
    setError('');
    try {await onSave({date,start},title.trim(),minutes,place && {...place,url:place.url??mapQuery(place)});}
    catch(cause){setError(cause instanceof Error?cause.message:'事件未保存');setSaving(false);}
  }
  const choosing=mode==='search' && !place;
  return <dialog ref={ref} className="qpa-new-collection qpa-calendar-dialog" aria-labelledby={heading}
    onClick={event=>{
      if(event.target!==event.currentTarget || saving)return;
      const bounds=event.currentTarget.getBoundingClientRect();
      if(event.clientX<bounds.left || event.clientX>bounds.right || event.clientY<bounds.top || event.clientY>bounds.bottom)onClose();
    }}
    onCancel={event=>{event.preventDefault();if(!saving)onClose();}}>
    <header><h2 id={heading}>新增日历事件</h2>
      <button data-qd-dismiss type="button" aria-label="关闭新增事件" disabled={saving} onClick={onClose}><Icon name="close" size={18}/></button></header>
    <form onSubmit={submit}>
      <div className="qpa-collection-tabs" role="group" aria-label="事件来源">
        <button type="button" aria-pressed={mode==='search'} onClick={()=>{setMode('search');setSearching(false);}}>搜索地点</button>
        <button type="button" aria-pressed={mode==='custom'} onClick={()=>{setMode('custom');setPlace(undefined);setSearching(false);}}>自定义</button>
      </div>
      {choosing&&<div className="qpa-calendar-place">
        <ReadingPlaceSearch inline places={places} onDirty={setSearching} onChoose={value=>{setPlace(value);setTitle(value.label);setSearching(false);}}/>
        {!searching&&<div className="qpa-cal-search-empty"><Icon name="search" size={24}/><p>搜索地点或地址</p></div>}
      </div>}
      {mode==='search' && place && <div className="qpa-cal-picked">
        <Icon name="pin" size={18}/><div><strong>{place.label}</strong>{place.address&&<small>{place.address}</small>}</div>
        <button type="button" onClick={()=>{setPlace(undefined);setSearching(false);}}>更换地点</button>
      </div>}
      <fieldset className="qpa-cal-event-fields" disabled={choosing} hidden={choosing}>
        <label>事件名称<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={120} required/></label>
        <div className="qpa-calendar-fields">
          <label>日期<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label>
          <label>开始时间<input type="time" value={start} onChange={e=>setStart(e.target.value)} required/></label>
          <label>时长（分钟）<input type="number" value={minutes||''} min={1} max={1440} onChange={e=>setMinutes(Number(e.target.value))} required/></label>
        </div>
        <p className="qpa-calendar-zone-note">{zone}</p>
      </fieldset>
      {error&&<p role="alert">{error}</p>}
      <footer hidden={choosing}><button type="button" disabled={saving} onClick={onClose}>取消</button>
        <button type="submit" disabled={saving||!title.trim()||mode==='search'&&!place}>{saving?'添加中…':'添加事件'}</button></footer>
    </form>
  </dialog>;
}
