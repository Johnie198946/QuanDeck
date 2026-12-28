import { useId, useLayoutEffect, useRef, useState } from 'react';
import { DialogCloseButton, ModalDialog } from '../../src/components/ui/ModalDialog';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { ReadingPlaceSearch } from './ReadingPlaceSearch';
import { SavedPlaceThumb } from './map/SavedPlaceThumb';
import { DestinationPreview } from './studio/DestinationRoute';
import { stopRole,stopRoles,type StopRole } from '../../src/data/maps/tripWhere';
import { mapForLocation } from '../../src/data/maps/documentMapRoutes';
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
  const originalPlace=rows.find(row=>row.id===editingStop)?.place;
  const [roadTrip,drive]=useState(!!value?.roadTrip);
  const [preview,showPreview]=useState(false);
  const [drag,moving]=useState<number>();
  const [dirty,setDirty]=useState(false);
  const [expanded,setExpanded]=useState<string>();
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const nextId=useRef(0);
  const inFlight=useRef(false);
  const add=useRef<HTMLButtonElement>(null);
  const focusList=useRef(false);
  const heading=useId();
  useLayoutEffect(()=>{
    if (focusList.current&&!searching) {
      focusList.current=false;
      add.current?.focus({preventScroll:true});
    }
  },[searching,rows]);
  function choose(chosen:ReadingPlace,_query:string,origin:string) {
    const place=origin==='direct'&&!chosen.url&&chosen.lat!=null?{...chosen,personalPin:true as const}:chosen;
    if(editingStop){
      setRows(current=>current.map(row=>row.id===editingStop
        ? {...row,place:{...place,kind:row.place.kind,days:row.place.days,role:row.place.role,travelMode:row.place.travelMode}} : row));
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
    setRows(current=>current.map(row=>{
      if(row.id!==id)return row;
      const {label,address,days,kind,role,travelMode}=row.place;
      // A manually changed name/address no longer identifies the old pin.
      const edited=change.label!=null&&change.label!==label||change.address!=null&&change.address!==address;
      const base=edited?{label,days,kind,role,travelMode,...change.label==null&&{address}}:row.place;
      return {...row,place:{...base,...change}};
    }));
  }
  function reorder(from:number,to:number){
    if(searching||from===to||to<0||to>=rows.length)return;
    const next=rows.slice();
    next.splice(to,0,...next.splice(from,1));
    // A saved leg's mode belongs to an edge, not just its starting stop.
    setRows(next.map((row,i)=>{
      const j=rows.indexOf(row);
      return next[i+1]?.id===rows[j+1]?.id?row:{...row,place:{...row.place,travelMode:undefined}};
    }));
    requestAnimationFrame(()=>document.getElementById(heading+'-grip-'+to)?.focus());
  }
  function toggleRoad(){
    drive(!roadTrip);
    setRows(previous=>previous.map(row=>({...row,place:{...row.place,travelMode:undefined}})));
  }
  const invalid=rows.some(({place})=>place.kind!=='via' && place.days!==undefined && (!Number.isSafeInteger(place.days)||place.days<1));
  const stops=rows.map(row=>row.place);
  async function save() {
    if (inFlight.current || !rows.length || dirty || invalid) return;
    inFlight.current=true;setSaving(true);setError('');
    try {
      await onConfirm({stops,roadTrip});
      onClose();
    } catch (cause) {
      inFlight.current=false;setSaving(false);setError(cause instanceof Error ? cause.message : '地点未能保存，请重试。');
    }
  }
  return createPortal(<ModalDialog className="qr-place-picker" aria-labelledby={heading}
    initialFocus={searching ? 'input[role=combobox]' : add} busy={saving} dismissOnBackdrop
    onDismiss={()=>{if(!inFlight.current)onClose();}}>
    <header><DialogCloseButton className="qr-place-icon qr-place-close" label="取消选择地点" disabled={saving} onClick={onClose} size={17}/>
      <h2 id={heading}>选择地点</h2></header>
    <form onSubmit={e=>{e.preventDefault();void save();}}>
      <fieldset disabled={saving}>
        {rows.length>0 && <ol className="qr-place-stops" aria-label="已选地点">{rows.map(({id,place},i)=>{
          const details=expanded===id;
          return <li key={id} data-moving={drag===i||undefined} onDragOver={e=>{if(drag!=null)e.preventDefault()}}
            onDrop={e=>{if(drag!=null){e.preventDefault();reorder(drag,i);moving(undefined)}}}>
            <div className="qr-place-stop-line">
              {rows.length>1&&<button type="button" className="qr-place-icon" id={heading+'-grip-'+i} disabled={searching}
                aria-label={'调整顺序 · '+place.label} title="拖动排序，或用上下键移动" draggable={!searching}
                onDragStart={e=>{e.dataTransfer.setData('text/plain',String(i));moving(i)}} onDragEnd={()=>moving(undefined)}
                onClick={()=>setExpanded(details?undefined:id)}
                onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();reorder(i,i+(e.key==='ArrowUp'?-1:1))}}}>
                <Icon name="grip" size={14}/></button>}
              <SavedPlaceThumb place={place}/>
              <button className="qr-place-name" type="button" disabled={dirty} aria-label={'更换地点 · '+place.label}
                onClick={()=>{setEditingStop(id);setExpanded(undefined);setSearching(true)}}>
                <strong>{place.label}</strong><small>{describePlace(place)}</small></button>
              <button className="qr-place-icon" type="button" aria-label={'编辑 '+place.label} aria-expanded={details} onClick={()=>setExpanded(details?undefined:id)}><Icon name="chevron-down" size={14}/></button>
              <button className="qr-place-icon" type="button" aria-label={'移除 '+place.label} onClick={()=>remove(id)}><Icon name="close" size={14}/></button>
            </div>
            {details && <div className="qr-place-stop-details"><label>地点名称<input value={place.label} required onChange={e=>update(id,{label:e.target.value})}/></label>
              <label>地址<input value={place.address||''} onChange={e=>update(id,{address:e.target.value})}/></label>
              <PlaceMapLinks place={place}/>{rows.length>1&&<span className="qr-place-move">
                <button type="button" disabled={!i||searching} onClick={()=>reorder(i,i-1)}>上移</button>
                <button type="button" disabled={i===rows.length-1||searching} onClick={()=>reorder(i,i+1)}>下移</button></span>}</div>}
            <div className="qr-place-stay">
              {place.kind!=='via' && <label><input type="number" inputMode="numeric" min="1" step="1" aria-label={place.label+' 的停留天数'} placeholder="天数"
                value={place.days??''} onChange={e=>update(id,{days:e.target.value===''?undefined:e.target.valueAsNumber})}/><span>天</span></label>}
              <select aria-label={place.label+' 的停靠方式'} value={stopRole(place)}
                onChange={e=>{const role=e.target.value as StopRole;update(id,{role,kind:role==='stay'?'stay':'via',days:undefined})}}>
                {Object.entries(stopRoles).map(([v,label])=><option key={v} value={v}>{label}</option>)}
              </select>
            </div>
          </li>;
        })}</ol>}
        {searching && <ReadingPlaceSearch picker key={editingStop??'new'} initialQuery={originalPlace?.label} places={places} onDirty={searchChanged} onChoose={choose}/>}
        {rows.length>0 && <div className="qr-place-actions">
          {searching ? <button className="qr-place-add" type="button" onClick={()=>{setSearching(false);setDirty(false);setEditingStop(undefined);focusList.current=true;}}>{editingStop?'保留原地点':'取消添加'}</button>
            : <button ref={add} className="qr-place-add" type="button" onClick={()=>{setExpanded(undefined);setSearching(true);}}><Icon name="plus" size={14}/>添加地点</button>}
          {!searching&&<><button type="button" className="qr-place-add" aria-expanded={preview} onClick={()=>showPreview(!preview)}>
            <Icon name="map" size={14}/>{preview?'收起预览':roadTrip&&rows.length>1?'预览路线':'预览地图'}</button>
            <button type="button" role="switch" className="qr-place-road" aria-checked={roadTrip} onClick={toggleRoad}>自驾旅行<span/></button></>}
        </div>}
        {preview&&!searching&&!!stops.length&&<DestinationPreview key={JSON.stringify([roadTrip,rows.map(r=>r.id)])}
          where={{stops,roadTrip}} scope={mapForLocation({itinerary:{id:'preview',stops,roadTrip}})}/>}
        {error && <p className="qr-place-error" role="alert">{error}</p>}
        {rows.length>0 && <button type="submit" className="qr-place-save" disabled={saving||dirty||invalid||rows.some(r=>!r.place.label.trim())}>{saving?'保存中…':'保存'}</button>}
      </fieldset>
    </form>
  </ModalDialog>,document.body);
}
