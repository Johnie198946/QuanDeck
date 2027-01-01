import { readProjectById } from '../../src/data/projectUpdates';
import {useRef,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import type {Snapshot} from '../../src/data/types';
import type {RuntimeCommands} from '../../src/data/runtimeContracts';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {isProjectSpaceTaskRunning,selectedExecutionAction,canDispatchAgendaTask} from '../../src/data/projections/taskExecutionActions';
import {buildProjectBranches,type ProjectBranch} from '../../src/data/projections/projectBranches';
import {parallelScope} from '../../src/data/parallelTask';
import {needsMaterialReview} from '../../src/data/taskMaterialDraft';
import {SavedTaskMaterialPicker} from './worknote/TaskMaterialPicker';

export function briefSetupPart(message:string) {
  return ['任务背景','验收方案','输出物'].find(label=>message.includes(label) && /^请先填写|中引用的成果/u.test(message));
}

export function TaskExecutionButton({snapshot,branch,agentChoice,agents,onSetup,onExecuting,clearAgentChoice,editing,confirmStart}:{
  confirmStart?:boolean;snapshot:Snapshot;agents:ReadonlyMap<string,string>;branch:ProjectBranch;editing:boolean;
  agentChoice:string;onExecuting:(busy:boolean)=>void;clearAgentChoice:()=>void;onSetup:(message:string,part?:string)=>void}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const command=api as typeof api & Partial<RuntimeCommands>;
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const [picking,pick]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const running=isProjectSpaceTaskRunning(branch);
  const action=selectedExecutionAction(snapshot,branch,agentChoice);
  const label=confirmStart?'确认派发':action?.kind==='handoff'?'使用新 Agent 执行':running?'暂停任务':action?.kind==='resume'?'恢复任务':action?.kind==='retry'?'重试任务':'启动任务';
  const recipient=action?.kind==='start' && !agentChoice
    ? agents.has(snapshot.defaultAgent)?snapshot.defaultAgent:agents.keys().next().value
    : action?.id;
  const available=api.mode==='live' && !!action && (!confirmStart || action.kind==='start') && (!agentChoice || agents.has(agentChoice)) &&
    (action.kind!=='start'||agents.has(agentChoice||recipient||'')) &&
    (action.kind==='handoff' ? !!api.handoffSession : action.kind==='start' ? !!command.dispatchProjectTask : action.kind==='retry' ? !!api.retryDispatch : !!command.controlSession);
  async function run(confirmedScope?:string) {
    if (!available || pending.current || editing && !running) return;
    pending.current=true;
    setBusy(true);
    onExecuting(true);
    onSetup('');
    try {
      const fresh=await readProjectById(api, snapshot.project.id);
      const current=fresh && buildProjectBranches(fresh).find(item=>item.taskId===branch.taskId && item.itemId===branch.itemId);
      const next=fresh && current && selectedExecutionAction(fresh,current,agentChoice);
      if (!next || next.kind!==action.kind || next.id!==action.id ||
          (next.kind==='handoff' && action.kind==='handoff' && next.submissionId!==action.submissionId))
        throw Error('任务或成果已更新，请重新选择执行 Agent。');
      const id=agentChoice||recipient;
      if(next.kind==='start'&&id&&(fresh.runtimeConnections?.[id]?.connectionId!==snapshot.runtimeConnections?.[id]?.connectionId||
          !agentChoice&&fresh.defaultAgent!==snapshot.defaultAgent))
        throw Error('执行人的连接已变化，请重新选择。');
      if (agentChoice && !fresh.agents.some(agent=>agent.id===agentChoice))
        throw Error('所选 Agent 已移除，请重新选择。');
      if(next.kind==='start'&&!branch.itemId){
        if(confirmStart&&!canDispatchAgendaTask(fresh,current!.task))
          throw Error('任务已变化，请打开任务核对。');
        if(parallelScope(fresh,current!.task)!==(confirmedScope??parallelScope(snapshot,branch.task)))
          throw Error('任务或素材已变化，请核对后再开始。');
        if(!confirmedScope&&await needsMaterialReview(fresh,current!.task)){
          pick(true);return;
        }
      }
      if (next.kind==='start' || next.kind==='retry') {
        if (next.kind==='start' && !recipient && !agentChoice) {
          onSetup('请选择执行 Agent。','agent');
          return;
        }
      }
      const result=next.kind==='handoff'
        ? await api.handoffSession(next.id,agentChoice,next.submissionId)
        : next.kind==='start'
        ? await command.dispatchProjectTask!(snapshot.project.id,branch.taskId,agentChoice || recipient!,branch.itemId,false,undefined,agentChoice?'single':'auto')
        : next.kind==='retry' ? await api.retryDispatch(next.id)
        : await command.controlSession!(next.id,next.kind);
      if (!result.ok) throw Error(result.message || '操作未成功。');
      clearAgentChoice();
      // The drawer already shows the current Agent and state. Keep any
      // separate notices (e.g. a reminder that could not be synced).
      if (!('dispatchReceipt' in result && result.dispatchReceipt)) {
        if (next.kind==='handoff' && result.message) onSetup(result.message);
        else if (result.message || next.kind==='stop') toast(result.message || '任务暂停请求已提交。');
      }
    } catch (cause) {
      const message=cause instanceof Error ? cause.message : '操作未成功。';
      onSetup(message,briefSetupPart(message));
    } finally {
      try { await refreshProjects(); } catch { toast('任务状态暂未刷新。','error'); }
      pending.current=false;
      setBusy(false);
      onExecuting(false);
    }
  }
  if(!action && branch.started && !busy && !picking)return null;
  const text=confirmStart?label:action?.kind==='handoff'?'转交并执行':action?.kind==='retry'?'重试任务':!branch.started&&action?.kind==='start'?'开始任务':undefined;
  return <><button ref={trigger} className="qps-task-execution" data-start={text?true:undefined} type="button" aria-label={label}
    title={available?label:api.mode!=='live'?'请在已连接 Agent 的桌面端操作':'当前状态下不可操作'}
    disabled={busy || !available || editing && !running} aria-busy={busy || undefined} onClick={()=>void run()}>
    <Icon name={confirmStart?'plane':running && action?.kind!=='handoff'?'pause':'play'} size={16}/>{text&&<span>{text}</span>}
  </button>
    {picking&&<SavedTaskMaterialPicker project={snapshot} task={branch.task} view="start" returnFocus={trigger} close={()=>pick(false)} after={scope=>void run(scope)}/>}
  </>;
}
