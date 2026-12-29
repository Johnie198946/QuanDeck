import { sessionValues } from '../../src/integration/protectedStorage';
import {queueUnownedNoteFiles} from '../../src/data/noteArtworkFiles';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {AtlasModeIcon} from './routeAtlasModes';
import {placeIcon} from '../../src/data/maps/placeSymbol';
import {flightSearchSeed,atlasModeNames,atlasNoteMap,type AtlasMode,type AtlasRouteInput,type AtlasStop} from '../../src/data/maps/confirmedRoute';
import {resolveGoogleAtlasRoute} from '../../src/data/maps/googleAtlasRoute';
import {atlasFileIds} from '../../src/data/maps/routeAtlasTypes';
import {officialAtlasService} from '../../src/data/maps/officialAtlasService';
import {ensureRouteAtlas} from '../../src/data/maps/routeAtlasArtwork';
import type {NoteRouteVersion} from '../../src/data/maps/noteRouteCards';
import {routeStop,stopIdentity} from '../../src/data/maps/routeEditing';
import type {ReadingPlace} from '../../src/data/maps/readingPlace';
import type {GoogleNotePoint,GoogleNoteRoute} from '../../src/data/noteMap';
import {CheckFlightDialog,FlightItineraryCard} from './CheckFlight';
import {ConfirmedRouteCard} from './ConfirmedRouteCard';
import {useReadingDetail} from './ReadingDetailContext';
import {PlaceThumb,ReadingPlaceSearch} from './ReadingPlaceSearch';
import './note-route-block.css';

const noPlaces:ReadingPlace[]=[];
type Row={id:string;place?:AtlasStop;mode:AtlasMode;service?:string;query?:string};
type Draft={version:string;rows:Row[];picker?:string};
function recoverDraft(key:string,version:string):Draft|undefined {
  try {
    const value=JSON.parse(sessionValues.getItem(key) || 'null');
    if(value?.version===version && Array.isArray(value.rows) && value.rows.length>=2 &&
      new Set(value.rows.map((row:Row)=>row.id)).size===value.rows.length &&
      value.rows.every((row:Row)=>typeof row.id==='string' && Object.prototype.hasOwnProperty.call(atlasModeNames,row.mode) &&
        (row.query===undefined || typeof row.query==='string') && (!row.place || row.place.id===row.id && typeof row.place.label==='string')))return value;
    sessionStorage.removeItem(key);
  }catch{/* A blocked or outdated local draft leaves the confirmed route available. */}
}
function clearDraft(key:string) {try{sessionStorage.removeItem(key);}catch{/* In-memory editing still works. */}}
function pickerFor(row:Row) {return {id:row.id,initialQuery:row.query ?? row.place?.label ?? ''};}
function emptyRow():Row {return {id:crypto.randomUUID(),mode:'driving'};}
function rowsOf(route?:AtlasRouteInput):Row[] {
  return route?.stops.map((place,i)=>({id:place.id,place,mode:route.legs[i-1]?.mode ?? 'driving',service:route.legs[i-1]?.label})) ?? [emptyRow(),emptyRow()];
}
function connectRows(old:Row[],next:Row[]){
  const same=(a?:Row,b?:Row)=>a?.id===b?.id&&(!a?.place&&!b?.place||a?.place&&b?.place&&stopIdentity(a.place)===stopIdentity(b.place));
  return next.map((row,i)=>{
    const before=old.findIndex(r=>r.id===row.id);
    return !row.service||before>=0&&same(old[before],row)&&same(old[before-1],next[i-1])?row:{...row,service:undefined};
  });
}
function stopLabel(i:number,n:number) {return i===0?'起点':i===n-1?'终点':'途经点 '+i;}

export function NoteRoutePreview({card,onRestore,onFlight}:{card:NoteRouteVersion;onRestore?:()=>Promise<boolean>;onFlight?:(seed?:Record<string,string>)=>void}) {
  const detail=useReadingDetail();
  function open(point?:GoogleNotePoint,route:GoogleNoteRoute=atlasNoteMap(card.route)) {
    const index=point ? route.stops?.findIndex(p =>
      (p.placeId && p.placeId===point.placeId) || (p.label===point.label && p.lat===point.lat && p.lon===point.lon)) : undefined;
    detail?.open({kind:'place',presentation:'map',routeOnly:true,readOnly:true,mapRoute:route,
      place:point ?? route.from,stopIndex:index!==undefined && index>=0 ? index : undefined});
  }
  return <><ConfirmedRouteCard route={card.route} artwork={card.artwork} onFocus={open} onOverview={scope=>open(undefined,scope)} onRestore={onRestore}/>
    {card.flight ? <FlightItineraryCard fields={card.flight} onEdit={onFlight}/> :
      onFlight && card.route.legs.some(leg=>leg.mode==='flight') && <button type="button" className="qsg-inline-action" onClick={()=>onFlight()}><Icon name="airplane" size={15}/>找航班</button>}
  </>;
}

export function NoteRouteBlock({noteId,blockId,versionId,title,onSave,onRemove}:{
  noteId:string;blockId:string;versionId?:string;title?:string;onSave:(version:string,title:string)=>void;onRemove:()=>void
}) {
  const detail=useReadingDetail();
  const card=versionId ? detail?.routeCards?.[versionId] : undefined;
  const draftKey='quandeck.noteRouteDraft.v1.'+JSON.stringify([noteId,blockId]);
  const [restored]=useState(()=>recoverDraft(draftKey,versionId ?? ''));
  const [editing,setEditing]=useState(!versionId || !!restored);
  const [rows,setRows]=useState<Row[]>(()=>restored?.rows ?? rowsOf(card?.route));
  const [picker,setPicker]=useState(()=>{
    const row=restored?.rows.find(r=>r.id===restored.picker);
    return row ? pickerFor(row) : undefined;
  });
  const [checkingFlight,setCheckingFlight]=useState<Record<string,string>>();
  const [phase,setPhase]=useState('');
  const [error,setError]=useState('');
  const form=useRef<HTMLDivElement>(null);
  const lock=useRef(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  useLayoutEffect(()=>{
    if(!editing || lock.current)return;
    const draft:Draft={version:versionId ?? '',rows,picker:picker?.id};
    try{sessionValues.setItem(draftKey,JSON.stringify(draft));}catch{/* The live draft remains editable. */}
  },[draftKey,editing,versionId,rows,picker]);
  function cancel(){
    clearDraft(draftKey);
    if(versionId){setEditing(false);setPicker(undefined);setError('');}else onRemove();
  }
  function edit() {setRows(rowsOf(card?.route));setEditing(true);setPicker(undefined);setError('');}
  function move(i:number,j:number) {
    setRows(previous=>{
      const next=previous.slice();
      [next[i],next[j]]=[next[j],next[i]];
      return connectRows(previous,next);
    });
  }
  function choose(row:Row,place:ReadingPlace,direct:boolean) {
    const stop=routeStop(place,row.id,direct);
    setRows(previous=>connectRows(previous,previous.map(r=>r.id===row.id ? {...r,place:stop,query:undefined}:r)));
    setPicker(undefined);setError('');
    requestAnimationFrame(()=>form.current?.querySelector<HTMLButtonElement>('[data-row="'+row.id+'"] .qnr-place')?.focus());
  }
  async function save(repair=false) {
    if(lock.current || !detail?.stageRouteCard) return false;
    const currentRows=repair && card ? rowsOf(card.route) : rows;
    const stops=currentRows.flatMap(r=>r.place?[r.place]:[]);
    if(stops.length!==currentRows.length || stops.length<2) return false;
    const route:AtlasRouteInput={title:stops[0].label+' → '+stops[stops.length-1].label,stops,
      legs:stops.slice(1).map((to,i)=>({from:stops[i].id,to:to.id,mode:currentRows[i+1].mode,label:currentRows[i+1].service?.trim()||undefined}))};
    lock.current=true;setError('');setPicker(undefined);
    let inserted=false;
    try {
      setPhase('正在向 Google 地图查询路线…');
      const checked=await resolveGoogleAtlasRoute(repair && card ? card.route : route,{force:repair || !!error});
      const missing=checked.legs.findIndex((leg,i)=>{
        if(leg.google?.status==='verified' || leg.google?.status==='summary' || officialAtlasService(checked,leg))return false;
        // Google does not provide a ground route for flights. Only the two identified
        // airports may be included, with the provider's unsupported-flight status intact.
        return !(leg.mode==='flight' && leg.google?.status==='unsupported' &&
          [checked.stops[i],checked.stops[i+1]].every(p=>(p.googleName || p.placeId) && Number.isFinite(p.lat) && Number.isFinite(p.lon)));
      });
      if(missing>=0)throw Error('Google 地图未能确认「'+stops[missing].label+' → '+stops[missing+1].label+'」的'+atlasModeNames[currentRows[missing+1].mode]+'路线。请更换地点、交通方式或重试。');
      if(!mounted.current)return false;
      setPhase('正在准备路线插画…');
      const artwork=await ensureRouteAtlas(noteId,checked,card?.artwork);
      if(!mounted.current){await queueUnownedNoteFiles(atlasFileIds(artwork));return false;}
      const key=crypto.randomUUID();
      // A single draft commit stores the Markdown reference, the verified route and its owned artwork.
      onSave(key,checked.title);
      const keepFlight=card?.flight && (repair || JSON.stringify(rowsOf(card.route))===JSON.stringify(currentRows));
      detail.stageRouteCard(key,{route:checked,artwork,...(keepFlight&&{flight:card.flight})});
      inserted=true;
      await detail.commitPlace();
      clearDraft(draftKey);
      if(mounted.current)setEditing(false);
      return true;
    } catch(reason) {
      if(mounted.current){
        if(inserted)setEditing(false);
        setError(reason instanceof Error?reason.message:'路线保存失败，请重试。');
      }
      return false;
    } finally {lock.current=false;if(mounted.current)setPhase('');}
  }
  if(!editing)return <>
    {card?<NoteRoutePreview card={card} onRestore={()=>save(true)} onFlight={seed=>setCheckingFlight(seed||{})}/>:<p role="status">{title || '路线'}的本机资料缺失，可重新编辑。</p>}
    {checkingFlight && card && <CheckFlightDialog fields={{...(card.flight??flightSearchSeed(card.route)),...checkingFlight}} onClose={()=>setCheckingFlight(undefined)} onSave={async fields=>{
      if(!detail?.stageRouteCard || !mounted.current)return false;
      const key=crypto.randomUUID();
      onSave(key,card.route.title);
      detail.stageRouteCard(key,{...card,flight:fields});
      await detail.commitPlace();
      setCheckingFlight(undefined);
      return true;
    }}/>}
    <div className="qnr-tools"><button type="button" disabled={!!phase} onClick={edit}><Icon name="pencil" size={14}/>编辑路线</button>
      <button type="button" aria-label="删除路线卡" onClick={()=>{clearDraft(draftKey);onRemove();}}><Icon name="trash" size={14}/></button></div>
    {error && <p role="alert">{error}</p>}</>;
  return <div ref={form} className="qnr-editor">
    <header><Icon name="map" size={18}/><strong>{versionId?'编辑路线':'添加路线'}</strong></header>
    {card?<NoteRoutePreview card={card}/>:<div className="qnr-empty" aria-label="空白路线卡"><Icon name="map" size={30}/></div>}
    <fieldset disabled={!!phase}>
      <ol>{rows.map((row,i)=>{
        const label=stopLabel(i,rows.length);
        return <li key={row.id} data-row={row.id}>
          {i>0 && <span className="qnr-mode-choice"><AtlasModeIcon mode={row.mode} size={14}/><select className="qnr-mode" aria-label={'第 '+i+' 段交通方式'} value={row.mode} onChange={e=>{
            const mode=e.currentTarget.value as AtlasMode;
            setRows(previous=>previous.map(item=>item.id===row.id?{...item,mode,service:undefined}:item));
          }}>{Object.entries(atlasModeNames).map(([value,text])=><option value={value} key={value}>{text}</option>)}</select></span>}
          {i>0 && ['rail','bus','transit','flight','ferry'].includes(row.mode) &&
            <input className="qnr-service-name" aria-label={'第 '+i+' 段线路名称'} placeholder={row.mode==='flight'?'航司或航班':'线路名称（选填）'} value={row.service??''}
              onChange={e=>{const service=e.currentTarget.value;setRows(previous=>previous.map(item=>item.id===row.id?{...item,service}:item));}}/>}
          <div className="qnr-location">
            <button className="qnr-place" type="button" aria-label={'选择'+label} aria-expanded={picker?.id===row.id}
              onClick={()=>setPicker(picker?.id===row.id?undefined:pickerFor(row))}>
              {row.place?<PlaceThumb place={row.place}/>:<span className="qnr-icon"><Icon name="map-pin" size={19}/></span>}
              <span><strong>{row.place&&<Icon name={placeIcon(row.place.kind,row.place.label)} size={14}/>}{row.place?.label || row.query || label}</strong><small>{row.place?label:row.query?'请选择搜索结果':'搜索地点'}</small></span>
            </button>
            {i>0 && i<rows.length-1 && <div className="qnr-row-actions">
              {i>1 && <button type="button" aria-label={'上移'+label} onClick={()=>move(i,i-1)}>↑</button>}
              {i<rows.length-2 && <button type="button" aria-label={'下移'+label} onClick={()=>move(i,i+1)}>↓</button>}
              <button type="button" aria-label={'移除'+label} onClick={()=>setRows(previous=>connectRows(previous,previous.filter(r=>r.id!==row.id)))}><Icon name="close" size={14}/></button>
            </div>}
          </div>
          {picker?.id===row.id && <ReadingPlaceSearch route placesOnly places={noPlaces} initialQuery={picker.initialQuery} onChoose={(p,_,origin)=>choose(row,p,origin==='direct')}
              onDirty={(_,query)=>{
                setRows(previous=>previous.map(item=>item.id===row.id && query!==(item.place?.label ?? item.query) ? {...item,place:undefined,query}:item));
                setError('');
              }}/>}
        </li>;
      })}</ol>
      <button type="button" className="qnr-add" onClick={()=>{
        const row=emptyRow();setRows(previous=>connectRows(previous,[...previous.slice(0,-1),row,previous[previous.length-1]]));setPicker(pickerFor(row));
      }}><Icon name="plus" size={14}/>添加途经点</button>
    </fieldset>
    {phase && <p role="status">{phase}</p>}{error && <p role="alert">{error}</p>}
    <footer><button type="button" className="qnr-cancel" disabled={!!phase} onClick={cancel}>取消</button>
      <button type="button" className="qr-primary-action qnr-save" onClick={()=>void save()} disabled={!!phase || rows.some(r=>!r.place)}>{error?'重试并保存':'保存路线'}</button></footer>
  </div>;
}
