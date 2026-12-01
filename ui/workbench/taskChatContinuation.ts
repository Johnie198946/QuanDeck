import { taskKey } from '../../src/data/collaboration';
import { canRetryDispatch } from '../../src/data/dispatchRecovery';
import type { ChatScope } from '../../src/data/projectChatRecords';
import type { Session, Snapshot } from '../../src/data/types';

type TaskChoice=ChatScope & {title:string;parentTitle?:string;key:string};
export function asksToContinueTask(text:string,titles:string[] = []) {
  const request=text.trim().split(/[，,：:\n]/u,1)[0];
  return !/^(?:如果|假如|怎样|如何|怎么|为什么|能否解释)|[？?]|(?:状态|进度|原因|可以吗)[。！!]?$/u.test(request) &&
    (/^(?:(?:请你|请|麻烦|帮我|我想|让\s*(?:AI|Agent)\s*)\s*)*(?:继续(?:$|[。！!\s]|执行|做|完成|跑|任务|另一个任务|上个任务|刚才的任务|「|《|“)|恢复(?:执行|任务)|重新执行|重试|接着(?:做|执行|完成|跑))/iu.test(request) || /^(?:请\s*|帮我\s*|麻烦\s*)*继续/u.test(request) && titles.some(title=>title.trim()&&request.includes(title)));
}

export function planTaskContinuation(snapshot:Snapshot,target:ChatScope):
  {session:Session;action:'resume'|'reply'|'retry'} | {message:string} {
  const task=snapshot.tasks[target.taskId];
  const item=target.itemId && snapshot.orchestrations?.[target.taskId]?.items[target.itemId];
  const work=snapshot.collaboration?.tasks[taskKey(target.taskId,target.itemId)];
  if(!task || target.itemId && !item || task.manualClosure || task.completion || work?.archived ||
    ['done','cancelled'].includes(work?.status??'') || (item && ['done','cancelled'].includes(item.status)))
    return {message:'该任务已结束或移除，无法续做。'};
  const sessions=Object.values(snapshot.sessions).filter(session=>{
    const rt=session.runtime;
    return rt?.purpose==='execution' && rt.projectId===snapshot.project.id && rt.taskId===target.taskId &&
      rt.workItemId===target.itemId && session.taskId===target.taskId && !session.linkedAsHistory;
  }).sort((a,b)=>b.runtime!.context.capturedAt.localeCompare(a.runtime!.context.capturedAt)||b.lastActivity.localeCompare(a.lastActivity));
  const session=sessions.find(candidate=>work?.activeRunId && candidate.runtime?.collaboration?.runId===work.activeRunId) ?? sessions[0];
  if(!session)return {message:'这项任务还没有执行记录。请先在任务卡片开始执行。'};
  const rt=session.runtime!;
  if(rt.controlPending || ['running','queued','pending'].includes(session.status) || session.dispatchPhase==='submitting')
    return {message:'这项任务正在执行或等待 Agent 受理，进展会显示在聊天中。'};
  if(Object.keys(rt.requests??(rt.request?{[rt.request.id]:rt.request}:{})).length || session.status==='waiting_permission')
    return {message:'原执行正在等待授权或答复，请先查看该任务的待处理事项。'};
  if(rt.handedOffTo && snapshot.sessions[rt.handedOffTo]?.dispatchPhase!=='rejected')
    return {message:'已有接手执行，请查看任务的最新进展。'};
  const run=rt.collaboration && snapshot.collaboration?.runs[rt.collaboration.runId];
  const canUseSource=!!session.source?.sessionId && !!rt.runId && session.dispatchPhase==='acknowledged' &&
    rt.connection.capabilities?.resume!==false && (!run || !['succeeded','failed','cancelled','lost'].includes(run.status));
  if(canUseSource && (session.status==='paused' || session.status==='waiting_reply'))
    return {session,action:session.status==='paused'?'resume':'reply'};
  if(canRetryDispatch(session))return {session,action:'retry'};
  return {message:'暂时无法安全续做。请查看该任务的执行回执，确认原执行是否已经停止。'};
}

export function resolveTaskContinuation(snapshot:Snapshot,choices:TaskChoice[],question:string,scope?:ChatScope,recent?:ChatScope) {
  const same=(target:ChatScope)=>(choice:TaskChoice)=>choice.taskId===target.taskId&&choice.itemId===target.itemId;
  const head=question.split(/[，,：:\n]/u,1)[0].trim();
  const quoted=[...head.matchAll(/[「《“]([^」》”]+)[」》”]/gu)].map(match=>match[1].trim());
  const names=choices.filter(choice=>choice.title.trim()&&(quoted.length ? quoted.includes(choice.title) : head.includes(choice.title)));
  // If title mentions are unquoted, prefer the longest matching title.
  const explicit=quoted.length ? names : names.filter(choice=>!names.some(other=>other.title!==choice.title&&other.title.includes(choice.title)));
  if(explicit.length>1)return {options:explicit};
  if(explicit.length===1)return {target:explicit[0]};
  if(scope && !quoted.length){
    const target=choices.find(same(scope));
    return target ? {target} : {options:[]};
  }
  const eligible=choices.filter(choice=>'session' in planTaskContinuation(snapshot,choice));
  const generic=/^(?:(?:请你|请|麻烦|帮我|我想)\s*)*(?:继续(?:执行(?:任务)?|做|完成|跑|任务)?|恢复(?:执行|任务)|重试|重新执行|接着(?:做|执行|完成|跑))(?:这个任务|这项任务|刚才的任务)?[。！!\s]*$/u.test(head);
  if(!generic){
    // An explicit but unrecognized target must never dispatch an unrelated task.
    return {options:eligible};
  }
  const focused=recent && eligible.find(same(recent));
  return focused ? {target:focused} : eligible.length===1 ? {target:eligible[0]} : {options:eligible};
}
