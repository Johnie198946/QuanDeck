import {prepareTravelIdeas} from '../../../src/data/studioStore';
import {useStudio} from './context';
import {Icon} from '../../../src/components/ui/Icon';

export const proposalPrompt='按我想去的地点和旅行条件生成行程。先排第 1 天，排好就填入行程，再逐天补齐。保留手排、锁定和已确认的安排。';

export function SuggestRoute({primary=false,selected=false}:{primary?:boolean;selected?:boolean}){
  const {ask,busy}=useStudio();
  return <button type="button" className={primary?'qr-primary-action':'qds-action'} disabled={busy}
    onPointerEnter={prepareTravelIdeas} onFocus={prepareTravelIdeas} onClick={()=>ask('plan',proposalPrompt)}>
    {primary&&<Icon name="calendar-plus" size={16}/>}{selected?'按想去的地点排':'让 Agent 排行程'}</button>;
}
