import {useMemo,useState,useRef,useLayoutEffect} from 'react';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {TripMap} from '../TripMap';
import {sameMapPlace} from '../../../src/data/maps/replyMapLayers';
import {dailyJourney,pendingLocations,visitWindow} from '../../../src/data/maps/studioRoute';
import {usableOpenPoint,singlePinJourney,stopSequence} from '../../../src/data/maps/publicTrip';
import type {GoogleNoteRoute,GoogleNotePoint} from '../../../src/data/noteMap';
import {pointUrl,placeItem,travelDay,type StudioPlace} from '../../../src/data/travelStudio';
import type {TripItem} from '../../../src/data/tripPlan';
import {Picture} from './Pictures';
import {useStudio,tabs,type Tab} from './context';
import {compactDate} from './Schedule';
import {PlanPrompt} from './Journey';

interface Option {day:number;item:TripItem}
interface Stop {point:GoogleNotePoint;day?:number;item?:TripItem;place?:StudioPlace;options?:Option[]}
type Scope='all'|'places'|number;
export function MapPage({located,origin,single,keys}:{located?:StudioPlace;origin:Tab;single:boolean;keys?:string[]}){
  const {plan,day,selectDay,places,note,go,arrange,open,studio}=useStudio();
  const [scope,show]=useState<Scope>(located||!plan||origin==='explore'||origin==='saved'?'places':single?day:'all');
  const [index,focus]=useState<number|undefined>();
  const [picking,pick]=useState(false);
  const strip=useRef<HTMLDivElement>(null);
  const {entries,route}=useMemo(()=>{
    const entries:Stop[]=[];
    let route:GoogleNoteRoute|undefined;
    const add=(point:GoogleNotePoint,item:TripItem,i:number,activities:TripItem[])=>{
      const existing=scope==='all'?entries.find(e=>sameMapPlace(e.point,point)):undefined;
      const options=(activities.length?activities:[item]).map(item=>({day:i,item}));
      if(existing){
        const group=existing.options!;
        for(const row of options)if(!group.some(o=>o.item.id===row.item.id&&o.day===i))group.push(row);
        return;
      }
      const place=places.find(p=>sameMapPlace(p.point,point));
      entries.push({day:i,point,item,place,options});
    };
    if(scope==='places'){
      const filter=places.filter(p=>(!keys||keys.includes(p.key))&&(origin!=='saved'||studio.favorites.includes(p.key)));
      const group=located?[located,...filter.filter(p=>p.key!==located.key)]:filter;
      for(const place of group)entries.push({place,point:place.point});
    }else plan?.days.forEach((d,i)=>{
      if(scope!=='all'&&scope!==i)return;
      const path=dailyJourney(d.items);
      if(scope!=='all')route=path.route;
      path.stops.forEach((p,k)=>add(p,d.items.find(item=>item.id===path.visitIds[k])!,i,path.activities[k]));
    });
    // A collection is a set of pins. Only a day carries ordered legs.
    if(!route&&entries.length)route={from:entries[0].point,mode:'transit',legs:[],stops:entries.map(e=>e.point),showSequence:true};
    return {entries,route};
  },[located,origin,scope,places,plan,studio.favorites,keys]);
  const current=Math.max(0,Math.min(entries.length-1,index||0));
  const target=entries[current];
  useLayoutEffect(()=>{
    const el=strip.current,b=el?.querySelector<HTMLElement>('[aria-pressed=true]');
    if(el&&b)el.scrollLeft=Math.max(0,b.offsetLeft+b.offsetWidth/2-el.clientWidth/2);
  },[scope]);
  function choose(value:Scope){show(value);focus(undefined);if(typeof value==='number')selectDay(value)}
  function step(by:number){focus((current+by+entries.length)%entries.length)}
  if(!plan&&!places.length&&!located)return <PlanPrompt/>;
  const buttons:[Scope,string][]=[];
  if(plan)buttons.push(['all','全部']);
  if(located||origin==='explore'||origin==='saved'||!plan)buttons.push(['places',origin==='saved'&&!located?'想去':'地点']);
  plan?.days.forEach((_,i)=>buttons.push([i,compactDate(travelDay(plan.schedule?.startDate,i),i)]));
  const from=origin==='map'||origin==='body'&&plan&&!located&&!single?'schedule':origin;
  const unknown=entries.filter(e=>!usableOpenPoint(e.point)&&!e.point.placeId);
  const pending=pendingLocations(unknown.map(e=>e.point));
  const sequence=route&&typeof scope==='number'&&singlePinJourney(route)?stopSequence(route):[];
  const options=target?.options||[],multiple=options.length>1;
  const date=(i:number)=>compactDate(travelDay(plan?.schedule?.startDate,i),i);
  const timing=multiple?(options[0].day===options.at(-1)?.day?date(options[0].day)+'　'+
    (options[0].item.visitTime?.start||'')+' · ':'' )+options.length+' 项安排':undefined;
  function edit(){
    if(multiple)pick(true);
    else if(target.item)arrange(target.item,target.day);
    else if(target.place)arrange(placeItem(target.place),day);
  }
  return <section className="qds-atlas" aria-label="旅行地图">
    {target&&route?<div className="qds-map"><TripMap owner={note.id} scopeRoute={route} items={typeof scope==='number'?plan?.days[scope]?.items||[]:[]}
      camera={{point:index==null&&!located?undefined:target.point,revision:index==null?0:index+1}}
      onFocus={p=>{const n=entries.findIndex(e=>e.point===p);if(n!==-1)focus(n)}}/></div>:
      <div className="qds-empty"><Icon name="map" size={22}/>还没有可以定位的地点
        <button className="qds-action" type="button" onClick={()=>go('explore')}>去探索</button></div>}
    <div className="qds-map-head">
      <button className="qds-btn" type="button" onClick={()=>go(from)}><Icon name="chevron-left" size={13}/>{tabs[from]}</button>
      <div className="qds-map-tabs" ref={strip}>{buttons.map(([key,text])=>
        <button key={key} type="button" aria-pressed={scope===key} onClick={()=>choose(key)}>{text}</button>)}</div>
    </div>
    {sequence.length>0?<details className="qds-unknown qds-single-pin" key={scope} open>
      <summary>当天路线 · {pending.length} 处坐标待核</summary>
      <div>{sequence.map(({label,via,index:i})=>{
        const missing=unknown.includes(entries[i]);
        return <div key={i}>
          <button type="button" onClick={()=>focus(i)} aria-pressed={i===current}>
            <b>{i+1}</b><span><strong>{label}</strong><small>{[via,missing?'坐标待核':'已定位'].filter(Boolean).join(' · ')}</small></span>
          </button>
          {missing&&<a href={pointUrl(entries[i].point)} target="_blank" title="在地图中查找" aria-label={'在地图中查找'+label} rel="noreferrer">↗</a>}
        </div>;
      })}</div>
    </details>:pending.length>0&&<details className="qds-unknown" key={scope}>
      <summary>{pending.length} 处坐标待核{unknown.length>pending.length?' · '+unknown.length+' 次停靠':''}</summary>
      <div>{pending.map((v,i)=><a key={i} href={pointUrl(v.point)} target="_blank" rel="noreferrer">{v.point.label}{v.count>1?`（${v.count} 次）`:''} ↗</a>)}</div>
    </details>}
    {target&&<div className="qds-map-card" aria-live="polite" onKeyDown={e=>{
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1)}
    }}>
      <button className="qds-card-link" type="button" onClick={()=>target.place?open(target.place):edit()}>
        {target.place?.profile.photos.length?<span className="qds-visual"><Picture key={target.place.key} photos={target.place.profile.photos} alt={target.place.name}/></span>:<span className="qds-mode"><Icon name="map-pin" size={20}/></span>}
        <span><strong>{target.place?.name||target.point.label}</strong><small>
          {timing||<>{target.day!==undefined?date(target.day)+'　'+(target.item?.visitTime?.start||'')+' · ':''}
          {target.place?.pinLabel||target.place?.kind||target.item?.title||target.point.kind}</>}</small></span>
      </button>
      {entries.length>1&&<div className="qds-pager">
        <button type="button" className="qds-icon" aria-label="上一站" onClick={()=>step(-1)}><Icon name="chevron-left" size={14}/></button>{current+1}/{entries.length}
        <button type="button" className="qds-icon" aria-label="下一站" onClick={()=>step(1)}><Icon name="chevron-right" size={14}/></button>
      </div>}
      <button type="button" className="qr-primary-action" aria-label={target.item?'调整当天安排':'安排到日程'} onClick={edit} aria-haspopup={multiple?'dialog':undefined}><Icon name="calendar" size={14}/><span>{target.item?'改排':'安排'}</span></button>
    </div>}
    {picking&&multiple&&<ModalDialog className="qds-modal qds-stop-editor" aria-label="选择要调整的安排" onDismiss={()=>pick(false)} dismissOnBackdrop>
      <header><strong>{target.place?.name||target.point.label}</strong><DialogCloseButton label="返回地图" onClick={()=>pick(false)}/></header>
      <div className="qds-dialog-scroll">
        <p>选择要调整的安排</p>
        {options.map(({day:i,item},n)=><button type="button" key={i+':'+item.id} onClick={()=>{pick(false);arrange(item,i)}}>
          <span>{!n||i!==options[n-1].day?date(i):<span className="qd-sr-only">{date(i)}</span>}</span>
          <span><small>{visitWindow(item)}</small><strong>{item.title}</strong></span>
          <Icon name="chevron-right" size={15}/>
        </button>)}
      </div>
    </ModalDialog>}
  </section>;
}
