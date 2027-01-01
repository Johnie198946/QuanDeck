import {useMemo,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {applyOutline,currentOutline,fillOutline,outlineWithCards,remainingOutline,unappliedOutline} from '../../../src/data/tripOutline';
import {plannedVisits} from '../../../src/data/studioSchedule';
import {setStudioPlan} from '../../../src/data/studioStore';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {attachedPlaces} from '../../../src/data/tripMaterials';
import {Favorite} from './PlaceFavorite';
import {SuggestRoute} from './SuggestRoute';
import {PlaceCover} from './Pictures';
import {message,useStudio} from './context';

type Route=NonNullable<ReturnType<typeof currentOutline>>;
// Unaccepted suggestions and their actions stay with the originating reply.
// The calendar and schedule always show the user's own plan.
export function ChatOutline({turnId}:{turnId:string}){
  const {studio,plan,go,places}=useStudio();
  const route=useMemo(()=>currentOutline(studio),[studio]);
  if(!route||route.id!==turnId)return null;
  const draft=!!unappliedOutline(studio,plan);
  const picks=route.days.flatMap((d,i)=>d.places.map(p=>({p:places.find(v=>v.turn===p.turn&&v.profile.id===p.profile.id)??p,i})));
  const named=picks.filter(({p})=>route.summary.includes(p.name));
  const rows=[...named,...picks].filter((v,i,all)=>all.findIndex(row=>row.p.key===v.p.key)===i).slice(0,3);
  return <>
    <ChatPlaces rows={rows} draft={draft}/>
    {draft?<RouteActions route={route}/>:<>
      <button type="button" className="qds-text" onClick={()=>go('schedule')}>查看当前行程<Icon name="chevron-right" size={14}/></button>
      <RemainingOutline/>
    </>}
  </>;
}

// A compact card can show just three characters before the ellipsis.
// Use the prefix only for presentation. Each branch keeps its own identity.
export function chatPlaceLayout(places:StudioPlace[],search=false){
  if(places.length<3)return search?'rows':undefined;
  const starts=places.slice(0,3).map(p=>Array.from(p.name.trim().normalize('NFKC').toLowerCase()).slice(0,3).join(''));
  return new Set(starts).size<starts.length?'rows':search?'search':'stack';
}

function ChatPlaces({rows,draft=false}:{rows:{p:StudioPlace;i:number}[];draft?:boolean}){
  const {studio,plan,showDay,open}=useStudio();
  return <div className="qds-suggestions qds-route-cards" data-capsules={chatPlaceLayout(rows.map(r=>r.p))}
    role="group" aria-label="沿途地点">
      {rows.map(({p,i})=>{
        const index=draft?i:plannedVisits(plan,p.key)[0]?.day??-1;
        return <div key={p.key} className="qds-suggestion">
          <button type="button" onClick={()=>draft?open(p):index>=0?showDay(index):open(p)}
            aria-label={!draft&&index>=0?p.name+' · 查看第 '+(index+1)+' 天':p.name+' · 查看地点'}>
            <PlaceCover place={p}/><span title={[p.name,p.kind].join(' · ')}>{p.name}
              <small>{index>=0?'第 '+(index+1)+' 天':studio.favorites.includes(p.key)?'已想去':p.kind}</small></span>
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

function RemainingOutline(){
  const {note,studio,plan,notify,showDay}=useStudio();
  const [saving,save]=useState(false);
  const rest=useMemo(()=>remainingOutline(studio,plan),[studio,plan]);
  if(!rest)return null;
  const {id,rows}=rest;
  async function apply(){
    if(saving)return;
    save(true);
    try{
      await setStudioPlan(note,(p,s)=>fillOutline(p,outlineWithCards(s,note.studio,studio),id));
      showDay(rows[0].i);
      notify('已补充 '+rows.length+' 天，原有安排已保留');
    }catch(e){notify(message(e),true)}
    finally{save(false)}
  }
  return <details className="qds-sources qds-rest">
    <summary>查看其余 {rows.length} 天的建议</summary>
    {rows.map(row=><p key={row.i}>第 {row.i+1} 天　{row.places.map(p=>p.name).join('、')||row.title}</p>)}
    <button type="button" className="qds-action" disabled={saving} onClick={()=>void apply()}>仅填入空白天</button>
  </details>;
}

function RouteActions({route}:{route:Route}){
  const {note,studio,notify,go,mapPlaces,selectDay,ask,busy}=useStudio();
  const [saving,save]=useState(false);
  async function apply(){
    if(saving)return;
    save(true);
    try{
      await setStudioPlan(note,(plan,s)=>applyOutline(plan,outlineWithCards(s,note.studio,studio),route.id));
      selectDay(0);
      go('schedule');
      notify('已加入行程，可以逐天调整地点和时间');
    }catch(e){notify(message(e),true)}
    finally{save(false)}
  }
  return <div className="qds-actions qds-route-actions">
    <button type="button" className="qds-action" onClick={()=>mapPlaces(route.places)}><Icon name="map" size={15}/>查看地点</button>
    <button type="button" disabled={saving||busy} className="qds-action"
      onClick={()=>ask('plan','按刚才的路线生成逐日行程，填写每站的时间和交通，填入行程并输出全程和每日路线图。保留手排和已确认的安排。')}>让 Agent 细排并出图</button>
    {studio.favorites.length?<SuggestRoute primary selected/>:
      <button type="button" disabled={saving} className="qr-primary-action" onClick={apply}>
        {saving?'正在加入…':'按这条路线加入行程'}<Icon name="arrow-right" size={14}/></button>}
  </div>;
}
