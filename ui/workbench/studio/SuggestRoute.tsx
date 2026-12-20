import {useStudio} from './context';

export const proposalPrompt='结合当前旅行条件、对话和收藏，给出一版可调整的逐日建议，保留已确认和锁定的安排。列出首尾接驳、到发时间、沿途动作与换乘余量。先核对我想去的地点，无法排入时写明原因。按日列食宿、交通、体验费用区间和依据，把预订、替代和待查项分开。';

export function SuggestRoute({primary=false}:{primary?:boolean}){
  const {ask,busy}=useStudio();
  return <button type="button" className={primary?'qr-primary-action':'qds-action'} disabled={busy}
    onClick={()=>ask('plan',proposalPrompt)}>让 Agent 建议</button>;
}
