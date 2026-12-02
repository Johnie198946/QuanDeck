import { taskKey } from '../../src/data/collaboration';
import { latestAttempt } from '../../src/data/orchestration';
import { executionProgress, sessionProgress } from '../../src/data/executionProgress';
import type { Session, Snapshot } from '../../src/data/types';

export interface TaskStreamEvent {id:string;at:string;label:string;text:string}

/** Only display events that belong to this execution. Older turns stay in the task timeline. */
export function projectSpaceLiveEvents(snapshot:Snapshot, taskId:string, itemId?:string, fallback?:Session) {
  const key=taskKey(taskId,itemId);
  const ledger=snapshot.collaboration;
  const activeId=ledger?.tasks[key]?.activeRunId;
  const active=activeId ? ledger?.runs[activeId] : undefined;
  if(activeId && (!active || active.key!==key || active.purpose!=='execution' || active.status!=='running'))return [];
  const session=active ? (active.sessionId ? snapshot.sessions[active.sessionId] :
    fallback?.runtime?.collaboration?.runId===active.id ? fallback : undefined) : fallback;
  const rt=session?.runtime;
  const tree=snapshot.orchestrations?.[taskId];
  const legacyItem=session && !rt && Object.values(tree?.attempts??{}).find(attempt=>attempt.sessionId===session.id && session.id!==tree?.mainSessionId)?.workItemId;
  const ownSession=session && session.taskId===taskId && !session.linkedAsHistory &&
    ((!rt && legacyItem===itemId) || (rt && rt.projectId===snapshot.project.id && rt.taskId===taskId && rt.workItemId===itemId && rt.purpose==='execution' &&
      (!active || !rt.collaboration || rt.collaboration.runId===active.id))) ? session : undefined;
  if(ownSession && ((!active && ownSession.status!=='running') || ownSession.runtime?.disconnected || ownSession.runtime?.stoppedConfirmed))return [];
  const events:TaskStreamEvent[]=[];
  const addReply=(id:string,at:string,text:string)=>{
    if(text.trim() && !/<quandeck[-_]/i.test(text))events.push({id:'reply:'+id,at,label:'公开回复',text});
  };
  const updates=ownSession?.runtime?.progressUpdates??[];
  for(const update of updates) {
    const text=[update.stage,update.amount].filter(Boolean).join(' · ') || update.label;
    if(text)events.push({id:'progress:'+update.id,at:update.at,label:'执行阶段',text});
  }
  const runId=active?.id || ownSession?.runtime?.collaboration?.runId;
  if(runId)for(const point of ledger?.checkpoints??[]){
    if(point.runId!==runId || point.key!==key)continue;
    const text=[point.note,...point.completed.map(s=>'已完成 · '+s),...point.remaining.map(s=>'待完成 · '+s)].filter(Boolean).join('\n');
    if(text)events.push({id:'checkpoint:'+point.id,at:point.at,label:'进度回报',text});
  }
  if(ownSession){
    const began=ownSession.runtime?.context.capturedAt;
    for(const round of ownSession.rounds){
      if(began && Date.parse(round.at)<Date.parse(began))continue;
      addReply(round.id,round.at,round.reply);
    }
    const current=sessionProgress(ownSession);
    // Older snapshots may store the current step without an event timestamp.
    if(!updates.length && current && (current.stage || current.amount))events.push({id:'current',at:'',label:'当前阶段',text:[current.stage,current.amount].filter(Boolean).join(' · ')});
  } else if(!active && itemId && tree?.items[itemId]) {
    const attempt=latestAttempt(tree,tree.items[itemId]);
    if(attempt?.status==='running' && attempt.workItemId===itemId) {
      for(const round of attempt.rounds)addReply(round.id,round.at,round.reply);
      const current=executionProgress('running',attempt.step);
      if(current && (current.stage || current.amount))events.push({id:'current',at:'',label:'当前阶段',text:[current.stage,current.amount].filter(Boolean).join(' · ')});
    }
  }
  return events.sort((a,b)=>!a.at? -1 : !b.at? 1 : b.at.localeCompare(a.at)).slice(0,12);
}
