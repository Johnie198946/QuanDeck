import type {Snapshot} from '../types';

/** A previous round's notes stay readable when a user puts work back in
 * the queue. Use ledger order when two actions share a millisecond. */
export function manualRestarts(snapshot:Snapshot){
  const restarts=new Map<string,string>();
  for(const event of snapshot.collaboration?.events??[]){
    const key=event.taskKey;
    if(!key)continue;
    if(event.type==='task_reopened'||event.type==='human_task_state'&&['ready','paused'].includes(event.detail??'')){
      restarts.set(key,event.at);
    }else if(event.type==='task_progress_recorded'||event.type==='human_task_state'&&event.detail==='running')restarts.delete(key);
  }
  return restarts;
}

export function progressIsCurrent(last:string|undefined,restart:string|undefined){
  return !!last&&(!restart||last>restart);
}

export function independentPersonalWork(snapshot:Snapshot,id:string){
  const task=snapshot.tasks[id];
  const record=snapshot.collaboration?.tasks[id];
  return !!task&&task.owner==='me'&&(!record||record.owner==='me')&&!record?.activeRunId&&
    !record?.latestSubmissionId&&!record?.acceptedArtifactId&&!task.sessionIds.length&&!task.noteWork&&
    !task.plannedAgentId&&!task.parallel&&!task.scheduleDispatch&&!snapshot.orchestrations?.[id]&&
    !record?.archived&&record?.status!=='cancelled'&&record?.status!=='in_review';
}
