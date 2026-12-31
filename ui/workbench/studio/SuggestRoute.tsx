import {prepareTravelIdeas} from '../../../src/data/studioStore';
import {sameTripRequest} from '../../../src/data/tripContinuity';
import {useStudio} from './context';
import {Icon} from '../../../src/components/ui/Icon';

export const proposalPrompt='按我想去的地点和旅行条件生成行程。先排第 1 天，排好就填入行程，再逐天补齐。保留手排、锁定和已确认的安排。';

export function ContinueRoute(){
  const {ask,busy,plan,studio}=useStudio();
  const current=studio.turns.find(t=>t.id===studio.activePlanId);
  if(!current?.applied||!sameTripRequest(studio,current)||!plan||plan.days.length<2||
     current.filledDays||current.stopped||current.error||current.result?.planning?.phase!=='daily')return null;
  const complete=plan.days.every(d=>d.items.length);
  if(!complete&&!current.planSection)return null;
  const prompt=complete?'全部日程都确认了，请串联整趟行程，保留手排、预订和锁定项，尽量不走回头路。':
    '请补齐其余日期，保留已采用的日期和手排、预订、锁定项，先给我看整体行程。';
  return <button type="button" className="qds-text" disabled={busy} title={prompt}
    onClick={()=>ask('plan',prompt)}><Icon name="calendar-plus" size={14}/>{complete?'确认并串联全程':'补齐其余日期'}</button>;
}

export function SuggestRoute({primary=false,selected=false}:{primary?:boolean;selected?:boolean}){
  const {ask,busy}=useStudio();
  return <button type="button" className={primary?'qr-primary-action':'qds-action'} disabled={busy}
    onPointerEnter={prepareTravelIdeas} onFocus={prepareTravelIdeas} onClick={()=>ask('plan',proposalPrompt)}>
    {primary&&<Icon name="calendar-plus" size={16}/>}{selected?'按想去的地点排':'让 Agent 排行程'}</button>;
}
