import {useMemo,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {applyOutline,currentOutline,fillOutline,remainingOutline} from '../../../src/data/tripOutline';
import {plannedVisits} from '../../../src/data/studioSchedule';
import {setStudioPlan} from '../../../src/data/studioStore';
import {placeItem,type StudioPlace} from '../../../src/data/travelStudio';
import {attachedPlaces} from '../../../src/data/tripMaterials';
import {DayMap} from './Journey';
import {Favorite} from './PlaceFavorite';
import {PlaceCover} from './Pictures';
import {message,useStudio} from './context';

type Route=NonNullable<ReturnType<typeof currentOutline>>;
function PreviewMap({row,index}:{row:Route['days'][number];index:number}){
  const day=useMemo(()=>({id:'preview-'+index,title:row.label,items:row.places.map(placeItem)}),[row,index]);
  return <DayMap day={day} index={index}/>;
}

// Resolve each link against the current plan, including moves made on the right.
export function ChatOutline(){
  const {studio,plan,go}=useStudio();
  const route=useMemo(()=>currentOutline(studio),[studio]);
  if(!route)return null;
  const draft=!plan?.days.some(d=>d.items.length||d.title||d.routeCard);
  const picks=route.days.flatMap((d,i)=>d.places.map(p=>({p,i})));
  const named=picks.filter(({p})=>route.summary.includes(p.name));
  const rows=[...named,...picks].filter((v,i,all)=>all.findIndex(row=>row.p.key===v.p.key)===i).slice(0,3);
  return <>
    <ChatPlaces rows={rows} draft={draft}/>
    <button type="button" className="qds-text" onClick={()=>go('schedule')}>查看 {draft?route.days.length+' 天草案':'当前行程'}和地图<Icon name="chevron-right" size={14}/></button>
  </>;
}

function ChatPlaces({rows,draft=false}:{rows:{p:StudioPlace;i:number}[];draft?:boolean}){
  const {studio,plan,showDay,open}=useStudio();
  return <div className="qds-suggestions qds-route-cards">
      {rows.map(({p,i})=>{
        const index=draft?i:plannedVisits(plan,p.key)[0]?.day??-1;
        return <div key={p.key} className="qds-suggestion">
          <button type="button" onClick={()=>index>=0?showDay(index):open(p)}
            aria-label={index>=0?p.name+' · 查看第 '+(index+1)+' 天':p.name+' · 查看地点'}>
            <PlaceCover place={p}/><span title={p.name}>{p.name}
              <small>{index>=0?'第 '+(index+1)+' 天':studio.favorites.includes(p.key)?'已想去':'未安排'} · {p.kind}</small></span>
          </button>
          <Favorite place={p} chat/>
        </div>;
      })}
    </div>;
}

// A view onto the local material, never a synthetic user/assistant message.
export function RecentTripMaterial(){
  const {studio,places,go}=useStudio();
  const source=studio.collected?.[0];
  if(!source||source.archived||source.projectRef||source.at<(studio.turns.at(-1)?.at??''))return null;
  const linked=attachedPlaces(studio,places,source);
  return <section className="qds-material-receipt" aria-label="最近导入">
    <button type="button" className="qds-text" onClick={()=>go('sources')}>
      <Icon name="attachment" size={14}/><span>{source.title}</span>
      {linked.length?' · '+linked.length+' 个地点':' · 查看素材'}<Icon name="chevron-right" size={14}/>
    </button>
    {!!linked.length&&<ChatPlaces rows={linked.slice(0,3).map(p=>({p,i:-1}))}/>}
  </section>;
}

export function RemainingOutline(){
  const {note,studio,plan,notify,showDay}=useStudio();
  const [saving,save]=useState(false);
  const rest=useMemo(()=>remainingOutline(studio,plan),[studio,plan]);
  if(!rest)return null;
  const {id,rows}=rest;
  async function apply(){
    if(saving)return;
    save(true);
    try{
      await setStudioPlan(note,(p,s)=>fillOutline(p,s,id));
      showDay(rows[0].i);
      notify('已补充 '+rows.length+' 天，原有安排已保留');
    }catch(e){notify(message(e),true)}
    finally{save(false)}
  }
  return <details className="qds-sources qds-rest">
    <summary>保留现有安排，查看其余 {rows.length} 天草案</summary>
    {rows.map(row=><p key={row.i}>第 {row.i+1} 天　{row.places.map(p=>p.name).join('、')||row.title}</p>)}
    <button type="button" className="qds-action" disabled={saving} onClick={()=>void apply()}>仅填入空白天</button>
  </details>;
}

export function TripOutline({route}:{route:Route}){
  const {note,notify,go,open,mapPlaces,selectDay}=useStudio();
  const [saving,save]=useState(false);
  const [selected,select]=useState(0);
  const [map,expand]=useState<number>();
  const groups:{area:string;start:number;end:number}[]=[];
  route.days.forEach((d,i)=>{
    const last=groups.at(-1);
    if(last?.area===d.area)last.end=i;
    else groups.push({area:d.area,start:i,end:i});
  });
  async function apply(){
    if(saving)return;
    save(true);
    try{
      await setStudioPlan(note,(plan,s)=>applyOutline(plan,s,route.id));
      selectDay(0);
      go('schedule');
      notify('已加入行程，可以逐天调整地点和时间');
    }catch(e){notify(message(e),true)}
    finally{save(false)}
  }
  const n=route.days.length;
  return <section className="qds-trip-outline" aria-label="逐日草案">
    <div className="qds-heading">
      <h3>{n} 天草案</h3>
      <div className="qds-actions">
        <button className="qds-action" type="button" onClick={()=>mapPlaces(route.places)}><Icon name="map" size={15}/>看全程地图</button>
        <button type="button" disabled={saving} className="qr-primary-action" onClick={apply}>
          {saving?'正在加入…':'采用这版行程'}<Icon name="arrow-right" size={14}/></button>
      </div>
    </div>
    <div className="qds-trip-outline-jumps" aria-label="按地区跳转">
      {groups.map(g=><button key={g.start} type="button" aria-pressed={selected>=g.start&&selected<=g.end} onClick={e=>{
        select(g.start);
        const row=e.currentTarget.closest('section')?.querySelectorAll<HTMLElement>('.qds-trip-outline-day')[g.start];
        row?.focus({preventScroll:true});
        row?.scrollIntoView({block:'nearest'});
      }}>{g.area}<span>{g.end-g.start+1} 天</span></button>)}
    </div>
    <p className="qds-meta">{route.agent?'Agent 路线草案':route.local?'含本机地点库快照':'来自共享地点库'} · {route.places.length} 处地点，交通和开放时间待核实</p>
    <ol>
      {route.days.map((day,i)=><li className="qds-trip-outline-day" key={i} tabIndex={-1} onFocus={()=>select(i)}>
        <div className="qds-trip-outline-day-head">
          <strong><span>第 {i+1} 天</span>{day.places.length?day.label.split(' · ')[0]:day.label}</strong>
          {!!day.places.length&&<div className="qds-actions">
            {map===i&&<button type="button" className="qds-text" onClick={()=>mapPlaces(day.places)}>放大<Icon name="expand" size={14}/></button>}
            <button type="button" className="qds-text" aria-label={'查看第 '+(i+1)+' 天地图'} aria-expanded={map===i}
              onClick={()=>expand(map===i?undefined:i)}><Icon name="map" size={14}/>{map===i?'收起地图':'地图'}</button>
          </div>}
        </div>
        {map===i&&<PreviewMap row={day} index={i}/>}
        {day.places.map(place=><button className="qds-trip-outline-place" key={place.key} type="button"
          aria-label={'查看'+place.name} onClick={()=>open(place)}>
          <PlaceCover place={place}/>
          <span><strong>{place.name}</strong><span>{place.summary}</span></span>
          <Icon name="chevron-right" size={15}/>
        </button>)}
      </li>)}
    </ol>
  </section>;
}
