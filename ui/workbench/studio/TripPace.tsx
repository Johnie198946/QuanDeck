import {useEffect,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {assessTrip,type TripPace} from '../../../src/data/tripPace';
import {removeItem,scheduleItem} from '../../../src/data/studioStore';
import type {TripPlan} from '../../../src/data/tripPlan';
import type {Studio,StudioPlace} from '../../../src/data/travelStudio';
import {message,useStudio} from './context';

// Independent of the open tab. Coalesce rapid likes, undo and drag events,
// and discard a result as soon as the trip that produced it changes.
export function useTripPace(id:string,studio:Studio,plan:TripPlan|undefined,places:StudioPlace[],count?:number){
  const [result,set]=useState<{id:string;revision?:number;keys:string;value:TripPace}>();
  const keys=JSON.stringify([studio.favorites,count,studio.briefRevision,studio.activePlanId]);
  useEffect(()=>{
    if(studio.kind!=='travel'||!plan&&!studio.favorites.length)return;
    const timer=setTimeout(()=>set({id,keys,revision:plan?.revision,value:assessTrip(plan,places,studio,count)}),160);
    return ()=>clearTimeout(timer);
  },[studio,id,plan,places,count,keys]);
  return result?.id===id&&result.revision===plan?.revision&&result.keys===keys?result.value:undefined;
}

export function DayNotice({index}:{index:number}){
  const {plan,pace,note,studio,places,range,arrange,notify,chooseLeg,tripChange}=useStudio();
  const [saving,save]=useState(false);
  const notice=pace?.days[index]?.notice;
  if(!notice||!plan)return null;
  const {action,id,issue,reason}=notice;
  const item=plan.days[index]?.items.find(row=>row.id===id);
  const target=action?.to;
  async function adjust(){
    if(saving||!action||!item||!plan)return;
    save(true);
    try{
      const current=assessTrip(plan,places,studio,range.days).days[index]?.notice?.action;
      if(!current||JSON.stringify(current)!==JSON.stringify(action))throw Error('行程有变化，请看看最新建议。');
      if(target==null)await removeItem(note,item.id);
      else await scheduleItem(note,item,target,action.start||'',item.visitTime?.minutes||0,undefined,false,
        {keepOrder:false,untimed:!item.visitTime});
      tripChange(item.title+(target==null?'已移出当天':'已移到第 '+(target+1)+' 天'));
    }catch(e){notify(message(e),true)}
    finally{save(false)}
  }
  return <div className="qds-day-notice" data-urgent={notice.urgent||undefined} role="status">
    <Icon name={issue==='route'||issue==='removed'?'map':'clock'} size={16}/>
    <span>{reason}</span>
    {item&&(action?<button type="button" className="qds-action" disabled={saving} onClick={()=>void adjust()}>
      {target==null?'移出当天':'移到第 '+(target+1)+' 天'}</button>:
      <button type="button" className="qds-text" onClick={()=>issue==='connection'?chooseLeg(item.id,index):arrange(item,index)}>
        {issue==='connection'?'看衔接':'调整'}<Icon name="chevron-right" size={12}/></button>)}
  </div>;
}
