import {Icon} from '../../src/components/ui/Icon';
import {modeIcon} from '../../src/data/maps/transportShapes';
import {stayAccessMode} from '../../src/data/maps/confirmedRoute';
import {providerMapUrl} from '../../src/data/maps/readingPlace';
import {receiptPlacePoint,type ReceiptPlace} from '../../src/data/maps/receiptPlaces';
import {stayReference} from '../../src/data/maps/stayReferences';
import {StayFacts} from './StayExplorer';

export type StaySelection={list:ReceiptPlace[];index?:number;rooms:boolean;fromComments?:boolean;
  choose:(index:number|undefined,section:'rooms'|'map')=>void;close:()=>void};

export function StayNavigation({list,index,rooms,choose,close,fromComments}:StaySelection){
  const back=fromComments?'返回批注':'返回笔记地图';
  const current=index===undefined?undefined:list[index];
  return <header className="qs-stay-nav" aria-label="浏览推荐旅馆">
    <button type="button" className="qs-stay-close" onClick={close} aria-label={back} title={back}>
      <Icon name="chevron-left" size={16}/><span>返回</span></button>
    <div className="qs-stay-tabs">
      <button type="button" aria-pressed={!rooms} onClick={()=>choose(index,'map')}><Icon name="map-pin" size={15}/>位置</button>
      <button type="button" aria-pressed={rooms} onClick={()=>choose(index??0,'rooms')}><Icon name="bed" size={15}/>客房与设施</button>
    </div>
    <button type="button" className="qs-stay-all" aria-pressed={!current} onClick={()=>choose(undefined,'map')}>全部 {list.length} 家</button>
  </header>;
}
function StayMarker({index}:{index:number}){
  return <span className="qs-stay-marker"><Icon name="bed" size={17}/><b>{index+1}</b></span>;
}

export function StaySelectionPanel({list,index,rooms,choose}:StaySelection){
  const place=index===undefined?undefined:list[index];
  if(!place || index===undefined)return <div className="qs-stay-picker" aria-label="选择旅馆">
    {list.map((p,i)=><button key={i} type="button" onClick={()=>choose(i,'map')}><StayMarker index={i}/>{p.name}</button>)}
  </div>;
  const point=receiptPlacePoint(place);
  const ref=stayReference(place);
  return <div className="qs-stay-selection" data-rooms={rooms||undefined}>
    <div className="qs-stay-identity">
      <strong aria-live="polite"><StayMarker index={index}/>{place.name}</strong>
      {list.length>1 && <div>
        <button type="button" aria-label="上一家旅馆" onClick={()=>choose((index+list.length-1)%list.length,rooms?'rooms':'map')}><Icon name="chevron-left" size={16}/></button>
        <button type="button" aria-label="下一家旅馆" onClick={()=>choose((index+1)%list.length,rooms?'rooms':'map')}><Icon name="chevron-right" size={16}/></button>
      </div>}
    </div>
    {rooms?<div className="qs-stay-scroll" key={index}><StayFacts place={place} onMap={()=>choose(index,'map')}/></div>:
      <div className="qs-stay-address" key={index}>
        {place.address && <span><Icon name="map-pin" size={15}/>{place.address}</span>}
        {place.stay?.access && <span><Icon name={modeIcon[stayAccessMode(place.stay.access)]} size={15}/>{place.stay.access}</span>}
        <div className="qs-stay-links">
          <a href={providerMapUrl('google',point)} rel="noreferrer" target="_blank" data-external-map>Google 地图 <Icon name="external" size={13}/></a>
          {ref && <a href={ref.locationSource} rel="noreferrer" target="_blank">位置来源 <Icon name="external" size={13}/></a>}
          <button type="button" className="qs-stay-primary" onClick={()=>choose(index,'rooms')}>查看客房 <Icon name="chevron-right" size={13}/></button>
        </div>
      </div>}
  </div>;
}
