import {useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {applyOutline,currentOutline} from '../../../src/data/tripOutline';
import {setStudioPlan} from '../../../src/data/studioStore';
import {PlaceCover} from './Pictures';
import {message,useStudio} from './context';

type Route=NonNullable<ReturnType<typeof currentOutline>>;
export function TripOutline({route}:{route:Route}){
  const {note,notify,go,open,mapPlaces,selectDay}=useStudio();
  const [saving,save]=useState(false);
  const [selected,select]=useState(0);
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
    <p className="qds-meta">{route.local?'含本机地点库快照':'来自共享地点库'} · {route.places.length} 处地点，交通和开放时间待核实</p>
    <ol>
      {route.days.map((day,i)=><li className="qds-trip-outline-day" key={i} tabIndex={-1} onFocus={()=>select(i)}>
        <div className="qds-trip-outline-day-head">
          <strong><span>第 {i+1} 天</span>{day.places.length?day.label.split(' · ')[0]:day.label}</strong>
          {!!day.places.length&&<button type="button" className="qds-text" aria-label={'查看第 '+(i+1)+' 天地图'} onClick={()=>mapPlaces(day.places)}>
            <Icon name="map" size={14}/>地图</button>}
        </div>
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
