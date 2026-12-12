import {useEffect, useRef, useState, type ReactNode} from 'react';
import {desktopHost} from '../../src/integration/desktop';
import {routeLegs, routeStops, type GoogleNotePoint, type GoogleNoteRoute} from '../../src/data/noteMap';
import {readJourneyPlans, type JourneyReply} from '../../src/data/noteTimetable';
import {travelMapsUrl} from '../../src/data/travelRoute';
import {mapRequest} from '../../src/data/maps/documentMapRoutes';
import type {DrivingRouteStory} from '../../src/data/maps/drivingRouteStory';
import {DrivingRouteAtlas} from './DrivingRouteAtlas';
import './driving-route-card.css';

interface DrivingRouteProps {
  route:GoogleNoteRoute;
  story:DrivingRouteStory;
  description?:ReactNode;
  confirmed?:boolean;
  distance?:string;
  duration?:string;
  navigationUrl?:string;
  onFocus?:(point:GoogleNotePoint)=>void;
  onOverview?:()=>void;
}

function journeyEstimates(replies:JourneyReply[]) {
  const plans=replies.map(reply=>readJourneyPlans(reply)[0]);
  if(!plans.length)return {};
  const minutes=plans.every(plan=>Number.isFinite(plan?.duration))
    ? plans.reduce((sum,plan)=>sum+plan.duration!,0) : undefined;
  const meters=plans.every(plan=>Number.isFinite(plan?.distance))
    ? plans.reduce((sum,plan)=>sum+plan.distance!,0) : undefined;
  return formatEstimates(minutes,meters);
}

function formatEstimates(minutes?:number,meters?:number) {
  const hours=Math.floor((minutes ?? 0)/60);
  const remainder=(minutes ?? 0)%60;
  const duration=minutes===undefined ? undefined : '约 '+[hours && hours+' 小时', (remainder || !hours) && remainder+' 分钟'].filter(Boolean).join(' ');
  const distance=meters===undefined ? undefined : meters<1000 ? Math.round(meters)+' 米' : Number((meters/1000).toFixed(1))+' 公里';
  return {duration,distance};
}

export function DrivingRouteCard(props:DrivingRouteProps) {
  const request=mapRequest(props.route);
  return <DrivingRouteContent key={request} request={request} {...props}/>;
}

function DrivingRouteContent({route,request,story,description,duration,distance,navigationUrl,onFocus,onOverview,confirmed}:DrivingRouteProps & {request:string}) {
  const card=useRef<HTMLElement>(null);
  const [detailsOpen,setDetailsOpen]=useState(false);
  const [estimates,setEstimates]=useState<{duration?:string;distance?:string}>({});
  const stops=routeStops(route);
  const needEstimate=!confirmed && (!duration || !distance);
  useEffect(()=>{
    const lookup=desktopHost()?.noteRouteChoices;
    if(!card.current || !lookup || !needEstimate)return;
    let active=true;
    async function loadEstimates() {
      const data=JSON.parse(request) as GoogleNoteRoute;
      const places=routeStops(data);
      const replies:JourneyReply[]=[];
      for(const leg of routeLegs(data)) {
        if(!active || !places[leg.from] || !places[leg.to])return;
        replies.push(await lookup!({from:places[leg.from],to:places[leg.to],mode:leg.mode,departure:leg.departure}));
      }
      if(active)setEstimates(journeyEstimates(replies));
    }
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)) {
        observer.disconnect();
        // Estimates are optional. The illustrated route and its destinations work offline.
        void loadEstimates().catch(()=>{});
      }
    },{rootMargin:'120px'});
    observer.observe(card.current);
    return ()=>{active=false;observer.disconnect();};
  },[request,needEstimate]);

  if(stops.length<2)return null;
  const snapshot=story.estimate;
  const reference:{duration?:string;distance?:string}=snapshot ? formatEstimates(Math.round(snapshot.seconds/60),snapshot.meters) : {};
  const travelTime=duration ?? estimates.duration ?? reference.duration;
  const length=distance ?? estimates.distance ?? reference.distance;
  const usesReference=(!duration && !estimates.duration && reference.duration) || (!distance && !estimates.distance && reference.distance);
  const href=navigationUrl ?? travelMapsUrl(stops[0],stops[stops.length-1],'driving',stops.slice(1,-1));
  return <section ref={card} className="qdr-card" aria-label="驾车路线">
    <DrivingRouteAtlas story={story} stops={stops} onFocus={onFocus} onOverview={onOverview}/>
    <div className="qdr-details">
      <div className="qdr-summary">
        <div>
          {confirmed && description ? <button type="button" className="qdr-metrics qdr-metric-toggle" aria-label="查看路线核对详情" aria-expanded={detailsOpen} onClick={()=>setDetailsOpen(!detailsOpen)}>
            <strong>{travelTime??length??'驾车路线'}</strong>{travelTime && length && <span>{length}</span>}
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
          </button> : <div className="qdr-metrics">{travelTime && <strong>{travelTime}</strong>}{length && <span>{length}</span>}</div>}
          {usesReference && <div className="qdr-estimate-caption">OSRM 路线估算</div>}
        </div>
        <a className="qdr-navigation" href={href} target="_blank" rel="noopener noreferrer">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m21.2 2.8-7.5 18.4-3.4-7.5-7.5-3.4z"/></svg>
          Google 地图导航
        </a>
      </div>
      {description && (!confirmed || detailsOpen) && <div className="qdr-description">{description}</div>}
    </div>
  </section>;
}
