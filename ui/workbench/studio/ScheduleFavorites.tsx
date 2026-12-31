import {useRef,useState,type DragEvent} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {scheduleFavorite} from '../../../src/data/studioStore';
import {relatedViewpoints} from '../../../src/data/placeContinuity';
import {plannedVisits} from '../../../src/data/studioSchedule';
import {travelDay,type StudioPlace} from '../../../src/data/travelStudio';
import type {TripDay} from '../../../src/data/tripPlan';
import {PlaceCover} from './Pictures';
import {Favorite} from './PlaceFavorite';
import {message,useStudio} from './context';
import {useTripLanding} from '../tripRowMotion';

const format='application/x-quandeck-trip-favorite';

export function useFavoriteDrops(){
  const {note,selectDay,foldDay,notify,tripChange}=useStudio();
  const drag=useRef<{key:string;token:string;revision:number;brief:number}|undefined>(undefined);
  const root=useRef<HTMLDivElement>(null);
  const landed=useTripLanding();
  const writing=useRef(false);
  const [over,highlight]=useState<number>();
  const [moving,mark]=useState('');
  const [saving,pending]=useState(false);
  const revision=note.projectTripPlan?.revision??0,brief=note.studio?.briefRevision??0;
  const place=async(key:string,index:number)=>{
    if(writing.current)return;
    writing.current=true;pending(true);
    try{
      const saved=await scheduleFavorite(note,key,index);
      const day=saved.projectTripPlan!.days[index];
      const row=day.items.find(t=>t.journey?.mode==='visit'&&t.journey.placeKey===key)!;
      foldDay('schedule/'+day.id,false);selectDay(index);
      tripChange(row.title+' · 第 '+(index+1)+' 天 '+row.visitTime!.start);
      requestAnimationFrame(()=>{
        const section=root.current?.querySelector('#qds-agenda-'+CSS.escape(day.id));
        section?.scrollIntoView({block:'nearest'});
        landed(section?.querySelector('[data-stop="'+CSS.escape(row.id)+'"]'));
      });
    }catch(error){notify(message(error),true)}
    finally{writing.current=false;pending(false)}
  };
  const end=()=>{drag.current=undefined;mark('');highlight(undefined)};
  const start=(e:DragEvent,key:string)=>{
    if(writing.current){e.preventDefault();return}
    const token=crypto.randomUUID();
    drag.current={key,token,revision,brief};
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData(format,token);
    mark(key);
  };
  const target=(index:number)=>({
    'data-drop':over===index||undefined,
    onDragOver:(e:DragEvent)=>{
      if(!drag.current||!e.dataTransfer.types.includes(format))return;
      e.preventDefault();e.dataTransfer.dropEffect='move';highlight(index);
    },
    onDragLeave:(e:DragEvent)=>{
      if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))
        highlight(current=>current===index?undefined:current);
    },
    onDrop:(e:DragEvent)=>{
      const entry=drag.current;
      if(!entry||e.dataTransfer.getData(format)!==entry.token)return;
      e.preventDefault();e.stopPropagation();end();
      if(entry.revision!==revision||entry.brief!==brief){notify('行程有变化，请重新选择日期。',true);return}
      void place(entry.key,index);
    },
  });
  return {root,moving,saving,start,end,place,target};
}

type Drops=ReturnType<typeof useFavoriteDrops>;
export type DayTarget=Drops['target'];

function FavoriteRow({p,days,start,drop}:{p:StudioPlace;days:TripDay[];start?:string;drop:Drops}){
  const {plan,open,places,arrange}=useStudio();
  const visits=plannedVisits(plan,p.key);
  const nearby=visits.length?undefined:relatedViewpoints(plan,places,p)[0];
  const scheduled=nearby?'第 '+(nearby.day+1)+' 天 · '+nearby.label:visits.map(v=>
    '第 '+(v.day+1)+' 天'+(visits.length===1&&v.item.visitTime?' · '+v.item.visitTime.start:'')).join('、');
  const label=[p.region,p.kind].filter(Boolean).join(' · ');
  return <article className="qds-saved-place" draggable={!drop.saving} data-moving={drop.moving===p.key||undefined}
    onDragStart={e=>drop.start(e,p.key)} onDragEnd={drop.end}>
    <Icon name="grip" size={15}/>
    <button type="button" className="qds-saved-detail" onClick={()=>open(p)} aria-label={'查看'+p.name} title={p.name}>
      <PlaceCover place={p} compact>
        <strong>{p.name}</strong><small key={scheduled} data-planned={!!scheduled||undefined}>{scheduled||label}</small>
      </PlaceCover>
    </button>
    {nearby?<button type="button" className="qds-assign" title={'查看'+nearby.target.name+'的安排'} aria-label={'查看'+p.name+'已排的机位'}
      onClick={()=>arrange(nearby.item,nearby.day)}><Icon name="calendar" size={15}/></button>:
    <label className="qds-assign" title={scheduled?'移动到其他日期':'选一天安排'}>
      <Icon name={scheduled?'calendar':'plus'} size={15}/>
      <select value="" aria-label={'为'+p.name+'选择日期'} disabled={drop.saving}
        onChange={e=>{if(e.target.value!=='')void drop.place(p.key,Number(e.target.value))}}>
        <option disabled value="">{scheduled?'移动到…':'安排到…'}</option>
        {days.map((d,i)=>{
          const date=travelDay(start,i);
          return <option key={d.id} value={i} disabled={visits.some(v=>v.day===i)}>
            第 {i+1} 天{date?' · '+date.slice(5).replace('-','/'):''}{d.title?' '+d.title:''}
          </option>;
        })}
      </select>
    </label>}
  </article>;
}

export function ScheduleFavorites({days,drop}:{days:TripDay[];drop:Drops}){
  const {studio,places,range,go,open}=useStudio();
  const byKey=new Map(places.map(p=>[p.key,p]));
  const saved=studio.favorites.flatMap(key=>byKey.get(key)??[]);
  const stops=new Map<string,number>();
  days.forEach((d,i)=>d.items.forEach(item=>{
    const key=item.journey?.placeKey;
    if(item.journey?.mode==='visit'&&key&&!stops.has(key))stops.set(key,i);
  }));
  const suggestions=(stops.size?Array.from(stops.keys()).flatMap(k=>byKey.get(k)??[]):places.slice(0,6))
    .filter(p=>!studio.favorites.includes(p.key));
  const {start}=range;
  return <aside className="qds-saved-column" aria-label="想去的地点">
    <header><h3>想去 <span>{saved.length}</span></h3>
      <button type="button" className="qds-text" onClick={()=>go('ideas')}><Icon name="plus" size={13}/>选地点</button>
    </header>
    {!!saved.length&&<p>拖到对应日期，或点右侧按钮选一天</p>}
    {saved.length||suggestions.length?<div className="qds-saved-list">
      {saved.map(p=><FavoriteRow key={p.key} p={p} days={days} start={start} drop={drop}/>)}
      {!!suggestions.length&&<p>{stops.size?'沿途地点':'推荐地点'} · 点爱心加入想去</p>}
      {suggestions.map(p=><article key={p.key} className="qds-saved-place" data-candidate>
        <button type="button" className="qds-saved-detail" onClick={()=>open(p)} aria-label={'查看'+p.name}>
          <PlaceCover place={p} compact>
            <strong>{p.name}</strong><small data-planned={stops.has(p.key)||undefined}>{stops.has(p.key)?'第 '+(stops.get(p.key)!+1)+' 天':p.kind}</small>
          </PlaceCover>
        </button>
        <Favorite place={p}/>
      </article>)}</div>:<p>在「想法」里点爱心，想去的地点会出现在这里。</p>}
  </aside>;
}
