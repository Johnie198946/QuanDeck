import {useMemo,useState} from 'react';
import type {GoogleNotePoint,GoogleNoteRoute} from '../../../src/data/noteMap';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {destinationMap} from '../../../src/data/maps/tripDestinations';
import type {TripWherePlan} from '../../../src/data/maps/tripWhere';
import {drivingRouteStory} from '../../../src/data/maps/drivingRouteStory';
import {Icon} from '../../../src/components/ui/Icon';
import {StopThumb} from './TripPlaceThumb';
import type {ReadingPlace} from '../../../src/data/maps/readingPlace';
import {RouteNavigation} from '../RouteNavigation';
import {DrivingRouteAtlas} from '../DrivingRouteAtlas';
import {TripMap} from '../TripMap';
import '../driving-route-card.css';
import './destination-route.css';

// A preview has no note owner and cannot confirm a route or update a day.
// Only the user's explicit driving choice creates navigation between stops.
export function DestinationPreview({where,places,scope}:{where:TripWherePlan;places?:StudioPlace[];scope?:GoogleNoteRoute}){
  const route=useMemo(()=>scope??destinationMap(where,places??[]).route,[scope,where.stops,where.roadTrip,places]);
  const [index,focus]=useState<number>();
  const [road,illustrate]=useState(true);
  if(!route)return null;
  const driving=route.mode==='driving'&&route.stops!.length>1&&route.legs?.every(l=>l.mode==='driving')!==false;
  const diagram=driving&&road;
  const stops=route.stops!;
  const locate=(p:GoogleNotePoint)=>{focus(stops.indexOf(p));illustrate(false)};
  return <section className="qds-destination-preview" aria-label="目的地预览">
    <div className="qds-journey-actions">
      {driving?<div role="group" aria-label="预览视图">
        <button type="button" aria-pressed={diagram} onClick={()=>illustrate(true)}>路线图</button>
        <button type="button" aria-pressed={!diagram} onClick={()=>illustrate(false)}>地图</button>
      </div>:<strong>{stops.length} 个地点</strong>}
      {index!=null&&!diagram&&<button type="button" onClick={()=>focus(undefined)}>全览</button>}
      {driving&&<RouteNavigation stops={stops} mode="driving" label="全程导航" className="qds-directions"/>}
    </div>
    {diagram?<RouteDiagram route={route} locate={locate} photos={where.stops}/>:
      <TripMap scopeRoute={route} items={[]} camera={{point:index==null?undefined:stops[index],revision:index==null?0:index+1}} onFocus={locate}/>}
  </section>;
}
export function RouteDiagram({route,locate,photos}:{route:GoogleNoteRoute;locate:(p:GoogleNotePoint)=>void;photos?:readonly ReadingPlace[]}){
  const story=useMemo(()=>{
    const {story}=drivingRouteStory(route);
    // Hand-registered roads retain their original projection. A diagram
    // spreads visits in time along X, with latitude as a cue on Y. Returning
    // to the origin still gets its own stop at the end of the sequence.
    if(story.asset||!photos?.length)return story;
    const lat=route.stops!.map(p=>p.lat).filter((n):n is number=>n!=null);
    const north=Math.max(...lat),south=Math.min(...lat);
    const count=story.stages.length;
    const edge=Math.min(.16,.82/count);
    const stages=story.stages.map((stage,i)=>{
      const y=route.stops![i]?.lat;
      const offset=y==null||south===north?0:((north-y)/(north-south)-.5)*.10;
      const anchor={x:count>1?edge+(1-edge*2)*i/(count-1):.5,y:.52+offset};
      return {...stage,anchor,labelAnchor:{x:anchor.x,y:i%2===0?.32:.76}};
    });
    return {...story,stages};
  },[route,photos]);
  return <div className="qdr-card qds-route-drawing"><DrivingRouteAtlas stops={route.stops!} story={story} onFocus={locate}
    stopVisual={photos?i=>photos[i]&&<StopThumb stop={photos[i]} option/>:undefined}/></div>;
}

export function DestinationTools({route,edit,select,photos}:{route:GoogleNoteRoute;photos?:readonly ReadingPlace[];edit:()=>void;select:(index:number)=>void}){
  const [show,expand]=useState(false);
  const driving=route.mode==='driving',stops=route.stops!;
  return <div className="qds-route-tools">
    <div className="qds-journey-actions">
      {driving&&<button type="button" aria-expanded={show} onClick={()=>expand(!show)}>
        <Icon name="map" size={14}/>{show?'收起路线图':'路线图'} · {stops.length} 站</button>}
      <button type="button" onClick={edit}><Icon name="pencil" size={13}/>{driving?'调整路线':'调整目的地'}</button>
      {driving&&<RouteNavigation stops={stops} mode="driving" label="全程导航" className="qds-directions"/>}
    </div>
    {show&&driving&&<RouteDiagram route={route} photos={photos} locate={p=>{select(stops.indexOf(p));expand(false)}}/>}
  </div>;
}
