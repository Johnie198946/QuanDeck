import type { CollaborationCheckpoint } from './collaboration';
import type { RuntimeRunView } from '../integration/desktop';
import type { DiscussionResponse } from './discussionPresentation';
import { executionProgress, executionStage } from './executionProgress';
import type { SessionView } from './derive';
import type { Snapshot, Step } from './types';
import { rejectedAdmissionStopped } from './dispatchRecovery';
import { isIdleDeliveryStatus } from './sessionDelivery';

export function runtimeDeliveryIdle(run: RuntimeRunView, pendingRequests: number) {
  return !!run.delivery && isIdleDeliveryStatus(run.status) && pendingRequests === 0 && run.health?.incident?.status !== 'open';
}

/** Project receipts decide which failed first attempts still need attention after a restart. */
export function currentRuntimeIncidents(runs: RuntimeRunView[], projects: Pick<Snapshot, 'project' | 'sessions'>[]): RuntimeRunView[] {
  const byRun = new Map(runs.map(run => [run.runId,run]));
  const accepted = new Map<string,number>();
  const rejected = new Map<string,{key:string; at:number}>();
  for (const project of projects) for (const session of Object.values(project.sessions)) {
    const rt = session.runtime, opinion = rt?.initialDirectionMessage;
    if (rt?.purpose !== 'discussion' || !rt.runId || !rt.planId || !rt.scope || rt.context.planVersion === undefined ||
        !opinion?.id || !opinion.hash || rt.projectId !== project.project.id) continue;
    const run = byRun.get(rt.runId);
    if (!run || run.projectId !== rt.projectId || run.dispatchId !== rt.dispatchId || run.taskId !== rt.taskId ||
        run.connectionId !== rt.connection.connectionId || run.purpose !== 'discussion') continue;
    const at = Date.parse(rt.context.capturedAt);
    if (!Number.isFinite(at)) continue;
    const key = JSON.stringify([rt.projectId, rt.taskId, rt.planId, rt.scope, rt.context.planVersion, opinion.id, opinion.hash]);
    if (session.dispatchPhase === 'acknowledged' && rt.acceptedAt && run.acceptance === 'acknowledged' &&
        session.source?.sessionId && session.source.sessionId === run.sessionId) {
      accepted.set(key,Math.max(accepted.get(key) ?? -Infinity,at));
    } else if (rejectedAdmissionStopped(session) && run.acceptance === 'rejected' && run.stoppedConfirmed === true) {
      rejected.set(run.runId,{key,at});
    }
  }
  return runs.flatMap(run => {
    const prior = rejected.get(run.runId);
    if (prior && (accepted.get(prior.key) ?? -Infinity) > prior.at) return [];
    if (run.health?.incident) return [run];
    if (!run.fallback || run.acceptance !== 'acknowledged') return [];
    return [{...run, health:{...run.health,incident:{id:`fallback:${run.runId}`,code:'fallback',title:'启动前已换用备用 Agent',
      message:run.fallback.reason,detectedAt:run.acceptedAt || run.events.at(-1)?.at || '',status:'resolved' as const,kind:'attention' as const}}}];
  }).sort((a,b) => Number(b.health!.incident!.status === 'open') - Number(a.health!.incident!.status === 'open') ||
    b.health!.incident!.detectedAt.localeCompare(a.health!.incident!.detectedAt));
}

/** Credentials in dispatch context are never presentation data. */
export function redactRuntimeText(text: string): string {
  return text
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, '$1[已隐藏]')
    .replace(/(["']?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|password|secret)["']?\s*[:=]\s*["']?)([^\s"',;}]+)/gi, '$1[已隐藏]')
    .replace(/([?&](?:token|key|secret|signature)=)[^\s&#"']+/gi, '$1[已隐藏]');
}

// Historical steps may contain an unredacted tool name or local path. Never use logs or request details.
export function taskProgressDetail(label?:string|null) {
  if(!label)return '';
  if(/(?:\b(?:mcp__|functions[./]|exec_command\b)|(?:[A-Z]:\\|\/(?:Users|home|private|var|tmp)\/)|(?:https?|file):\/\/|\b[A-Z_]*TOKEN=)/i.test(label))return '';
  const text=executionStage(redactRuntimeText(label));
  return statusOnly.test(text)?'':text;
}

// State is already shown by the task and its controls. Only a concrete step
// belongs in the timeline. Do not pattern-match human notes or public replies.
const statusOnly=/^(?:任务执行|开始执行|执行中|任务执行中|正在执行(?:任务)?|正在(?:运行|调用)任务工具|执行工具|工具调用|运行命令|执行计划|正在发送任务|已接收\s*·\s*等待执行|排队等待执行|本轮已结束|等待你的(?:回复|授权)|已暂停|执行遇到问题|任务未发送成功|正在核对发送结果)[。.…]*$/u;

export function taskCheckpointDetails(point:CollaborationCheckpoint) {
  const detail=(text:string)=>taskProgressDetail(text) ? redactRuntimeText(text).trim() : '';
  return [detail(point.note),...point.completed.map(detail).filter(Boolean).map(s=>'已完成 · '+s),
    ...point.remaining.map(detail).filter(Boolean).map(s=>'待完成 · '+s)].filter(Boolean).join('\n');
}

/** Keep adapter-added repair instructions out of the user's visible message. */
export function runtimeUserMessage(text: string): { text: string; context?: string } {
  const marker = '\n\nQuanDeck 上次交付未入库：';
  const index = text.indexOf(marker);
  if (index < 0 || !text.slice(index).includes('提交协议 quandeck.runtime.v1：')) return { text: redactRuntimeText(text) };
  return { text: redactRuntimeText(text.slice(0, index)), context: redactRuntimeText(text.slice(index + 2)) };
}

/** Acknowledged user statements only, never treat an Agent's suggestion as consent. */
export function pendingDiscussion(value: DiscussionResponse, events: RuntimeRunView['events']): DiscussionResponse {
  const normalize = (s: string) => s.replace(/[*_`]/g, '').replace(/\s+/g, '').replace(/[。；;]$/, '');
  const confirmed = new Set<string>();
  for (const event of events) {
    if (event.message?.role !== 'user') continue;
    const block = /我确认以下信息：\s*\n([\s\S]*?)(?=\n\n|$)/.exec(event.message.text)?.[1];
    for (const line of block?.split('\n') ?? []) if (/^\s*-\s+/.test(line)) confirmed.add(normalize(line.replace(/^\s*-\s+/, '')));
  }
  return { ...value, proposals: value.proposals.filter(p => !confirmed.has(normalize(p))) };
}

export function runtimeProgress(run: RuntimeRunView, now: number) {
  const events = run.events.filter(e => !e.targetSessionId || e.targetSessionId === run.sessionId);
  const steps = events.filter(e => e.step);
  const latestStepValue = steps.at(-1)?.step as Step | undefined;
  const latestStep = latestStepValue ? { ...latestStepValue, label: redactRuntimeText(latestStepValue.label || '') } : undefined;
  const lastPercent = [...events].reverse().find(e => typeof (e as {percent?:number}).percent === 'number') as { percent?: number } | undefined;
  const state = (run.status === 'done' ? 'archived' : run.status || 'unknown') as SessionView | 'queued';
  const progress = executionProgress(state, latestStep, lastPercent?.percent);
  const start = Date.parse(run.acceptedAt || events[0]?.at || '');
  const last = Date.parse(run.health?.lastActivityAt || events.at(-1)?.at || '');
  const active = ['running', 'queued'].includes(run.status || '');
  const end = active ? now : last;
  return {
    progress,
    elapsed: Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, Math.floor((end - start) / 1000)) : null,
    silent: Number.isFinite(last) ? Math.max(0, Math.floor((now - last) / 1000)) : null,
    recent: steps.slice(-3).map(e => ({ id: e.id, at: e.at, label: redactRuntimeText(e.step?.label || '正在处理') })),
    active,
  };
}
export function durationLabel(seconds: number) {
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}
