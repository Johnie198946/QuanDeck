import {useRef,useState,type FormEvent} from 'react';
import type {Snapshot} from '../../src/data/types';
import type {TripDay} from '../../src/data/tripPlan';
import {Icon} from '../../src/components/ui/Icon';
import {CollectionDialog} from './ProjectCollectionDialog';
import {addCollectionToTrip,type ProjectCollectionItem} from './projectSpaceCollectionData';

export function CollectionTripDialog({snapshot,items,days,onClose,onSaved}:{
  snapshot:Snapshot;items:ProjectCollectionItem[];days:TripDay[];onClose:()=>void;onSaved:(destination:string)=>void;
}) {
  const [ids,setIds]=useState<string[]>([]);
  const [destination,setDestination]=useState('ideas');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  async function save(event:FormEvent) {
    event.preventDefault();
    if(lock.current || !ids.length)return;
    lock.current=true;setBusy(true);setError('');
    try {
      await addCollectionToTrip(snapshot,ids,destination==='ideas'?undefined:destination);
      onSaved(destination);
    } catch(cause) {setError(cause instanceof Error?cause.message:'攻略保存失败，请重试。');}
    finally {lock.current=false;setBusy(false);}
  }
  return <CollectionDialog title="合成行程攻略" onClose={onClose} busy={busy}>
    <form className="qsc-form" onSubmit={save}>
      <div className="qcf-choice-list" role="group" aria-label="选择收藏">
        {items.map(item=>{
          const index=ids.indexOf(item.id);
          return <label key={item.id}><input type="checkbox" aria-label={item.title} disabled={busy} checked={index!==-1}
            onChange={()=>setIds(current=>current.includes(item.id)?current.filter(id=>id!==item.id):[...current,item.id])}/>
            <Icon name="bookmark" size={14}/><span>{item.title}</span>{index!==-1 && <small>第 {index+1} 项</small>}</label>;
        })}
      </div>
      <label>安排到<select value={destination} disabled={busy} onChange={event=>setDestination(event.target.value)}>
        <option value="ideas">待安排</option>{days.map((day,index)=><option key={day.id} value={day.id}>Day {index+1}{day.title?' · '+day.title:''}</option>)}
      </select></label>
      {error && <p role="alert">{error}</p>}
      <footer className="qsc-form-actions"><span>按勾选顺序加入 · 已选 {ids.length} 项</span>
        <button type="submit" className="qsc-primary" disabled={!ids.length||busy}>{busy?'正在保存…':'加入行程攻略'}</button></footer>
    </form>
  </CollectionDialog>;
}
