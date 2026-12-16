import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { ReadingPlaceSearch, PlaceThumb } from './ReadingPlaceSearch';
import { PlaceMapLinks } from './PlaceMapLinks';
import { describePlace } from './placeSuggestions';
import { notePlaces, type ReadingItinerary, type ReadingPlace, type ReadingStop } from '../../src/data/maps/readingPlace';
import { readKnowledge } from '../../src/data/knowledgeStore';
import './reading-place-picker.css';

interface Props {
  value?:ReadingItinerary;
  initialStop?:number;
  onConfirm:(itinerary:ReadingItinerary)=>void|Promise<void>;
  onClose:()=>void;
}
interface DraftStop {id:string; place:ReadingStop}

export function ReadingPlacePicker({value,initialStop,onConfirm,onClose}:Props) {
  const [places,setPlaces] = useState<ReadingPlace[]>([]);
  const requested=useRef(false);
  function searchChanged(changed:boolean,query:string) {
    setDirty(changed);
    if(!changed || requested.current || !query.trim())return;
    requested.current=true;
    void readKnowledge().then(library=>{
      setPlaces(library.notes.filter(note=>!note.archivedAt).flatMap(note=>notePlaces(note.body)));
    }).catch(()=>{requested.current=false;});
  }
  const [rows,setRows]=useState<DraftStop[]>(()=>(value?.stops||[]).map((place,i)=>({id:'saved-'+i,place:{...place}})));
  const [editingStop,setEditingStop]=useState<string|undefined>(()=>
    initialStop!==undefined && value?.stops[initialStop] ? 'saved-'+initialStop : undefined);
  const [searching,setSearching]=useState(!!editingStop||!rows.length);
  const originalPlace=editingStop && initialStop!==undefined ? value?.stops[initialStop] : undefined;
  const [dirty,setDirty]=useState(false);
  const [expanded,setExpanded]=useState<string>();
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const dialog=useRef<HTMLDialogElement>(null);
  const nextId=useRef(0);
  const inFlight=useRef(false);
  const add=useRef<HTMLButtonElement>(null);
  const focusList=useRef(false);
  const heading=useId();
  useLayoutEffect(()=>{
    const node=dialog.current;
    if (!node) return;
    node.showModal();
    (node.querySelector<HTMLInputElement>('input[role=combobox]')||add.current)?.focus({preventScroll:true});
    return ()=>{if(node.open) node.close();};
  },[]);
  useLayoutEffect(()=>{
    if (focusList.current&&!searching) {
      focusList.current=false;
      add.current?.focus({preventScroll:true});
    }
  },[searching,rows]);
  function choose(place:ReadingPlace) {
    if(editingStop){
      setRows(current=>current.map(row=>row.id===editingStop
        ? {...row,place:{...place,kind:row.place.kind,days:row.place.days}} : row));
      setEditingStop(undefined);
    } else {
      const id='added-'+(++nextId.current);
      setRows(current=>[...current,{id,place:{...place}}]);
    }
    setError('');
    setDirty(false);focusList.current=true;setSearching(false);
  }
  function remove(id:string) {
    const next=rows.filter(row=>row.id!==id);
    setRows(next);setError('');
    if (expanded===id) setExpanded(undefined);
    if (editingStop===id) {setEditingStop(undefined);setDirty(false);setSearching(!next.length);}
    if (!next.length) setSearching(true);
    else focusList.current=true;
  }
  function update(id:string,change:Partial<ReadingStop>) {
    setRows(current=>current.map(row=>row.id===id ? {...row,place:{...row.place,...change}} : row));
  }
  const invalid=rows.some(({place})=>place.kind!=='via' && place.days!==undefined && (!Number.isSafeInteger(place.days)||place.days<1));
  async function save() {
    if (inFlight.current || !rows.length || dirty || invalid) return;
    inFlight.current=true;setSaving(true);setError('');
    try {
      await onConfirm({stops:rows.map(({place})=>place),roadTrip:value?.roadTrip??false});
      onClose();
    } catch (cause) {
      inFlight.current=false;setSaving(false);setError(cause instanceof Error ? cause.message : '地点未能保存，请重试。');
    }
  }
  return createPortal(<dialog className="qr-place-picker" ref={dialog} aria-labelledby={heading}
    onCancel={e=>{e.preventDefault();e.stopPropagation();if(!inFlight.current) onClose();}}
    onClick={e=>{
      if (e.target!==dialog.current || inFlight.current) return;
      const rect=dialog.current.getBoundingClientRect();
      if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom) onClose();
    }}>
    <header><button data-qd-dismiss type="button" className="qr-place-icon qr-place-close" aria-label="取消选择地点" disabled={saving} onClick={onClose}><Icon name="close" size={17}/></button>
      <h2 id={heading}>选择地点</h2></header>
    <form onSubmit={e=>{e.preventDefault();void save();}}>
      <fieldset disabled={saving}>
        {rows.length>0 && <ol className="qr-place-stops" aria-label="已选地点">{rows.map(({id,place})=>{
          const details=expanded===id;
          return <li key={id}>
            <div className="qr-place-stop-line"><PlaceThumb place={place}/><div className="qr-place-name"><strong>{place.label}</strong><small>{describePlace(place)}</small></div>
              <button className="qr-place-icon" type="button" aria-label={'编辑 '+place.label} aria-expanded={details} onClick={()=>setExpanded(details?undefined:id)}><Icon name="chevron-down" size={14}/></button>
              <button className="qr-place-icon" type="button" aria-label={'移除 '+place.label} onClick={()=>remove(id)}><Icon name="close" size={14}/></button>
            </div>
            {details && <div className="qr-place-stop-details"><label>地点名称<input value={place.label} required onChange={e=>update(id,{label:e.target.value})}/></label>
              <label>地址<input value={place.address||''} onChange={e=>update(id,{address:e.target.value})}/></label>
              <PlaceMapLinks place={place}/></div>}
            <div className="qr-place-stay">
              {place.kind!=='via' && <label><input type="number" inputMode="numeric" min="1" step="1" aria-label={place.label+' 的停留天数'} placeholder="天数"
                value={place.days??''} onChange={e=>update(id,{days:e.target.value===''?undefined:e.target.valueAsNumber})}/><span>天</span></label>}
              <select aria-label={place.label+' 的停靠方式'} value={place.kind||'stay'}
                onChange={e=>update(id,e.target.value==='via'?{kind:'via',days:undefined}:{kind:'stay'})}><option value="stay">停留</option><option value="via">经停</option></select>
            </div>
          </li>;
        })}</ol>}
        {searching && <ReadingPlaceSearch picker key={editingStop??'new'} initialQuery={originalPlace?.label} places={places} onDirty={searchChanged} onChoose={choose}/>}
        {rows.length>0 && <div className="qr-place-actions">
          {searching ? <button className="qr-place-add" type="button" onClick={()=>{setSearching(false);setDirty(false);setEditingStop(undefined);focusList.current=true;}}>{editingStop?'保留原地点':'取消添加'}</button>
            : <button ref={add} className="qr-place-add" type="button" onClick={()=>{setExpanded(undefined);setSearching(true);}}><Icon name="plus" size={14}/>添加地点</button>}
        </div>}
        {error && <p className="qr-place-error" role="alert">{error}</p>}
        {rows.length>0 && <button type="submit" className="qr-place-save" disabled={saving||dirty||invalid||rows.some(r=>!r.place.label.trim())}>{saving?'保存中…':'保存'}</button>}
      </fieldset>
    </form>
  </dialog>,document.body);
}
