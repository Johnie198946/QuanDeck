import { DialogCloseButton, ModalDialog } from '../../src/components/ui/ModalDialog';
import {useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import type {AtlasRouteInput,AtlasStop} from '../../src/data/maps/confirmedRoute';
import type {AtlasArtwork} from '../../src/data/maps/routeAtlasTypes';

interface Props {
  route:AtlasRouteInput;
  diagram:NonNullable<AtlasArtwork['diagram']>;
  src:string;
  onStop:(stop:AtlasStop)=>void;
  onOverview?:()=>void;
}
export function ItineraryDiagramPicture({route,diagram,src,onStop,onOverview}:Props) {
  const [expanded,setExpanded]=useState(false);
  const name=route.title.replace(/[\\/:*?"<>|]/gu,'-')+' · 行程图.png';
  return <>
    <div className="qca-diagram-picture">
      <img className="qca-plate" src={src} alt={route.title+'，'+route.stops.map(s=>s.label).join(' → ')} width={diagram.width} height={diagram.height}/>
      {diagram.stops.map(point=>{
        const stop=route.stops.find(s=>s.id===point.id);
        return stop && <button type="button" key={point.id} className="qca-diagram-stop" data-map-stop={point.id}
          aria-label={'在地图上查看'+stop.label} title={stop.label} onClick={()=>onStop(stop)}
          style={{left:point.x*100+'%',top:point.y*100+'%'}}/>;
      })}
      <div className="qca-diagram-tools">
        {onOverview && <button type="button" onClick={onOverview} aria-label="在右侧地图查看整条路线" title="在右侧地图查看整条路线"><Icon name="map" size={15}/></button>}
        <button type="button" onClick={()=>setExpanded(true)} aria-label="放大行程图" title="放大行程图"><Icon name="expand" size={15}/></button>
      </div>
    </div>
    {expanded && <ModalDialog dismissOnBackdrop onDismiss={()=>setExpanded(false)} className="qca-diagram-dialog" aria-label={route.title+'行程图'}>
      <header><strong>{route.title}</strong><a href={src} download={name}>保存 PNG</a>
        <DialogCloseButton label="关闭行程图" onClick={()=>setExpanded(false)}/></header>
      <img src={src} alt={route.title}/>
    </ModalDialog>}
  </>;
}
