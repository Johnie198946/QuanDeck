import { useRef, useState } from 'react';
import { taskKey } from '../../src/data/collaboration';
import type { RuntimeCommands } from '../../src/data/runtimeContracts';
import type { WorkdeckDataSource } from '../../src/data/repository';
import { analysisAdmission, type AnalysisTaskRun } from '../../src/data/projections/analysisTaskExecution';

type TaskApi=WorkdeckDataSource & Partial<Pick<RuntimeCommands,'dispatchProjectTask'>>;

const runs:Record<string,AnalysisTaskRun>={};

export function useAnalysisExecution(projectId:string,api:TaskApi) {
  const [starting,setStarting]=useState<Record<string,{taskId:string;itemId?:string}>>({});
  const pending=useRef(new Set<string>());
  async function execute(taskId:string,itemId?:string) {
    const key=taskKey(taskId,itemId);
    if(pending.current.has(key))return;
    pending.current.add(key);
    setStarting(current=>({...current,[key]:{taskId,itemId}}));
    try {await dispatch(taskId,itemId);}
    finally {
      pending.current.delete(key);
      setStarting(current=>{const next={...current};delete next[key];return next;});
    }
  }
  // After admission, the project snapshot supplies all progress.
  async function dispatch(taskId:string,itemId?:string) {
    const project=(await api.listProjects()).find(p=>p.project.id===projectId && !p.project.deletedAt);
    const task=project?.tasks[taskId];
    if(!project||!task)throw Error('任务已移除，请返回项目列表。');
    const {mayStart,retrySession}=analysisAdmission(project,task,undefined,itemId);
    if(!mayStart&&!retrySession)throw Error('任务状态已变化，请查看最新的执行记录。');
    const item=itemId?project.orchestrations?.[taskId]?.items[itemId]:undefined;
    const agent=retrySession?.agentId || item?.suggestedAgentId || task.noteWork?.agentId || project.defaultAgent;
    if(!api.dispatchProjectTask || !agent)throw Error('请在桌面端为项目连接执行 Agent。');
    const receipt=retrySession?await api.retryDispatch(retrySession.id):await api.dispatchProjectTask(projectId,taskId,agent,itemId);
    if(!receipt.ok)throw Error(receipt.message || '执行请求未受理。');
  }
  return {runs,execute,starting};
}
