import {useRef,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {placeIcon} from '../../src/components/ui/TravelStopLabel';
import {PhotoDialog} from '../../src/components/discussion/VisualMedia';
import {providerMapUrl} from '../../src/data/maps/readingPlace';
import {mapCardForRoute} from '../../src/data/maps/travelCardClip';
import {placeKinds,placeOverview,type GuidePlace} from '../../src/data/projections/guidePlaces';
import {StaticMapCard,useStaticMap} from './map/StaticMapCard';
import {TravelCardActions} from './TravelCardActions';
import './guide-places.css';

function VenuePicture({venue}:{venue:GuidePlace}){
  const [index,select]=useState(0),[expanded,open]=useState(false);
  const [bad,fail]=useState<string[]>([]);
  const usable=venue.photos.filter(image=>!bad.includes(image.url));
  const active=usable[index]??usable[0];
  if(!active)return null;
  return <figure>
    <button type="button" className="qgp-photo" aria-label={'查看实景 · '+venue.point.label+' · '+active.caption}
      onClick={()=>open(true)}>
      <img loading="lazy" decoding="async" referrerPolicy="no-referrer" src={active.url} alt={active.caption}
        onError={()=>{fail(prev=>[...prev,active.url]);select(0);}}/>
    </button>
    {usable.length>1&&<div className="qgp-dots">{usable.map((photo,i)=>
      <button key={photo.url} type="button" aria-label={venue.point.label+' · 第 '+(i+1)+' 张'} aria-pressed={photo===active}
        onClick={()=>select(i)} title={photo.caption}/>)}</div>}
    <figcaption>{active.source?<a href={active.source} target="_blank" rel="noreferrer">{active.credit||active.caption||'图片来源'} ↗</a>:active.caption}</figcaption>
    {expanded&&<PhotoDialog url={active.url} alt={venue.point.label} caption={[active.caption,active.credit].filter(Boolean).join(' · ')}
      source={active.source} onClose={()=>open(false)}/>}
  </figure>;
}

export function GuidePlaces({places,onMaterial,onLocate}:{
  places:GuidePlace[];onMaterial?:(id:string)=>void;onLocate?:(place:GuidePlace)=>void;
}){
  const [selected,set]=useState<string>();
  const index=Math.max(0,places.findIndex(p=>p.id===selected));
  const cards=useRef<(HTMLElement|null)[]>([]);
  const snapshot=useStaticMap(placeOverview(places));
  const pick=(i:number)=>{
    if(!places[i])return;
    set(places[i].id);cards.current[i]?.scrollIntoView({block:'nearest'});
  };
  const chosen=places[index];
  return <section className="qgp-section" aria-label="攻略地点">
    <header>
      <h3>值得停留的地方 <small>{places.length}</small></h3>
      <TravelCardActions card={mapCardForRoute(snapshot.route,'攻略地点')} map={snapshot.route} copyOnly/>
    </header>
    <div className="qgp-layout">
      <div className="qgp-list">
        {places.map((row,i)=><article ref={el=>{cards.current[i]=el;}} key={row.id} data-selected={index===i}>
          <VenuePicture venue={row}/>
          <div>
            <small><Icon name={placeIcon(row.kind,row.point.label)} size={14}/>
              {[placeKinds[row.kind]||'地点',row.area,row.days.length?row.days.map(n=>'Day '+n).join('、'):'候选'].filter(Boolean).join(' · ')}</small>
            <button className="qgp-name" type="button" aria-pressed={i===index} onClick={()=>pick(i)}>
              <span>{i+1}</span><strong>{row.point.label}</strong>
            </button>
            {row.description&&row.description!==row.point.label&&<p>{row.description}</p>}
            {row.details.length>0&&<details><summary>房型与设施</summary>{row.details.map(item=><p key={item}>{item}</p>)}</details>}
            <div className="qgp-links">
              <a href={providerMapUrl('google',row.point)} target="_blank" rel="noreferrer">地图 ↗</a>
              {row.source&&<a href={row.source} target="_blank" rel="noreferrer">原网页 ↗</a>}
              {row.materialId&&onMaterial&&<button type="button" onClick={()=>onMaterial(row.materialId!)}>查看收藏</button>}
            </div>
          </div>
        </article>)}
      </div>
      <aside aria-label="地点分布图">
        <StaticMapCard snapshot={snapshot} selected={index} onSelect={pick}/>
        <div><strong>{index+1} · {chosen.point.label}</strong>
          {chosen.point.address&&<p>{chosen.point.address}</p>}
          {onLocate&&chosen.days.length>0&&<button className="qgp-action" type="button" onClick={()=>onLocate(chosen)}>
            <Icon name="map" size={15}/>在当天地图查看</button>}
        </div>
      </aside>
    </div>
  </section>;
}
