import {ReadingMapActions} from './map/ReadingMapActions';
import {TravelCardActions} from './TravelCardActions';
import {mapCardForRoute} from '../../src/data/maps/travelCardClip';
import {StaticMapCard,useStaticMap} from './map/StaticMapCard';
import { ReviewDialogFrame } from './ReviewDialogFrame';
import { Icon } from '../../src/components/ui/Icon';
import { useRef, useState } from 'react';
import { taskRouteEmbed, taskResultRoutes, type ResultRoute, type ResultRouteMode } from '../../src/data/taskResultRoutes';
import {directionsMap} from '../../src/data/maps/receiptMapData';
import {noteMarkdownSections} from '../../src/data/maps/noteMarkdownSections';
import type { GoogleNotePoint } from '../../src/integration/desktop';
import { useReadingDetail } from './ReadingDetailContext';
import {lastNoteMapView,type NoteMapView} from './map/noteMapSession';
import { GoogleNoteMap } from './map/GoogleNoteMap';

const modeName: Record<ResultRouteMode, string> = {
  driving:'驾车', transit:'公共交通', walking:'步行', bicycling:'骑行',
};

export function TaskResultRouteMap({text, links, onInsert}: {text:string; links?:{url:string}[]; onInsert?:(routes:readonly ResultRoute[])=>Promise<void>}) {
  return <RouteMap routes={taskResultRoutes(text,links)} onInsert={onInsert}/>;
}

// Structured route blocks have their own figures. Preview only ordinary directions links here.
export function SavedDirectionsMap({text}:{text:string}) {
  const prose=Array.from(noteMarkdownSections(text)).filter(s=>s.kind==='text').map(s=>s.text).join('\n');
  return <TaskResultRouteMap text={prose}/>;
}

function SavedPreview({route,source,stop,choose}:{route:ReturnType<typeof directionsMap>;source:string;stop:number;choose:(index:number)=>void}){
  const snapshot=useStaticMap(route);
  const title=route.stops![0].label+' → '+route.stops!.at(-1)!.label;
  return <>
    <StaticMapCard snapshot={snapshot} selected={stop} onSelect={choose} notice={snapshot.points?'站点分布':'路线站点'}/>
    <TravelCardActions card={mapCardForRoute(snapshot.route,title,source)} map={snapshot.route}/>
  </>;
}

export function RouteMap({noteMapView,routes,onInsert,onPlace}: {noteMapView?:NoteMapView;routes:ResultRoute[];onPlace?:(index:number,point:GoogleNotePoint)=>void;onInsert?:(routes:readonly ResultRoute[])=>Promise<void>}) {
  const [index, setIndex] = useState(()=>{
    if(!noteMapView)return 0;
    const last=lastNoteMapView(noteMapView.noteId);
    return last?.routeKey===noteMapView.routeKey ? Math.max(0,routes.findIndex(route=>route.source===last.variant)) : 0;
  });
  const [stop, setStop] = useState(0);
  const [point,setPoint]=useState<GoogleNotePoint>();
  const reading=useReadingDetail();
  const [expanded, setExpanded] = useState(false);
  const [insertState,setInsertState]=useState<'idle'|'saving'|'saved'>('idle');
  const [insertIssue,setInsertIssue]=useState('');
  const inserting=useRef(false);
  async function insert() {
    if(!onInsert || inserting.current || insertState==='saved')return;
    inserting.current=true;
    setInsertState('saving');
    setInsertIssue('');
    try { await onInsert(routes); setInsertState('saved'); }
    catch(error) { setInsertState('idle'); setInsertIssue(error instanceof Error ? error.message : '插入失败，请重试。'); }
    finally { inserting.current=false; }
  }
  const selected = routes[index] ?? routes[0];
  if (!selected) return null;
  const route=directionsMap(selected);
  const stops=route.stops!;
  const routeTools = (expand?: () => void) => <div className="qps-result-route-tools">
      {routes.length > 1 && <div role="group" aria-label="路线方案">{routes.map((option, i) =>
        <button type="button" key={option.source} aria-pressed={option===selected}
          aria-label={modeName[option.mode] + ' · ' + option.stops[0] + '到' + option.stops.at(-1)}
          onClick={()=>{setIndex(i);setStop(0);setPoint(undefined);}}>{modeName[option.mode]}</button>)}</div>}
      <a href={selected.source} target="_blank" rel="noreferrer">在 Google Maps 打开</a>
      {point && reading && !onPlace && <button type="button" onClick={()=>{
        setExpanded(false);
        reading.open({kind:'place',place:point,mapRoute:route,stopIndex:stop,presentation:'guide',readOnly:true});
      }}>查看地点详情</button>}
      {expand && <button type="button" aria-haspopup="dialog" className="qps-expand-route" onClick={expand}>
        <Icon name="expand" size={15}/>放大地图
      </button>}
      {expand && onInsert && <button type="button" disabled={insertState!=='idle'} className="qps-insert-route" onClick={()=>void insert()}>
        <Icon name={insertState==='saved'?'check':'plus'} size={15}/>
        {insertState==='saved'?'已插入正文':insertState==='saving'?'正在插入…':'插入正文'}
      </button>}
    </div>;
  const map = (view?:NoteMapView)=><GoogleNoteMap view={view && {...view,variant:selected.source}} route={route} publicDirections={taskRouteEmbed(selected)}
    selected={Math.min(stop, stops.length-1)} onSelect={(index,location)=>{
      const place=location ?? stops[index];
      setStop(index);
      setPoint(place);
      if(onPlace){setExpanded(false);onPlace(index,place);}
    }}/>;
  return <section className="qps-result-route" aria-label={onInsert?'任务路线地图':'路线地图'}>
    {routeTools(()=>setExpanded(true))}
    {insertIssue && <p role="alert">{insertIssue}</p>}
    {noteMapView?map(noteMapView):<SavedPreview route={route} source={selected.source} stop={stop} choose={index=>{
      setStop(index);setPoint(stops[index]);
      if(reading)reading.open({kind:'place',place:stops[index],mapRoute:route,stopIndex:index,presentation:'map',routeOnly:true,readOnly:true});
      else setExpanded(true);
    }}/>}
    {noteMapView&&<ReadingMapActions route={route} source={selected.source} title={stops[0].label+' → '+stops.at(-1)!.label}/>}
    <small>最新路况和班次请在 Google 地图中查看。</small>
    {expanded && <ReviewDialogFrame title="路线地图" caption={selected.stops[0]+' → '+selected.stops.at(-1)}
      large className="qps-route-map-dialog" close={()=>setExpanded(false)}>
      <div className="qps-route-map-detail">
        {routeTools()}
        <div className="qps-route-map-canvas">{map()}</div>
        <small>最新路况和班次请在 Google 地图中查看。</small>
      </div>
    </ReviewDialogFrame>}
  </section>;
}
