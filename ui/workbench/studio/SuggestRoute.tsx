import {prepareTravelIdeas} from '../../../src/data/studioStore';
import {useStudio} from './context';

export const proposalPrompt='按我想去的地点和旅行条件，先排第 1 天，再逐天补齐。保留手排、锁定和已确认的安排。';

export function SuggestRoute({primary=false}:{primary?:boolean}){
  const {ask,busy}=useStudio();
  return <button type="button" className={primary?'qr-primary-action':'qds-action'} disabled={busy}
    onPointerEnter={prepareTravelIdeas} onFocus={prepareTravelIdeas} onClick={()=>ask('plan',proposalPrompt)}>让 Agent 建议</button>;
}
