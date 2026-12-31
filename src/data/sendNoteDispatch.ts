import {parallelScope,validateParallelPlan,type ParallelPlan} from './parallelTask';
import type { WorkdeckDataSource, NoteTaskOrigin } from './repository';
import type { RuntimeCommands } from './runtimeContracts';
import type { NoteDispatchSettings } from './noteDispatchLogic';
import type { OutputAttachment } from './types';
import { canRetryDispatch, latestRootExecution } from './dispatchRecovery';
import { instant } from './timeline';

type Source = Pick<WorkdeckDataSource, 'createTaskWithAttachments' | 'listProjects'> & Partial<Pick<RuntimeCommands, 'dispatchProjectTask' | 'setTaskSourceDirectory' | 'runParallelTask'> & Pick<WorkdeckDataSource,'retryDispatch'>>;
interface Input {
  parallel?:ParallelPlan;
  mode?:import('./taskRouting').DispatchMode;
  retry?: boolean;
  reference?: string;
  attachments?: OutputAttachment[];
  sourceDirectory?: string;
  projectId: string;
  text: string;
  origin: NoteTaskOrigin & {dispatch: NoteDispatchSettings};
}

/** Persist the source and claim before invoking the same project-scoped agent command used in 项目管理. */
export async function sendNoteDispatch(api: Source, {projectId, text, origin, retry, attachments = [], sourceDirectory,reference,parallel,mode}: Input) {
  if (parallel) {
    parallel=validateParallelPlan(parallel);
    if (!api.runParallelTask || origin.schedule || origin.continuation || origin.analyzeOnArrival ||
        origin.dispatch.agentId!==parallel.coordinatorId) throw Error('请选择立即执行，并核对并行分工。');
  }
  // Persist the selection separately from the concrete connection used at submit.
  if (!parallel && mode==='auto') origin={...origin,dispatch:{...origin.dispatch,automatic:true}};
  const claimed = await api.createTaskWithAttachments(text, attachments, projectId, sourceDirectory ? {...origin,sourceDirectory} : origin);
  if (!claimed.ok || !claimed.taskId) return claimed;
  if (claimed.dispatchMode === 'joined' || claimed.dispatchMode === 'conflict') return claimed;
  if (!claimed.dispatchMode) return {...claimed, ok:false, message:'项目服务未返回分工信息，任务已保存。请打开任务核对后再分派。'};
  const {taskId} = claimed;
  try {
    const snapshot = (await api.listProjects()).find(s => s.project.id === projectId);
    if (!snapshot?.tasks[taskId]) return {...claimed, ok:false, message:'任务已保存，项目资料已变化，请在项目管理核对。'};
    if (snapshot.tasks[taskId].manualClosure) return {...claimed, ok:false, message:'这项任务已结束。'};
    if (snapshot.tasks[taskId].parallel) return {...claimed,message:'这条笔记已有并行任务，请在原任务中查看分工。'};
    const prior = latestRootExecution(snapshot, taskId);
    const plan = snapshot.plans.find(row => row.id === snapshot.tasks[taskId].schedulePlanId && row.taskId===taskId);
    if (!prior && plan?.cancelled) return {...claimed,ok:false,message:'任务安排已取消，请在原任务重新安排。'};
    if (!prior && plan && !plan.cancelled && Date.parse(instant(plan.start,plan.date ?? snapshot.date,snapshot.project.timeZone)) > Date.now())
      return {...claimed,deferred:true,message:'已排期，到点后派发。'};
    const mayRetry = async () => {
      const latest = (await api.listProjects()).find(project => project.project.id === projectId);
      if (!latest?.tasks[taskId] || latest.tasks[taskId].manualClosure) return false;
      const session = latestRootExecution(latest, taskId);
      return !session || canRetryDispatch(session);
    };
    if (prior) {
      if (canRetryDispatch(prior)) {
        if (retry && api.retryDispatch) {
          const receipt = await api.retryDispatch(prior.id);
          return {...claimed, ...receipt, retryable: !receipt.ok && await mayRetry(),
            message: receipt.message || (receipt.ok ? '已重新派发原任务。' : '原任务重试未成功。')};
        }
        return {...claimed,ok:false,retryable:true,message:prior.failure || '原任务已保留，上次执行已停止，可以重试。'};
      }
      if (prior.status === 'paused' || prior.status === 'failed' || prior.status === 'cancelled') {
        return {...claimed,ok:false,message:prior.failure || '请在原任务核对执行状态后继续。'};
      }
      if (prior.dispatchPhase !== 'acknowledged') return {...claimed,ok:false,message:'已保留原任务，尚未确认受理。请在任务中查看派发状态。'};
      if (prior.status === 'waiting_permission') return {...claimed,ok:false,message:'原任务正在等待工具授权，可在任务中处理。'};
      return {...claimed,message:'已有执行记录，已关联原任务。'};
    }
    if (!parallel && !api.dispatchProjectTask) return {...claimed,ok:false,message:'任务已保存。请在桌面版连接 Agent 后重试。'};
    const agentId = snapshot.tasks[taskId].noteWork?.agentId || origin.dispatch.agentId;
    if (sourceDirectory) {
      let binding;
      try {
        binding = await api.setTaskSourceDirectory?.(projectId,taskId,agentId,sourceDirectory);
      } catch (error) {
        return {...claimed,ok:false,retryable:true,message:'任务已保存，工作文件夹绑定失败。' + (error instanceof Error ? error.message : '请重试。')};
      }
      if (!binding?.ok) return {...claimed,ok:false,retryable:true,message:binding?.message || '任务已保存，工作文件夹尚未绑定，请重试。'};
    }
    if (parallel) {
      const latest=(await api.listProjects()).find(s=>s.project.id===projectId);
      if (!latest?.tasks[taskId] || !api.runParallelTask || agentId!==parallel.coordinatorId)
        return {...claimed,ok:false,message:'原任务或执行者已变化，请在任务中核对。'};
      const result=await api.runParallelTask(projectId,taskId,{kind:'start',expectedScope:parallelScope(latest,latest.tasks[taskId]),
        plan:parallel,reference});
      return {...claimed,...result,retryable:!result.ok && !result.groupId,message:result.message || '请在任务内核对各路进展。'};
    }
    if (origin.analyzeOnArrival && !origin.schedule) return {...claimed,message:'已创建任务并开始前期分析。'};
    const sent = mode ? await api.dispatchProjectTask!(projectId,taskId,agentId,undefined,false,reference,mode)
      : reference
      ? await api.dispatchProjectTask!(projectId,taskId,agentId,undefined,false,reference)
      : await api.dispatchProjectTask!(projectId, taskId, agentId);
    const message = [claimed.dispatchMode === 'split' ? claimed.message : '', sent.ok ? (sent.message || '已派发给 Agent。') : '任务已保存。' + (sent.message || '连接失败，可在任务中重试。')].filter(Boolean).join(' ');
    return {...claimed, ...sent, retryable: !sent.ok && !sent.groupId && await mayRetry(), message};
  } catch (error) {
    return {...claimed,ok:false,message:'任务已保存，请在任务中查看派发状态。' + (error instanceof Error ? error.message : '')};
  }
}
