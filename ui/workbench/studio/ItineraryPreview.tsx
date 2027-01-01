import {useMemo,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {acceptItinerary} from '../../../src/data/studioStore';
import {routeOptions} from '../../../src/data/maps/itineraryMap';
import {tripMapOverview} from '../../../src/data/maps/studioRoute';
import {sectionLabel} from '../../../src/data/tripPlanScope';
import {message,useStudio} from './context';
import './itinerary-preview.css';

export function ProposalActions(){
  const {note,proposal,toggleProposal,notify,preview,busy}=useStudio();
  const [saving,setSaving]=useState(false);
  if(!proposal)return toggleProposal?<button type="button" className="qds-action" onClick={()=>toggleProposal(true)}>查看行程草案</button>:null;
  const {issue,turn}=proposal;
  const count=turn.result!.shape.days.reduce((n,d)=>n+d.events.length,0);
  const scope=turn.planSection?sectionLabel(turn.planSection):turn.result!.shape.days.length+' 天';
  async function adopt(){
    setSaving(true);
    try{
      const saved=await acceptItinerary(note,turn.id);
      if(saved.studio?.activePlanId===turn.id)notify('已填入 '+scope+'行程，可逐项调整');
    }catch(e){notify(message(e),true)}
    finally{setSaving(false)}
  }
  return <div className="qds-draft-bar" role="group" aria-label="行程草案">
    <div><strong>草案 · {scope} · {count} 项</strong>{issue&&<small>{issue}</small>}</div>
    <button type="button" className="qds-text" onClick={()=>toggleProposal?.(false)}>自己安排</button>
    <button type="button" className="qr-primary-action" disabled={saving||!!busy&&!issue}
      onClick={()=>issue?preview(turn):void adopt()}>{issue?'核对草案':saving?'正在填入':'填入行程'}</button>
  </div>;
}

// Keep the full interactive map in the map tab. The ordered stops here
// navigate to the same overview and days even if a pin is still unresolved.
export function ScheduleRoute(){
  const {plan:saved,proposal,studio,places,mapOverview,mapDay}=useStudio();
  const plan=proposal?.plan??saved;
  const route=useMemo(()=>plan&&tripMapOverview(plan.days,places,routeOptions(plan,studio)),[plan,places,studio]);
  if(!plan)return null;
  const nodes=route?.itinerary?.nodes??[];
  const rows:{title:string;day:number;end:number}[]=[];
  plan.days.forEach((d,i)=>{
    const labels=nodes.filter(n=>n.day===i).map(n=>n.label);
    const title=labels.join(' → ')||d.items.find(t=>!t.journey||t.journey.mode==='visit')?.title||d.title;
    if(!d.items.length||!title)return;
    const previous=rows.at(-1);
    if(previous&&previous.end+1===i&&previous.title===title)previous.end=i;
    else rows.push({title,day:i,end:i});
  });
  if(!rows.length)return null;
  return <nav className="qds-trip-path" aria-label="行程路线">
    <button className="qds-text" type="button" onClick={mapOverview}><Icon name="map" size={16}/>全程路线<Icon name="chevron-right" size={12}/></button>
    <div>{rows.map(({day,end,title})=><button key={day} type="button" title={title} aria-label={'打开第 '+(day+1)+' 天地图 · '+title} onClick={()=>mapDay(day)}>
      <b>D{day+1}{end>day?'–'+(end+1):''}</b><span>{title}</span></button>)}</div>
  </nav>;
}
