import {useEffect, useId, useState} from 'react';
import {useOnline} from '../../src/components/layout/useOnline';
import {Icon} from '../../src/components/ui/Icon';
import {desktopHost, type PlaceGuide} from '../../src/integration/desktop';
import {providerMapUrl,type ReadingPlace} from './readingPlace';
import {PlaceVisual} from './map/PlaceVisual';
import './place-guide.css';

function Source({href,children}:{href:string|undefined;children:string}) {
  return href?<a href={href} target="_blank" rel="noreferrer">{children}<Icon name="external" size={12}/></a>:null;
}
function GuidePhoto({photo}:{photo:PlaceGuide['photos'][number]}) {
  const [failed,setFailed]=useState(false);
  return failed?null:<figure><img src={photo.url} alt="" onError={()=>setFailed(true)} referrerPolicy="no-referrer"/>
    <figcaption><Source href={photo.source}>{photo.credit}</Source></figcaption></figure>;
}
export function PlaceGuidePanel({place,onMap,onEdit,hasRoute}:{place:ReadingPlace;onMap:()=>void;onEdit?:(el:HTMLElement)=>void;hasRoute:boolean}) {
  const [guide,setGuide]=useState<PlaceGuide>();
  const [error,setError]=useState(false),[retry,setRetry]=useState(0);
  const id=useId();
  const online=useOnline();
  useEffect(()=>{
    if(!online)return;
    let active=true;
    setError(false);
    const host=desktopHost();
    if(!host?.notePlaceGuide){setError(true);return;}
    void host.notePlaceGuide(place).then(result=>{if(active)setGuide(result);},()=>{if(active)setError(true);});
    return ()=>{active=false;};
  },[place.label,place.address,place.placeId,place.lat,place.lon,retry,online]);
  const address=guide?.address||place.address;
  const visualPlace={...place,lat:place.lat ?? guide?.lat,lon:place.lon ?? guide?.lon};
  const photos=(guide?.photos?.length?guide.photos:place.photo?[place.photo]:[])
    .filter(photo=>photo.source?.startsWith('https://commons.wikimedia.org/'));
  return <section className="qr-guide" aria-label="地点玩法攻略">
    <div className="qr-guide-head"><h2>{guide?.title||place.label}</h2>
      {(guide?.category || guide?.rating || address) && <div className="qr-guide-meta">
        {guide?.rating && <span><Icon name="star" size={13}/>{guide.rating}{guide.reviews? '（'+guide.reviews+'）':''}</span>}
        {guide?.category && <span>{guide.category}</span>}{address && <span><Icon name="pin" size={13}/>{address}</span>}
      </div>}
      <button className="qr-guide-map" type="button" onClick={onMap}><Icon name="map" size={14}/>{hasRoute?'查看行程地图':'查看地图'}</button>
    </div>
    <PlaceVisual place={visualPlace} large/>
    {online && photos.length>0 && <div className="qr-guide-gallery">{photos.map(photo=><GuidePhoto key={photo.url} photo={photo}/>)}</div>}
    {guide && <nav className="qr-guide-jump" aria-label="攻略目录">
      {[...(guide.summary?[['overview','概览']]:[]),...(guide.items.length?[['highlights','怎么玩']]:[]),['visit','到访信息']].map(([anchor,label])=>
        <button key={anchor} type="button" onClick={()=>document.getElementById(id+anchor)?.scrollIntoView({block:'start'})}>{label}</button>)}
    </nav>}
    {!guide && <p className="qr-guide-status" role="status">{!online?'当前离线，正在显示已保存的地点信息。':error?'暂未找到这个地点的攻略。':'正在查找地点攻略…'} {online && error && <button type="button" onClick={()=>setRetry(n=>n+1)}>重新查找</button>}</p>}
    {guide?.summary && <section id={id+'overview'} className="qr-guide-section"><h3>概览</h3><p>{guide.summary}</p><small><Source href={guide.summarySource}>{guide.summaryProvider}</Source></small></section>}
    {!!guide?.items.length && <section id={id+'highlights'} className="qr-guide-section"><h3>怎么玩</h3><ul>{guide.items.map((item,i)=>
      <li key={i}>{item.heading && <strong>{item.heading}</strong>}<p>{item.text}</p><small><Source href={item.source}>{item.provider}</Source></small></li>)}</ul></section>}
    <section id={id+'visit'} className="qr-guide-section"><h3>到访信息</h3>
      {guide?.access && <div><strong>抵达方式</strong><p>{guide.access}</p><small><Source href={guide.accessSource}>Wikivoyage</Source></small></div>}
      {!!guide?.hours?.length && <details><summary>开放时间</summary>{guide.hours.map(day=><p key={day}>{day}</p>)}<small><Source href={guide.map}>Google Maps</Source></small></details>}
      <div className="qr-guide-links"><Source href={guide?.official}>地点官网</Source><Source href={guide?.map||providerMapUrl('google',place)}>在 Google 地图查看</Source>
        {onEdit && <button type="button" onClick={e=>onEdit(e.currentTarget)}>编辑地点</button>}</div>
    </section>
  </section>;
}
