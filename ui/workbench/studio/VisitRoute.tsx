import {legIcon} from '../../../src/data/maps/transportShapes';
import {useState} from 'react';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {desktopHost} from '../../../src/integration/desktop';
import type {MapBridge} from '../../../src/integration/mapBridge';
import {routeOptions} from '../../../src/data/maps/itineraryMap';
import {visitRoute} from '../../../src/data/maps/studioRoute';
import type {GoogleNoteMode} from '../../../src/data/noteMap';
import type {TripItem} from '../../../src/data/tripPlan';
import {travelMapsUrl} from '../../../src/data/travelRoute';
import {arrivalLabel} from '../../../src/data/travelTime';
import {TripMap} from '../TripMap';
import {useStudio} from './context';

const modes=[['walking','步行'],['transit','公交'],['driving','驾车'],['bicycling','骑行']] as const;

type Summary=Awaited<ReturnType<NonNullable<MapBridge['readGoogleAtlasSummary']>>>;
function RouteTimes({href,mode}:{href:string;mode:GoogleNoteMode}){
  const [summary,show]=useState<Summary>();
  const [loading,busy]=useState(false);
  const [failed,warn]=useState(false);
  const host=desktopHost();
  if(!host?.readGoogleAtlasSummary)return null;
  const query=new URL(href).searchParams;
  const lookup=async()=>{
    if(loading)return;
    busy(true);warn(false);
    try{
      const result=await host.readGoogleAtlasSummary!({mode,origin:query.get('origin')!,destination:query.get('destination')!,
        originPlaceId:query.get('origin_place_id')||undefined,destinationPlaceId:query.get('destination_place_id')||undefined});
      if(!result?.options?.[0]?.eta)throw Error();
      show(result);
    }catch{warn(true)}finally{busy(false)}
  };
  const option=summary?.options[0];
  return <div className="qds-route-times" aria-live="polite">
    {option&&summary?<div>
      <strong>{[option.eta,option.length].filter(Boolean).join(' · ')}</strong>
      <span>{option.rides?.map(v=>v.service).join(' → ')||option.via&&'途经 '+option.via}</span>
      {option.notice&&<span className="qds-risk">{option.notice}</span>}
      <small>Google 地图 · {new Date(summary.checkedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})} 查询，仅供参考</small>
    </div>:<>
      <button type="button" className="qds-text" disabled={loading} onClick={()=>void lookup()}>{loading?'正在查询…':failed?'重新查询':'查路线用时'}</button>
      {failed&&<small>暂未读到用时，可在 Google 地图查看路线。</small>}
    </>}
  </div>;
}

// A route preview is deliberately separate from a confirmed service. No
// duration, transit line, ticket or leg is written into the itinerary here.
export function VisitRoute({before,item,compact=false}:{before?:TripItem;item:TripItem;compact?:boolean}){
  const {note,studio,plan}=useStudio();
  const {localOnly}=routeOptions(plan,studio);
  const [selected,choose]=useState<GoogleNoteMode>();
  const route=visitRoute(before,item,selected);
  if(!before||!route)return null;
  const href=travelMapsUrl(route.from,route.to,route.mode);
  const close=()=>choose(undefined);
  const when=[arrivalLabel(before),item.visitTime?.start].filter(Boolean);
  return <>
    <a className={compact?'qds-text qds-map-approach':'qds-stop-route'} href={href} target="_blank" rel="noreferrer"
      title={before.title+' → '+item.title} aria-label={'查询 '+before.title+' 到 '+item.title+' 的路线'} aria-haspopup="dialog"
      onClick={e=>{if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey){e.preventDefault();choose(route.mode)}}}>
      <Icon name="map" size={14}/><span>{compact?'路线':'从上一站出发'}</span>{!compact&&<Icon name="chevron-right" size={12}/>}
    </a>
    {selected&&<ModalDialog className="qds-modal qds-visit-route" aria-label="两站之间的路线" onDismiss={close} dismissOnBackdrop>
      <header><strong>{before.title} → {item.title}</strong><DialogCloseButton label="关闭路线" onClick={close}/></header>
      <div className="qds-dialog-scroll">
        <div className="qds-pills" role="group" aria-label="查看出行方式">
          {modes.map(([key,label])=><button type="button" key={key} aria-pressed={key===selected} onClick={()=>choose(key)}><Icon name={legIcon(key)} size={15}/>{label}</button>)}
        </div>
        {!localOnly&&!route.from.personalPin&&!route.to?.personalPin&&<RouteTimes key={href} href={href} mode={selected}/>}
        <div className="qds-map"><TripMap owner={note.id} items={[before,item]} scopeRoute={{...route,itinerary:{view:'day',localOnly}}} key={route.mode}/></div>
      </div>
      <footer>
        <small>{when.length===2?'行程间隔　'+when.join(' – '):'路线预览'}</small>
        <a className="qr-primary-action" href={href} target="_blank" rel="noreferrer">在 Google 地图打开 <Icon name="external" size={13}/></a>
      </footer>
    </ModalDialog>}
  </>;
}
