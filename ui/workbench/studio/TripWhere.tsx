import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {useContext,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {DestinationPreview} from './DestinationRoute';
import {StudioContext} from './context';
import {PlaceCover} from './Pictures';
import {pickerPlace,currentDestination} from '../../../src/data/maps/tripDestinations';
import {areaCover} from '../../../src/data/maps/placeMedia';
import {destinationArea} from '../../../desktop/app/travel-query.mjs';
import {useTripPlaces} from '../useTripPlaces';
import {areaLandmark,catalogVisual,landmarkPhoto} from '../map/placeSearchPhotos';
import {Icon} from '../../../src/components/ui/Icon';
import {hasSecret} from '../../../src/data/chat/privacy';
import type {ReadingPlace} from '../../../src/data/maps/readingPlace';
import {destinationNames,destinationStop,undecided,stopRoles,stopRole,type StopRole,type DestinationStop as ReadingStop} from '../../../src/data/maps/tripWhere';
import type {TripBrief} from '../../../src/data/tripBrief';
import {StopThumb} from './TripPlaceThumb';
import {ReadingPlaceSearch,PlaceCredits} from '../ReadingPlaceSearch';
import {directPlace} from '../placeSuggestions';
import '../reading-place-picker.css';
import {useTripReorder} from '../tripRowMotion';
import './trip-where.css';
import '../trip-gestures.css';

const empty:ReadingPlace[]=[];
type Destination=Pick<TripBrief,'destination'|'where'>;
export function TripWhere({value,change,editing}:{value:TripBrief;change:(draft:Destination)=>void;editing?:boolean}){
  const context=useContext(StudioContext);
  const current=editing?context?.places:undefined;
  const candidates=useMemo(()=>current?.map(pickerPlace)??empty,[current]);
  const initial=value.destination===undecided?'':value.destination;
  // Legacy notes contain one free-form destination. Keep its wording intact,
  // including punctuation that may be part of a real place name.
  const [rows,setRows]=useState<ReadingStop[]>(()=>value.where?.stops.map(stop=>currentDestination(stop,current||[]))||
    (editing&&initial?[{label:initial,kind:'stay'}]:[]));
  const [draft,edit]=useState<number|undefined>(rows.length?undefined:0);
  const [seed,setSeed]=useState(!rows.length?initial:'');
  const [text,type]=useState(seed);
  const [driving,setDriving]=useState(value.where?.roadTrip===true);
  const [preview,showPreview]=useState(false);
  const [problem,warn]=useState('');
  const [moving,move]=useState<number>();
  const [over,highlight]=useState<number>();
  const {list,capture}=useTripReorder();
  function endDrag(){move(undefined);highlight(undefined)}
  const [order,orderAt]=useState<number>();
  const add=useRef<HTMLButtonElement>(null);
  const restore=useRef(false);
  const road=driving;
  const exact=useRef<ReadingPlace|undefined>(undefined);
  // An old, name-only trip can show an online cover without changing the
  // saved note or sending a sentence to a third-party provider.
  const legacy=rows.length===1&&!rows[0].catalogPhoto&&!rows[0].openSource&&!rows[0].personalPin&&
    !rows[0].placeId&&rows[0].lat==null&&!rows[0].placeKey&&destinationArea(rows[0].label);
  const lookup=useTripPlaces(legacy?legacy.city:'');
  const cover=legacy&&areaCover(legacy.city,lookup.rows);
  function withCover(stops:ReadingStop[]){
    return cover?stops.map(p=>p.label===rows[0].label&&!p.catalogPhoto&&!p.placeId&&!p.placeKey&&p.lat==null&&!p.openSource&&!p.personalPin?
      {...p,locationType:p.locationType||'地区',catalogPhoto:cover}:p):stops;
  }
  const display=withCover(rows);
  const active=draft===undefined?undefined:rows[draft];
  const total=rows.reduce((sum,p)=>sum+(p.days??0),0);
  useLayoutEffect(()=>{
    if(restore.current&&draft===undefined){add.current?.focus({preventScroll:true});restore.current=false}
  },[draft]);
  function publish(stops:ReadingStop[],roadTrip=road){
    const list=withCover(stops);
    change({destination:destinationNames(list),where:list.length?{stops:list,roadTrip}:undefined});
  }
  function finish(next:ReadingStop[]){
    exact.current=undefined;
    setRows(withCover(next));publish(next);warn('');setSeed('');type('');edit(next.length?undefined:0);orderAt(undefined);restore.current=true;
  }
  function modify(index:number,patch:Partial<ReadingStop>){
    const next=rows.map((p,i)=>i===index?{...p,...patch}:p);
    setRows(withCover(next));publish(next);warn('');
  }
  function swap(from:number,to:number){
    if(from===to||to<0||to>=rows.length)return;
    const next=rows.slice();
    capture(from,to);
    next.splice(to,0,...next.splice(from,1));
    finish(next);
    requestAnimationFrame(()=>add.current?.closest('.qds-where')?.querySelectorAll<HTMLButtonElement>('.qds-where-grip')[to]?.focus());
  }
  function begin(index:number){exact.current=undefined;edit(index);setSeed(rows[index]?.label||'');type(rows[index]?.label||'');warn('');orderAt(undefined)}
  function replaced(next:ReadingPlace){
    const copy=rows.slice();
    const chosen:ReadingPlace=!next.url&&next.lat!=null&&/^[-+\d.]+,\s*[-+\d.]+$/.test(next.label)?{...next,personalPin:true}:next;
    copy[draft??rows.length]=destinationStop(chosen,active);
    return copy;
  }
  function typed(query:string){
    type(query);warn('');exact.current=undefined;
    const label=query.trim();
    if(!label||label===active?.label){publish(rows);return}
    const place=directPlace(label).choice?.place;
    publish(replaced(place||{label}));
  }
  function choose(place:ReadingPlace){
    if(hasSecret(place.label)||/[\r\n]|https?:/i.test(place.label)){warn('请只输入地点名，或选择地图中的地点。');return}
    const next=replaced(place);
    if(destinationNames(next).length>180){warn('目的地名称合计不能超过 180 字。');return}
    finish(next);
  }
  const pending=draft!==undefined&&!!text.trim()&&text.trim()!==active?.label;
  return <div className="qds-where">
    {!!rows.length&&<ol ref={list} aria-label="旅行目的地">{display.map((p,i)=>
      <li key={i} data-editing={draft===i||undefined} data-moving={moving===i||undefined}
        data-insert={moving!=null&&moving!==i&&over===i?(moving<i?'after':'before'):undefined}
        onDragOver={e=>{if(moving!=null){e.preventDefault();e.dataTransfer.dropEffect='move';highlight(i)}}}
        onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))highlight(old=>old===i?undefined:old)}}
        onDrop={e=>{if(moving!=null){e.preventDefault();swap(moving,i);endDrag()}}}>
        {rows.length>1&&<button className="qds-where-grip" type="button" aria-label={'调整顺序 · '+p.label} title="拖动排序，或用上下键移动"
          draggable={!pending} disabled={pending} aria-expanded={order===i} onClick={()=>orderAt(order===i?undefined:i)}
          onDragStart={e=>{
            const row=e.currentTarget.parentElement!,rect=row.getBoundingClientRect();
            e.dataTransfer.setDragImage(row,e.clientX-rect.left,e.clientY-rect.top);
            e.dataTransfer.setData('text/plain',String(i));e.dataTransfer.effectAllowed='move';move(i);
          }} onDragEnd={endDrag}
          onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();swap(i,i+(e.key==='ArrowUp'?-1:1))}}}>
          <Icon name="grip" size={14}/></button>}
        <StopThumb stop={p}/>
        <button className="qds-where-name" type="button" aria-label={'更换目的地 · '+p.label} onClick={()=>begin(i)} disabled={pending&&draft!==i}>
          <b>{p.label}</b><small><Icon name={placeIcon(p.locationType,p.label)} size={12}/>{stopDetail(p)}</small>
        </button>
        {(rows.length>1||p.days!=null)&&stopRole(p)==='stay'&&<label className="qds-where-days">
          <input type="number" min="1" max="60" inputMode="numeric" step="1" aria-label={p.label+' 的停留天数'} placeholder="天数"
            disabled={pending} value={p.days??''} onChange={e=>modify(i,{days:e.target.value?Number(e.target.value):undefined})}/>
          {p.days!=null&&'天'}
        </label>}
        {(rows.length>1||stopRole(p)!=='stay')&&<label className="qds-where-mode"><select value={stopRole(p)} aria-label={p.label+' 的停靠方式'} disabled={pending}
          onChange={e=>{const role=e.target.value as StopRole;modify(i,{role,kind:role==='stay'?'stay':'via',days:undefined})}}>
          {Object.entries(stopRoles).map(([role,label])=><option key={role} value={role}>{label}</option>)}
        </select><Icon name="chevron-down" size={12}/></label>}
        <button type="button" className="qds-icon" aria-label={'移除目的地 · '+p.label} disabled={pending&&draft!==i}
          onClick={()=>finish(rows.filter((_,j)=>j!==i))}><Icon name="close" size={15}/></button>
        {order===i&&<div className="qds-where-order">
          <button type="button" disabled={!i} onClick={()=>swap(i,i-1)}>上移</button>
          <button type="button" disabled={i===rows.length-1} onClick={()=>swap(i,i+1)}>下移</button>
        </div>}
      </li>)}</ol>}
    {draft!==undefined&&<ReadingPlaceSearch picker destination places={candidates} key={draft} initialQuery={seed}
      inputLabel="目的地" placeholder="搜索城市、地区或具体地点" onDirty={(_,query)=>typed(query)} onChoose={choose}
      onMatch={(term,place)=>{
        if(term!==text.trim()||!term||!pending)return;
        exact.current=place;
        if(place&&place.label===term)publish(replaced(place));
      }}/>}
    {draft!==undefined&&!text.trim()&&!!current?.length&&<div className="qds-where-recent" aria-label="从本次旅行选择">
      {current.filter(p=>context?.studio.favorites.includes(p.key)).slice(0,5).map(place=>
        <button type="button" key={place.key} onClick={()=>choose(pickerPlace(place))} title={place.name}>
          <PlaceCover place={place} placeArt/><span>{place.name}</span>
        </button>)}
    </div>}
    <div className="qds-where-actions">
      {draft===undefined?<button type="button" ref={add} onClick={()=>begin(rows.length)}><Icon name="plus" size={14}/>添加地点</button>:
        <>{pending&&<button type="button" onClick={()=>choose(exact.current||directPlace(text.trim()).choice?.place||{label:text.trim()})}>
          <Icon name="check" size={14}/>{active?'确认更换':'添加地点'}</button>}
          {rows.length?<button type="button" onClick={()=>finish(rows)}>{active?'保留原地点':'取消添加'}</button>:
            <button type="button" aria-pressed={value.destination===undecided}
              onClick={()=>{type('');edit(undefined);warn('');change({destination:undecided,where:undefined})}}>还没想好</button>}</>}
      {draft===undefined&&!!rows.length&&<button type="button" aria-expanded={preview} onClick={()=>showPreview(!preview)}>
        <Icon name="map" size={14}/>{preview?'收起预览':road&&rows.length>1?'预览路线':'预览地图'}</button>}
      {(draft!==undefined||!!rows.length)&&<button type="button" className="qds-where-road" role="switch" aria-checked={road} disabled={pending}
        onClick={()=>{setDriving(!road);if(rows.length)publish(rows,!road)}}>自驾旅行<span/></button>}
    </div>
    {preview&&draft===undefined&&!!rows.length&&<DestinationPreview places={current} where={{stops:display,roadTrip:road}}
      key={JSON.stringify([road,rows.map(s=>[s.label,s.lat,s.lon,s.placeId])])}/>}
    {display.length>0&&draft===undefined&&<PlaceCredits photos={display.map(p=>catalogVisual(p)||landmarkPhoto(p)||areaLandmark(p))}/>}
    {problem&&<p className="qds-risk" role="alert">{problem}</p>}
    {total>0&&<small role="status" className={total>(value.days||60)?'qds-risk':''}>已分配 {total} 天{value.days?' / 共 '+value.days+' 天':''}</small>}
  </div>;
}

function stopDetail(stop:ReadingStop){
  const area=!stop.personalPin&&stop.lat==null&&destinationArea(stop.label);
  if(area&&!stop.address)return area.city===area.country?'国家或地区':area.country+' · 城市或地区';
  return stop.address||[stop.lat,stop.lon].filter(n=>n!=null).join(', ')||'按名称查找';
}
