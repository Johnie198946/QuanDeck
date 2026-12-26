import {parallelTaskIssue,parallelView,type ParallelCommand} from './parallelTask';
import {quotaExhausted} from './relayHandoff';
import type {LocalWorkdeckDataSource} from './repository';
import type {CommandResult,Session} from './types';

interface Options {
  base:LocalWorkdeckDataSource;
  busy:(key:string)=>boolean;
  paused:(projectId:string)=>boolean;
  dispatch:(projectId:string,taskId:string,command:ParallelCommand)=>Promise<CommandResult>;
  transfer:(sessionId:string,agentId:string)=>Promise<CommandResult>;
  onError:(error:string)=>void;
}

function quotaFailure(s?:Session) {
  return s && quotaExhausted(s) && !s.runtime?.predecessorSessionId && !s.runtime?.controlPending &&
    !s.runtime?.request && !Object.keys(s.runtime?.requests??{}).length &&
    ['failed','paused'].includes(s.status) && ['rejected','acknowledged'].includes(s.dispatchPhase??'');
}

/** Only persisted turns drive progress. No screen needs to stay mounted. Coalesce
 * back-to-back provider events and serialize decisions per project/task. */
export class ParallelRunner {
  private pending=new Map<string,ReturnType<typeof setTimeout>>();
  private running=new Map<string,Promise<void>>();
  private repeat=new Set<string>();
  constructor(private options:Options) {}

  queue(projectId:string,taskId:string) {
    const key=JSON.stringify([projectId,taskId]);
    if (this.options.paused(projectId) || this.pending.has(key)) return;
    if (this.running.has(key)) {this.repeat.add(key);return;}
    const timer=setTimeout(()=>{
      this.pending.delete(key);
      if (this.options.paused(projectId) || this.options.busy(key)) return;
      const work=this.advance(projectId,taskId,key).catch(error=>this.options.onError(String(error))).finally(()=>{
        this.running.delete(key);
        if (this.repeat.delete(key)) this.queue(projectId,taskId);
      });
      this.running.set(key,work);
    },120);
    this.pending.set(key,timer);
    timer.unref?.();
  }
  stop() {
    for (const timer of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
    this.repeat.clear();
    return Promise.allSettled(this.running.values());
  }

  private async advance(projectId:string,taskId:string,key:string) {
    const {base,paused,busy,dispatch,transfer}=this.options;
    const project=await base.getProjectSnapshot(projectId),task=project?.tasks[taskId];
    if (!project || !task?.parallel || parallelTaskIssue(project,task) || paused(projectId) || busy(key)) return;
    const view=parallelView(project,task);
    if (!view || view.group.attention?.stamp===view.stamp) return;
    const {rows,group,merge}=view;
    const exhausted=group.merge ? (quotaFailure(merge)?merge:undefined) : rows.find(row=>quotaFailure(row.session))?.session;
    const replied=rows.filter(row=>row.source);
    const backup=exhausted && replied.find(row=>row.member.agentId!==exhausted.agentId &&
      !rows.some(other=>other.member.agentId===row.member.agentId && quotaExhausted(other.session)));
    let result:CommandResult;
    if (exhausted && backup) {
      // The target has already received this task's materials. Only the failed
      // assignment moves. A new source session cannot inherit approval grants.
      result=await transfer(exhausted.id,backup.member.agentId);
    } else {
      if (group.merge || !view.ready || !replied.length) return;
      const owner=replied.find(row=>row.member.agentId===group.coordinatorId) ?? replied[0];
      result=await dispatch(projectId,taskId,{kind:'merge',groupId:group.id,expectedSources:view.stamp,
        coordinatorId:owner.member.agentId,allowPartial:!!view.omitted.length});
    }
    if (!result.ok && !paused(projectId)) base.mutateRuntimeProject(projectId,d=>{
      const current=d.tasks[taskId],next=current && parallelView(d,current);
      if (next?.group.id!==group.id || next.group.merge?.sessionId!==group.merge?.sessionId ||
          next.rows.some((row,i)=>row.member.sessionId!==rows[i].member.sessionId)) return;
      // A failed stop or preflight is not an invitation to spend again on every event.
      next.group.attention={stamp:next.stamp,message:result.message||'请检查连接后继续。'};
    });
  }
}
