import {memo,useContext,useMemo} from 'react';
import {ReceiptNote} from '../../../src/components/results/receiptMarkdownSections';
import {hashText} from '../../../src/data/contentHash';
import {mapRequest} from '../../../src/data/maps/documentMapRoutes';
import {routeStops,type GoogleNoteRoute} from '../../../src/data/noteMap';
import {RouteOutline} from './RouteOutline';
import '../directions-card.css';

/** Read the stored geometry synchronously. Scrolling cannot acquire a new map frame,
 * trigger a geocoding request or change the map the reader intentionally opened. */
export function useStaticMap(route:GoogleNoteRoute){
  const note=useContext(ReceiptNote);
  const request=mapRequest(route);
  const key=useMemo(()=>hashText(request),[request]);
  const saved=note?.travelSnapshots?.maps?.[key];
  const content=JSON.stringify(route);
  return useMemo(()=>{
    const source=JSON.parse(content) as GoogleNoteRoute;
    const stops=routeStops(source).map((p,i)=>({...p,...saved?.pins[i]}));
    const points=stops.filter(p=>p.lat!=null&&p.lon!=null).length;
    const journeys=saved?.journeys?.some(j=>j.routes.length)?saved.journeys:undefined;
    return {key,route:{...source,from:stops[0],stops,...(source.to&&{to:stops.at(-1)})},points,journeys};
  },[content,key,saved]);
}

export const StaticMapCard=memo(function StaticMapCard({snapshot,selected,onSelect,segments,notice}:{
  snapshot:ReturnType<typeof useStaticMap>;selected:number;onSelect?:(index:number)=>void;notice?:string;
  segments?:{caption:string;coordinates?:[number,number][]}[];
}){
  const {key,points,route,journeys}=snapshot;
  const located=!!points||!!journeys||segments?.some(s=>s.coordinates?.length);
  return <div className="qr-directions-map q-map-static" data-cache-key={key} data-located={!!located}>
    <RouteOutline route={route} segments={journeys?undefined:segments} journeys={journeys} selected={selected}
      showPhotos={false} onSelect={onSelect} notice={journeys?'已保存的路线':notice??(located?'地点分布':'地点清单')}/>
  </div>;
});
