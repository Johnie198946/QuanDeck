import {useRef,useState} from 'react';
import {isStayList} from '../../src/data/maps/stayInfo';
import {StayExplorer} from './StayExplorer';
import {Icon} from '../../src/components/ui/Icon';
import {placeIcon} from '../../src/components/ui/TravelStopLabel';
import {type ReceiptPlaces} from '../../src/data/maps/receiptPlaces';
import {mapForPlaces} from '../../src/data/maps/travelCardClip';
import {providerMapUrl} from '../../src/data/maps/readingPlace';
import type {TripItem} from '../../src/data/tripPlan';
import {ItemPicture} from './TripItemPicture';
import {PlaceWebEvidence} from './PlaceWebEvidence';
import {PlaceGuidePanel} from './PlaceGuidePanel';
import {useReadingDetail} from './ReadingDetailContext';
import {TravelCardActions} from './TravelCardActions';
import {StaticMapCard,useStaticMap} from './map/StaticMapCard';
import './trip-planner.css';
import './receipt-places.css';

export function ReceiptPlacesCard({card}:{card:ReceiptPlaces}) {
  if(!card.places.length)return null;
  return isStayList(card)?<StayExplorer card={card}/>:<PlaceList card={card}/>;
}
const categories={restaurant:'餐厅',cafe:'咖啡馆',hotel:'住宿',shopping:'购物',attraction:'景点',station:'交通'};
function PlaceList({card}:{card:ReceiptPlaces}){
  const detail=useReadingDetail();
  const region=detail?.headerPlace?.editable?detail.headerPlace.label:undefined;
  const route=mapForPlaces(card,region);
  const snapshot=useStaticMap(route);
  const points=snapshot.route.stops;
  const [opened,setOpened]=useState<number>();
  const [selected,choose]=useState(0);
  const root=useRef<HTMLElement>(null);
  const title=card.title||'推荐去处';
  function show(index:number|undefined,source?:HTMLElement,guide=false){
    if(index!==undefined)choose(index);
    if(detail)detail.open({kind:'place',place:points[index??0],readOnly:true,presentation:guide?'guide':'map',
      routeOnly:true,mapRoute:route,stopIndex:index},source);
    else if(index!==undefined){
      if(guide)setOpened(opened===index?undefined:index);
      else root.current?.querySelectorAll('.q-place-row')[index]?.scrollIntoView({block:'nearest'});
    }
  }
  return <section ref={root} className="qtrip qtrip-scheduled qtrip-receipt-places" aria-label={title} contentEditable={false}>
    <div className="q-place-title">
      <h4 className="qtrip-wishlist-heading">{title} <small>{card.places.length} 处</small></h4>
      {detail&&<button type="button" className="q-place-view" onClick={e=>show(undefined,e.currentTarget)}><Icon name="map" size={15}/>一起看地图</button>}
      {card.places.length>1&&<TravelCardActions card={card} map={snapshot.route} compact/>}
    </div>
    {snapshot.points>1&&<StaticMapCard snapshot={snapshot} selected={selected} onSelect={i=>show(i,root.current??undefined)}/>}
    <ol>{card.places.map((p,i)=>{
      const point=points[i];
      const key=JSON.stringify([point.label,point.placeId,point.address,i]);
      const map={from:point,stops:[point],legs:[],mode:'walking' as const};
      const item:TripItem={id:key,title:point.label,body:p.description||'',map,images:[]};
      const label=[p.area,p.category&&categories[p.category]].filter(Boolean).join(' · ');
      return <li key={key} className="q-place-row" data-current={selected===i||undefined}>
        <button type="button" className="q-place-select" aria-label={'查看地点攻略：'+point.label}
          aria-expanded={detail?undefined:opened===i} onClick={e=>show(i,e.currentTarget,true)}>
          <span className="qtrip-thumb"><ItemPicture item={item} project="" lookupPhoto={false}/></span>
          <span className="q-place-intro">
            <span className="q-place-caption"><b>{i+1}</b><Icon name={placeIcon(point.kind,point.label)} size={15}/>{label||'推荐地点'}</span>
            <strong>{point.label}<Icon name="chevron-right" size={15}/></strong>
            {(p.description||p.address)&&<span>{p.description||p.address}</span>}
          </span>
        </button>
        <div className="qtrip-receipt-place-actions">
          {detail?<button type="button" className="q-place-view" aria-label={'地图定位：'+point.label}
            onClick={e=>show(i,e.currentTarget)}><Icon name="map-pin" size={14}/>位置</button>:
            <a href={providerMapUrl('google',point)} target="_blank" data-external-map rel="noreferrer"><Icon name="map-pin" size={14}/>地图</a>}
          {p.sourceUrl&&<a href={p.sourceUrl} target="_blank" rel="noreferrer">来源<Icon name="external" size={12}/></a>}
          <TravelCardActions card={{kind:'places',title:p.name,places:[p]}} map={map} compact/>
        </div>
        <PlaceWebEvidence point={point} compact/>
        {!detail&&opened===i&&<PlaceGuidePanel place={point}/>}
      </li>;
    })}</ol>
  </section>;
}
