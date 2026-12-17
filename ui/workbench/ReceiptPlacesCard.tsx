import {isStayList} from '../../src/data/maps/stayInfo';
import {StayExplorer} from './StayExplorer';
import {useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {MediaRowButton} from '../../src/components/ui/MediaRowButton';
import {receiptPlacePoint,type ReceiptPlaces} from '../../src/data/maps/receiptPlaces';
import {providerMapUrl} from '../../src/data/maps/readingPlace';
import type {TripItem} from '../../src/data/tripPlan';
import {ItemPicture} from './TripItemPicture';
import {PlaceWebEvidence} from './PlaceWebEvidence';
import {PlaceGuidePanel} from './PlaceGuidePanel';
import {useReadingDetail} from './ReadingDetailContext';
import './trip-planner.css';
import './receipt-places.css';

export function ReceiptPlacesCard({card}:{card:ReceiptPlaces}) {
  const detail=useReadingDetail();
  const [opened,setOpened]=useState<string>();
  if(isStayList(card))return <StayExplorer card={card}/>;
  const title=card.title||'推荐游玩点';
  return <section className="qtrip qtrip-scheduled qtrip-receipt-places" aria-label={title}>
    <h4 className="qtrip-wishlist-heading">{title}<small>{card.places.length} 处</small></h4>
    <ul>{card.places.map(p=>{
      const point=receiptPlacePoint(p,detail?.headerPlace?.editable?detail.headerPlace.label:undefined);
      const key=JSON.stringify([point.label,point.placeId,point.address,point.lat,point.lon]);
      const map={from:point,stops:[point],mode:'walking' as const};
      const item:TripItem={id:key,title:point.label,body:p.description||'',map,images:[]};
      const selected=key===opened;
      return <li key={key}>
        <MediaRowButton className="qtrip-row" aria-label={'查看地点攻略：'+point.label} aria-expanded={detail?undefined:selected}
          thumbnail={<span className="qtrip-thumb"><ItemPicture item={item} project="" lookupPhoto={false}/></span>}
          trailing={<Icon name="chevron-right" size={15}/>}
          onClick={e=>detail?detail.open({kind:'place',place:point,readOnly:true,presentation:'guide'},e.currentTarget):setOpened(selected?undefined:key)}>
          <span className="qtrip-row-copy"><strong><Icon name="map-pin" size={14}/>{point.label}</strong>
            {(p.description||p.address)&&<small>{p.description||p.address}</small>}</span>
        </MediaRowButton>
        <PlaceWebEvidence key={key} point={point} compact/>
        <div className="qtrip-receipt-place-actions">
          {p.sourceUrl&&<a href={p.sourceUrl} target="_blank" rel="noreferrer">来源</a>}
          <a href={providerMapUrl('google',point)} target="_blank" rel="noreferrer">Google 地图<Icon name="external" size={11}/></a>
        </div>
        {!detail&&selected&&<PlaceGuidePanel place={point}/>}
      </li>;
    })}</ul>
  </section>;
}
