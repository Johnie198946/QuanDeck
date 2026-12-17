import {createContext,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import {receiptPlacePoint,type ReceiptPlace,type ReceiptPlaces} from '../../src/data/maps/receiptPlaces';
import {stayMap,stayPhotos,type StayPhoto} from '../../src/data/maps/stayInfo';
import {nearbyStays,stayReference,withStayReference} from '../../src/data/maps/stayReferences';
import {providerMapUrl} from '../../src/data/maps/readingPlace';
import {useReadingDetail} from './ReadingDetailContext';
import {TravelCardActions} from './TravelCardActions';
import {PlaceWebEvidence} from './PlaceWebEvidence';
import './stay-explorer.css';

export const CompactStayList=createContext(false);
const labels={room:'客房',bath:'浴池',meal:'餐食',property:'旅馆'};
const bathLabel=(p:ReceiptPlace)=>p.stay?.spring==='natural'?'天然温泉':p.stay?.spring==='none'?'非温泉':'温泉待核实';
function Feature({name}:{name:IconName|'steam'}) {
  if(name!=='steam')return <Icon name={name} size={16}/>;
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
    <path d="M5 13c-5 1-5 7 7 7s12-6 7-7M7 14c-3-4 2-5 0-8m5 7c-3-4 2-5 0-10m5 11c-3-4 2-5 0-8"/>
  </svg>;
}

function StayGallery({place,open,large=false}:{place:ReceiptPlace;open?:(source:HTMLElement)=>void;large?:boolean}) {
  const [index,setIndex]=useState(0);
  const [failed,setFailed]=useState<string[]>([]);
  const all=stayPhotos(place).filter(item=>!failed.includes(item.url));
  const active=index%Math.max(1,all.length);
  const photo:StayPhoto|undefined=all[active];
  const step=(n:number)=>setIndex((active+n+all.length)%all.length);
  const touch=useRef<number>(0);
  if(!photo && !large)return null;
  const frame=photo ? <img key={photo.url} loading="lazy" alt={place.name+' · '+(photo.caption||labels[photo.kind])}
    referrerPolicy="no-referrer" src={photo.url} onError={()=>setFailed(old=>[...old,photo.url])}/> :
    <span className="qs-stay-placeholder"><Icon name="bed" size={28}/><span>暂无客房实拍</span></span>;
  return <div className="qs-stay-gallery" data-large={large||undefined}
      onTouchStart={e=>{touch.current=e.touches[0].clientX;}}
      onTouchEnd={e=>{const delta=e.changedTouches[0].clientX-touch.current;if(all.length>1&&Math.abs(delta)>48)step(delta<0?1:-1);}}
      onKeyDown={e=>{
        if(all.length<2 || !['ArrowLeft','ArrowRight'].includes(e.key))return;
        e.preventDefault();e.stopPropagation();step(e.key==='ArrowLeft'?-1:1);
      }}>
    <div className="qs-stay-frame">
      {open?<button type="button" aria-label={'查看客房与设施：'+place.name} onClick={e=>open(e.currentTarget)}>{frame}</button>:frame}
      {photo && <span className="qs-stay-image-label">{labels[photo.kind]}</span>}
      {all.length>1 && <>
        <button type="button" className="qs-stay-prev" aria-label={'上一张 · '+place.name} onClick={()=>step(-1)}><Icon name="chevron-left" size={15}/></button>
        <button type="button" className="qs-stay-next" aria-label={'下一张 · '+place.name} onClick={()=>step(1)}><Icon name="chevron-right" size={15}/></button>
        <span className="qs-stay-dots" aria-hidden="true">{all.map((item,i)=><i key={item.url} data-on={i===active}/>)}</span>
      </>}
    </div>
    {large && all.length>1 && <div className="qs-stay-film" aria-label="选择旅馆照片">
      {all.map((item,i)=><button key={item.url} type="button" aria-pressed={active===i}
        aria-label={item.caption||labels[item.kind]} onClick={()=>setIndex(i)}>
        <img loading="lazy" alt="" referrerPolicy="no-referrer" src={item.url} onError={()=>setFailed(old=>[...old,item.url])}/>
        <span>{labels[item.kind]}</span>
      </button>)}
    </div>}
    {large && photo && <div className="qs-stay-caption">
      <span aria-live="polite">{active+1} / {all.length}　{photo.caption||labels[photo.kind]}</span>
      {(photo.sourceUrl || place.sourceUrl) && <a href={photo.sourceUrl || place.sourceUrl} target="_blank" rel="noreferrer">图片来源 <Icon name="external" size={12}/></a>}
    </div>}
  </div>;
}

export function StayFacts({place,onMap}:{place:ReceiptPlace;onMap?:()=>void}){
  const stay=place.stay,ref=stayReference(place);
  const facts:[IconName|'steam',string,string|undefined][]=[
    ['bed','客房',stay?.room],['steam','温泉与浴池',[bathLabel(place),stay?.bath].filter(Boolean).join(' · ')],
    ['steam','客房浴池',stay?.roomBath],
    ['fork-knife','餐食',stay?.meals],['train','交通',stay?.access],['check-circle','其他设施',stay?.amenities?.join(' · ')],
  ];
  return <section className="qs-stay-facts" aria-label={place.name+'的客房与设施'}>
    <StayGallery key={place.name} place={place} large/>
    {place.description && <p>{place.description}</p>}
    <dl>{facts.map(([icon,name,value])=>value||['客房','餐食'].includes(name)?
      <div key={name}><dt><Feature name={icon}/>{name}</dt><dd>{value||'待核实'}</dd></div>:null)}</dl>
    <div className="qs-stay-pricing">
      <strong>{stay?.price || '指定日期的房价与空房待核实'}</strong>
      {stay?.price && <span>{stay.checkedAt?stay.checkedAt+' 查价':'查价时间未知'} · 以预订页为准</span>}
    </div>
    <div className="qs-stay-links">
      {onMap && <button className="qs-stay-primary" type="button" onClick={onMap}><Icon name="map-pin" size={15}/>看位置</button>}
      {stay?.bookingUrl && <a href={stay.bookingUrl} rel="noreferrer" target="_blank">查看房型与房价 <Icon name="external" size={13}/></a>}
      {place.sourceUrl && <a href={place.sourceUrl} rel="noreferrer" target="_blank">资料来源 <Icon name="external" size={13}/></a>}
      {ref && ref.sourceUrl!==place.sourceUrl && <a href={ref.sourceUrl} rel="noreferrer" target="_blank">旅馆官网 <Icon name="external" size={13}/></a>}
      {!onMap && <a href={providerMapUrl('google',receiptPlacePoint(place))} rel="noreferrer" target="_blank" data-external-map>Google 地图 <Icon name="external" size={13}/></a>}
    </div>
    {onMap && <PlaceWebEvidence point={receiptPlacePoint(place)} compact/>}
  </section>;
}

export function StayExplorer({card}:{card:ReceiptPlaces}){
  const detail=useReadingDetail();
  const compact=useContext(CompactStayList);
  const [expanded,setExpanded]=useState(false);
  const [local,setLocal]=useState<number>();
  const [natural,setNatural]=useState(false);
  const [extended,setExtended]=useState(true);
  const container=useRef<HTMLElement>(null);
  const region=detail?.headerPlace?.editable?detail.headerPlace.label:undefined;
  const related=useMemo(()=>nearbyStays(card.places),[card]);
  const initial=useMemo(()=>card.places.map(withStayReference),[card]);
  const candidates=extended ? initial.concat(related) : initial;
  const places=natural?candidates.filter(p=>p.stay?.spring==='natural'):candidates;
  const points=places.map(p=>({...receiptPlacePoint(p,region),kind:'hotel'}));
  const route=places.length?stayMap(points):undefined;
  // A refresh of the parent reading surface must not unregister and refit
  // the very same card. Only the base locations participate in the map key.
  const routeKey=JSON.stringify(route),listKey=JSON.stringify(places);
  const watch=detail?.routeReader?.watch;
  useEffect(()=>{
    if(container.current && watch && routeKey)return watch(container.current,JSON.parse(routeKey),JSON.parse(listKey));
  },[watch,routeKey,listKey]);
  function show(section:'map'|'rooms',source:HTMLElement,at?:number){
    if(!detail || !route)return;
    detail.open({kind:'place',place:points[at??0],presentation:'map',routeOnly:true,readOnly:true,
      stayList:places,staySection:section,mapRoute:route,stopIndex:at},source);
  }
  function filter(nextNatural:boolean,nextExtended:boolean){
    const next=nextExtended?initial.concat(related):initial;
    setNatural(nextNatural);
    setExtended(nextExtended);
    setLocal(undefined);
    if(route)detail?.filterStays?.(route,nextNatural?next.filter(p=>p.stay?.spring==='natural'):next);
  }
  const title=card.title?.replace(/\s*\d+\s*[家处]$/u,'')||'推荐住宿';
  return <section ref={container} className="qs-stay-explorer" aria-label={title} contentEditable={false}>
    <div className="qs-stay-heading"><strong>{title}</strong><small>{places.length} 家</small>
      {detail && route && <button type="button" onClick={e=>show('map',e.currentTarget)}><Icon name="map" size={15}/>看地图</button>}
      {route&&<TravelCardActions card={{kind:'places',title,places}} map={route} compact/>}</div>
    {compact && <button className="qs-stay-summary" type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {!expanded && <span className="qs-stay-stack" aria-hidden="true">{places.slice(0,3).map((p,i)=>{
        const first=stayPhotos(p)[0];
        return first && <img key={i} alt="" referrerPolicy="no-referrer" loading="lazy" src={first.url} onError={e=>{e.currentTarget.hidden=true;}}/>;
      })}</span>}
      <span>{expanded?'收起住宿卡片':places.slice(0,3).map(p=>p.name).join(' · ')}</span>
      <Icon name="chevron-down" size={16}/>
    </button>}
    {(!compact || expanded) && <>
    {(candidates.some(p=>p.stay?.spring==='natural') && candidates.some(p=>p.stay?.spring!=='natural') || !!related.length) &&
      <div className="qs-stay-filters">
        {candidates.some(p=>p.stay?.spring==='natural') && candidates.some(p=>p.stay?.spring!=='natural') &&
          <button type="button" aria-pressed={natural} onClick={()=>filter(!natural,extended)}><Feature name="steam"/>只看天然温泉</button>}
        {!!related.length && <button type="button" aria-pressed={extended} onClick={()=>filter(false,!extended)}>
          <Icon name={extended?'check':'plus'} size={14}/>{extended?'收起周边备选':'另看周边 '+related.length+' 家'}</button>}
      </div>}
    {!related.length && initial.length<3 && initial.length>1 && <p className="qs-stay-count">本次回复只有 {initial.length} 家有资料的旅馆。</p>}
    <div className="qs-stay-grid">{places.map((place,i)=>{
      const key=JSON.stringify([place.name,place.placeId,place.address,place.lat,place.lon]);
      const extra=related.includes(place);
      const info=place.stay;
      return <article key={key} className="qs-stay-tile" data-selected={detail?.selectedStay===place.name || undefined}>
        <StayGallery key={key} place={place} open={source=>detail?show('rooms',source,i):setLocal(local===i?undefined:i)}/>
        {extra && <span className="qs-stay-extra">周边备选 · 未查房价</span>}
        <button type="button" className="qs-stay-name" aria-label={'查看旅馆：'+place.name}
          onClick={e=>detail?show('map',e.currentTarget,i):setLocal(local===i?undefined:i)}>
          <strong>{place.name}</strong><Icon name="chevron-right" size={15}/>
        </button>
        <div className="qs-stay-lines">
          <span title={info?.room || place.description}><Feature name="bed"/><span>{info?.room || place.description || '房型待核实'}</span></span>
          <span data-natural={info?.spring==='natural'} title={[info?.bath,info?.roomBath].filter(Boolean).join(' · ')}><Feature name="steam"/><span>{[bathLabel(place),info?.roomBath].filter(Boolean).join(' · ')}</span></span>
          <span title={info?.meals}><Feature name="fork-knife"/><span>{info?.meals || '含餐情况待核实'}</span></span>
        </div>
        {info?.price && <strong className="qs-stay-price">参考价 · {info.price}</strong>}
        <div className="qs-stay-actions">
          {detail?<button type="button" aria-label={'地图定位：'+place.name} onClick={e=>show('map',e.currentTarget,i)}><Icon name="map-pin" size={14}/>位置</button>:
            <a href={providerMapUrl('google',points[i])} rel="noreferrer" data-external-map target="_blank"><Icon name="map-pin" size={14}/>位置</a>}
          <button type="button" aria-label={'住宿详情：'+place.name} aria-expanded={detail?undefined:local===i}
            onClick={e=>detail?show('rooms',e.currentTarget,i):setLocal(local===i?undefined:i)}>{!detail && local===i?'收起':'客房与设施'}</button>
          <TravelCardActions compact card={{kind:'places',title:place.name,places:[place]}} region={region}/>
        </div>
        <PlaceWebEvidence point={points[i]} compact/>
        {!detail && local===i && <StayFacts place={place}/>}
      </article>;
    })}</div>
    </>}
  </section>;
}
