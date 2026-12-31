import {parallelTaskIssue,parallelView,type ParallelCommand} from './parallelTask';
import {backupAgents} from './taskAgentPool';
import {needsMasterStep} from './masterExecution';
import type {AgentPin} from './taskRouting';
import {latestRootExecution} from './dispatchRecovery';
import type {RuntimeDriver} from './runtimeContracts';
import {handoffFailure} from './relayHandoff';
import type {LocalWorkdeckDataSource} from './repository';
import type {CommandResult,Session} from './types';

interface Options {
  base:LocalWorkdeckDataSource;
  driver:RuntimeDriver;
  busy:(key:string)=>boolean;
  paused:(projectId:string)=>boolean;
  dispatch:(projectId:string,taskId:string,command:ParallelCommand)=>Promise<CommandResult>;
  advance:(projectId:string,taskId:string)=>Promise<CommandResult>;
  transfer:(sessionId:string,agentId:string,pin?:AgentPin)=>Promise<CommandResult & {sessionId?:string}>;
  onError:(error:string)=>void;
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
    if (!project || !task || task.completion || task.manualClosure || project.project.deletedAt ||
        project.deletedTasks?.[taskId] || paused(projectId) || busy(key)) return;
    const view=parallelView(project,task);
    if(task.parallel && (!view || parallelTaskIssue(project,task) || view.group.attention?.stamp===view.stamp))return;
    const route=task.routing;
    if(route?.master) {
      const current=route.master;
      if(!needsMasterStep(project,task,view) || parallelTaskIssue(project,task))return;
      const result=await this.options.advance(projectId,taskId);
      if(!result.ok && !paused(projectId))base.mutateRuntimeProject(projectId,d=>{
        const master=d.tasks[taskId]?.routing?.master;
        if(!master || master.sessionId!==current.sessionId || master.turn!==current.turn ||
           master.issue && (!master.waitingForRelease || master.issue!==current.issue || master.issue===result.message))return;
        delete master.waitingForRelease;
        master.issue=result.message||'主 Agent 无法继续，请核对原会话。';
      });
      return;
    }
    if(route && !view && !route.handoffDisabled) {
      const candidates=[latestRootExecution(project,taskId)];
      const source=candidates.find((s):s is Session=>!!s && s.id!==route.pause?.sessionId && handoffFailure(s,route) &&
        s.runtime?.projectId===projectId && s.runtime.taskId===taskId && s.taskId===taskId &&
        !s.runtime.parallelGroupId && !s.runtime.workItemId);
      if(source){
        const choices=backupAgents(project,task,source,this.options.driver);
        let issue='当前没有其他可用的 Agent，已保留进度。';
        for(const {id,profile,binding} of choices){
          if(paused(projectId) || busy(key))return;
          try {
            const next=await transfer(source.id,id,{id,profile,binding});
            if(next.ok || next.sessionId)return;
            issue=next.message||issue;
            // Only a failed connection preflight can safely try another target.
            if(!next.requiresRebind)break;
          }catch(error){issue=error instanceof Error ? error.message : issue;break;}
        }
        if(paused(projectId))return;
        base.mutateRuntimeProject(projectId,d=>{
          const current=d.tasks[taskId],s=d.sessions[source.id];
          if(!current?.routing || current.manualClosure || current.completion || !handoffFailure(s,current.routing) ||
              s.runtime?.dispatchId!==source.runtime?.dispatchId)return;
          current.routing.pause={sessionId:source.id,message:issue};
        });
        return;
      }
    }
    // Read pre-upgrade groups without promoting a member or re-running any node.
    if(!view || view.group.merge || !view.ready)return;
    const {rows,group}=view;
    const result=await dispatch(projectId,taskId,{kind:'merge',groupId:group.id,expectedSources:view.stamp,
      coordinatorId:group.coordinatorId,allowPartial:!!view.omitted.length});
    if (!result.ok && !paused(projectId)) base.mutateRuntimeProject(projectId,d=>{
      const current=d.tasks[taskId],next=current && parallelView(d,current);
      if (next?.group.id!==group.id || next.group.merge?.sessionId!==group.merge?.sessionId || next.stamp!==view.stamp ||
          next.rows.some((row,i)=>row.member.sessionId!==rows[i].member.sessionId)) return;
      // A failed stop or preflight is not an invitation to spend again on every event.
      next.group.attention={stamp:next.stamp,message:result.message||'请检查连接后继续。'};
    });
  }
}
