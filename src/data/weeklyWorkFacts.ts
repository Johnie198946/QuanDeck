import { visibleWork } from './projections/visibleWork';
import {isDiscarded} from './taskClosure';
import {legacyNoteSources} from './noteTaskSource';
import {noteCreatedOn,reportAgenda,reportableNote} from './reportAgenda';
import {planRoots,taskScope,replyProgress} from './projections/projectProgress';
import type { ActivityReview } from './activityReview';
import type { CollaborationRun, CollaborationRunStatus } from './collaboration';
import type { KnowledgeNote } from './knowledgeNotes';
import { weeklyNoteChanges } from './weeklyNoteChanges';
import { automaticRepairActor } from './receiptRepairInstruction';
import { dateInZone, dayBounds } from './timeline';
import type { Session, Snapshot } from './types';
import { isReportProgress, type ReportFact } from './workReport';

export const weeklyFactLabels = {
  scheduled: '计划日程', todoCreated: '新建待办', outcome: '日程结果',
  created: '新建任务', completed: '任务完成', todoCompleted: '个人待办完成', reopened: '重新开启', cancelled: '取消任务', closed: '手动结束',
  submitted: '提交成果', accepted: '验收通过', returned: '验收退回', repair: '格式补齐',
  started: '开始执行', progress: '记录进展', milestone: '计划节点', failed: '执行失败', waiting: '等待回应',
  blocked: '工作受阻', plan: '计划调整', input: '我的要求', spec: '需求修订', decision: '确认决定', withdrawn: '撤回决定',
  note: '笔记变化', canvas: '画布记录',
} as const;
export type WeeklyKind = keyof typeof weeklyFactLabels;
export type WeeklyFact = ReportFact & {
  weeklyKind: WeeklyKind;
  at?: string;
  before?: string;
  after?: string;
  durationMinutes?: number;
  ongoing?: boolean;
  taskTitle?: string;
};

const reportKinds = {
  scheduled:'schedule', todoCreated:'schedule', outcome:'progress',
  created: 'progress', completed: 'done', todoCompleted: 'done', reopened: 'progress', cancelled: 'progress', closed: 'progress',
  submitted: 'submission', accepted: 'accepted', returned: 'revision', repair: 'revision', started: 'progress',
  progress: 'progress', milestone: 'progress', failed: 'block', waiting: 'block', blocked: 'block',
  plan: 'request', input: 'request', spec: 'request', decision: 'decision', withdrawn: 'decision', note: 'note', canvas: 'idea',
} as const satisfies Record<WeeklyKind, ReportFact['kind']>;
type Fields = Pick<WeeklyFact, 'title' | 'project' | 'projectName' | 'task' | 'taskTitle' | 'item' | 'note' | 'progressSource'>;
type Add = (source: Fields | undefined, id: string, kind: WeeklyKind, at: string | null | undefined, detail: string,
  extra?: Partial<WeeklyFact>) => void;
const clampExcerpt = (text: string, limit = 1500) => text.length > limit ? text.slice(0, limit) + '…' : text;

function collectProjectFacts(snapshot: Snapshot, add: Add, until: number, zone: string) {
  const { project, collaboration: ledger } = snapshot;
  const projectFields = { project: project.id, projectName: project.name, title: project.name };
  function taskFields(taskId: string, item?: string): Fields | undefined {
    const task = snapshot.tasks[taskId];
    const workItem = item && snapshot.orchestrations?.[taskId]?.items[item];
    if (!task || (item && !workItem)) return;
    return { ...taskScope(snapshot,task), title: workItem ? workItem.title : task.title, item };
  }
  function keyFields(key?: string): Fields | undefined {
    if (!key) return;
    const bound = ledger?.tasks[key];
    return bound ? taskFields(bound.taskId, bound.workItemId) : taskFields(key);
  }

  const begins = new Set<string>();
  function recordStart(source: Fields | undefined, id: string, at?: string | null) {
    if (!source || !at || !Number.isFinite(Date.parse(at))) return;
    const key = JSON.stringify([source.task, source.item, dateInZone(Date.parse(at), zone)]);
    if (begins.has(key)) return;
    begins.add(key);
    add(source, id, 'started', at, '开始执行');
  }

  function recordRequirements(source: Fields | undefined, inputs: Snapshot['tasks'][string]['inputs']) {
    for (const input of inputs ?? []) {
      if (!input.text.trim() || input.autoReviewCheckpointId || input.blockedSessionId || input.resultReference) continue;
      add(source, 'requirement:' + source?.task + ':' + (source?.item ?? '') + ':' + input.id, 'input', input.at, input.text);
    }
  }

  // Old imports can reuse a progress ID in two independent tasks.
  const records = new Set<string>(), repeated = new Set<string>();
  for (const task of Object.values(snapshot.tasks)) for (const record of task.personalRecords??[]) {
    if (!isReportProgress(record)) continue;
    if (records.has(record.id)) repeated.add(record.id);
    records.add(record.id);
  }
  for (const task of Object.values(snapshot.tasks)) {
    if (task.id.startsWith('planning:')) continue;
    const source = taskFields(task.id);
    add(source, 'created:' + task.id, 'created', task.createdAt, '新建任务');
    recordStart(source, 'started:' + task.id, task.firstExecutionAt);
    if(task.manualClosure&&isDiscarded(task.manualClosure))add(source,'discard:'+task.id,'cancelled',task.manualClosure.at,'已废止，不计为完成'+(task.manualClosure.note?'。'+task.manualClosure.note:''),{discarded:true});
    else if (task.manualClosure) add(source, 'closed:' + task.id, 'closed', task.manualClosure.at, task.manualClosure.note || '手动结束任务，未验收', {manual: true});
    else if (task.completion) add(source, 'done:' + task.id, 'completed', task.completion.at, '任务已标记完成');
    recordRequirements(source, task.inputs);
    for (const note of task.personalRecords ?? []) {
      if (!isReportProgress(note)) continue;
      add(source, 'task-note:' + (repeated.has(note.id)?JSON.stringify([task.id,note.id]):note.id), 'progress', note.at, note.text, {
        progressSource: note.progressOrigin.kind, note: note.progressOrigin.noteId,
        ...(note.nextStep && {nextSteps: [note.nextStep]}),
      });
    }
    for (const item of Object.values(snapshot.orchestrations?.[task.id]?.items ?? {})) {
      const itemSource = taskFields(task.id, item.id);
      recordRequirements(itemSource, item.inputs);
    }
  }

  const resolve=planRoots(snapshot);
  for (const plan of snapshot.plans) {
    const parent=resolve(plan)??plan;
    const source = parent.taskId ? taskFields(parent.taskId, parent.workItemId)
      : { ...projectFields, title: plan.title };
    recordStart(source, 'plan-started:' + plan.id, plan.manualStartedAt);
  }
  for (const [key, cursor] of Object.entries(snapshot.timeline?.cursors ?? {})) {
    if (!key.startsWith('session:') || cursor.status !== 'failed') continue;
    const session = snapshot.sessions[key.slice('session:'.length)];
    if (!session?.runtime || session.runtime.purpose !== 'execution' || session.runtime.collaboration || session.status === 'failed') continue;
    add(taskFields(session.runtime.taskId, session.runtime.workItemId), 'source-failure:' + key + ':' + cursor.sequence,
      'failed', cursor.at, 'Agent 执行失败');
  }
  for (const session of Object.values(snapshot.sessions)) {
    const runtime = session.runtime;
    if (session.linkedAsHistory || !session.taskId || runtime && (runtime.purpose !== 'execution' || runtime.projectId !== project.id)) continue;
    const source = taskFields(session.taskId, runtime?.workItemId);
    recordStart(source, 'session-started:' + session.id, session.startedAt);
    if (session.status === 'failed' && !runtime?.collaboration) {
      const at = session.endedAt || session.lastActivity;
      add(source, 'session-failed:' + (runtime?.runId ?? session.id) + ':' + at, 'failed', at, session.failure || 'Agent 执行失败');
    }
    if (!runtime?.collaboration) addOpenRequest(session, source, add, until);
    for (const progress of runtime?.progressUpdates ?? []) {
      if (!progress.stage || progress.stage === '正在运行任务工具') continue;
      add(source, 'execution-progress:' + session.id + ':' + progress.id, 'progress', progress.at, progress.stage);
    }
  }
  if (!ledger) return;

  const artifacts = new Map(ledger.artifacts.map(row => [row.id, row]));
  const submissions = new Map(ledger.submissions.map(row => [row.id, row]));
  function deliveryFields(id: string, key: string) {
    const artifact = artifacts.get(id);
    if (!artifact || artifact.key !== key) return;
    return { title: artifact.title, version: artifact.version, output: artifact.outputId,
      delivery: JSON.stringify([project.id, key, artifact.artifactId]), body: artifact.body };
  }
  for (const submission of submissions.values()) {
    const result = deliveryFields(submission.artifactId, submission.key);
    if (!result) continue;
    const { body, ...extra } = result;
    add(keyFields(submission.key), 'submission:' + submission.id, 'submitted', submission.at,
      [clampExcerpt(body), ...submission.unresolved.map(item => '待解决 · ' + item)].filter(Boolean).join('\n'), extra);
  }
  for (const review of ledger.reviews) {
    const submission = submissions.get(review.submissionId);
    const result = submission?.key === review.key ? deliveryFields(submission.artifactId, review.key) : undefined;
    if (!result) continue;
    const { body, ...extra } = result;
    const kind = review.verdict === 'accepted' ? 'accepted' : review.reviewer === automaticRepairActor ? 'repair' : 'returned';
    const detail = [review.note, ...review.criteria.map(row => (row.passed ? '通过 · ' : '未通过 · ') + row.text)].filter(Boolean).join('\n');
    add(keyFields(review.key), 'review:' + review.id, kind, review.at, detail || weeklyFactLabels[kind], extra);
  }
  for (const point of ledger.checkpoints) {
    const completed = point.completed.join('\n');
    if (completed || point.note) add(keyFields(point.key), 'checkpoint:' + point.id, 'progress', point.at, [
      completed, point.note, ...point.remaining.map(row => '待完成 · ' + row),
    ].filter(Boolean).join('\n'));
  }

  const planning = new Map((snapshot.projectPlanning?.changes ?? []).map(row => [row.eventId, row]));
  for (const event of ledger.events) {
    const source = keyFields(event.taskKey);
    if (!source || source.task?.startsWith('planning:')) continue;
    const task=source.task?snapshot.tasks[source.task]:undefined;
    if(task && task.personalChecklist && event.type==='human_task_state'){
      if(event.detail==='done' && task.completion?.at!==event.at && task.manualClosure?.at!==event.at)add(source,'event:'+event.id,'completed',event.at,'已完成',{progressSource:'status'});
      if(event.detail==='paused')add(source,'event:'+event.id,'progress',event.at,'暂停推进',{progressSource:'status'});
    }
    if (event.type === 'task_reopened' && !source.item) add(source, 'event:' + event.id, 'reopened', event.at, event.detail);
    if ((event.type === 'task_cancelled' || event.type === 'cancel') && !source.item) add(source, 'event:' + event.id, 'cancelled', event.at, event.detail);
    if (event.type === 'task_ended' && !source.item && task?.manualClosure?.at!==event.at) add(source, 'event:' + event.id, 'closed', event.at, event.detail, {manual: true});
    if (event.type === 'human_task_state' && event.detail === 'running') recordStart(source, 'event:' + event.id, event.at);
    if ((event.type === 'human_task_state' || event.type === 'dependency_state_changed') && event.detail === 'blocked') {
      add(source, 'event:' + event.id, 'blocked', event.at, event.type === 'dependency_state_changed' ? '等待前置任务' : '任务被标记为受阻');
    }
    if (event.type !== 'project_planning_changed') continue;
    const change = planning.get(event.id);
    if (!change || (!change.previous?.milestone && !change.fields.milestone)) continue;
    const display = (value: typeof change.fields | undefined) => value
      ? [value.milestone ? '里程碑' : '普通任务', value.start && '开始 ' + value.start, value.end && '截止 ' + value.end].filter(Boolean).join(' · ')
      : '';
    const before = display(change.previous), after = display(change.fields);
    if (before !== after) add(source, 'event:' + event.id, 'plan', event.at, event.detail, { before, after });
  }

  const specs = [...ledger.specs].sort((a, b) => a.revision - b.revision);
  const previousSpec = new Map<string, typeof specs[number]>();
  for (const spec of specs) {
    const prior = previousSpec.get(spec.key);
    previousSpec.set(spec.key, spec);
    if (spec.revision <= 1) continue;
    const content = (row: typeof spec) => [row.goal, ...row.criteria].filter(Boolean).join('\n');
    const before = prior && content(prior), after = content(spec);
    if (before === after) continue;
    add(keyFields(spec.key), 'spec:' + spec.id, 'spec', spec.at,
      spec.reason, { before: before === undefined ? undefined : clampExcerpt(before), after: clampExcerpt(after), version: spec.revision });
  }
  for (const decision of ledger.decisions) {
    if (decision.source !== 'human') continue;
    add(decision.taskKey ? keyFields(decision.taskKey) : projectFields, 'decision:' + decision.id,
      decision.authority === 'withdrawn' ? 'withdrawn' : 'decision', decision.at, decision.text, { version: decision.revision });
  }
  for (const decision of ledger.sharedDecisions?.items ?? []) {
    const options = new Map(decision.options.map(row => [row.id, row.text]));
    for (const entry of decision.history) {
      const chosen = options.get(entry.optionId);
      if (!chosen) continue;
      add({ ...projectFields, title: decision.title }, 'shared-decision:' + decision.id + ':' + entry.revision,
        'decision', entry.at, [chosen, entry.reason].filter(Boolean).join('\n'), { version: entry.revision });
    }
  }
  for (const version of Object.values(ledger.goalPlans ?? {}).flat()) {
    const source = version.scope === 'project' ? projectFields : keyFields(version.taskId);
    if (version.scope === 'task' && !source) continue;
    const slots = version.slots.filter(row => !row.retired).map(row => row.title);
    add(source, 'goal-plan:' + version.id + ':' + version.version, 'plan', version.at,
      ['已采用方案 v' + version.version, ...slots.map(row => '计划交付 · ' + row)].join('\n'), { title: version.title, version: version.version });
  }

  const runStatusEvents = new Map<string, { id: string; at: string; status: CollaborationRunStatus }[]>();
  for (const event of ledger.events) {
    if (event.type !== 'run_status') continue;
    const match = /^(.+): (queued|running|waiting_input|waiting_permission|paused|succeeded|failed|cancelled|lost)(?:；|$)/.exec(event.detail);
    if (!match || ledger.runs[match[1]]?.key !== event.taskKey) continue;
    const entries = runStatusEvents.get(match[1]) ?? [];
    entries.push({ id: event.id, at: event.at, status: match[2] as CollaborationRunStatus });
    runStatusEvents.set(match[1], entries);
  }
  for (const run of Object.values(ledger.runs)) {
    if (run.purpose !== 'execution') continue;
    const session = run.sessionId ? snapshot.sessions[run.sessionId] : undefined;
    const source = keyFields(run.key);
    const events = runStatusEvents.get(run.id) ?? [];
    collectManagedWaits(run, events, source, add, until);
    if ((run.status === 'failed' || run.status === 'lost') && !events.some(row => row.status === run.status)) {
      add(source, 'run-failure:' + run.id, 'failed', run.lastHeartbeatAt, run.error || 'Agent 执行失败');
    }
    if (session && !events.some(row => row.status === 'waiting_input' || row.status === 'waiting_permission')) {
      addOpenRequest(session, source, add, until);
    }
  }
}

function addOpenRequest(session: Session, source: Fields | undefined, add: Add, until: number) {
  if (!session.runtime || !['waiting_reply', 'waiting_permission'].includes(session.status)) return;
  const runtime = session.runtime;
  const requests = runtime.requests ?? (runtime.request ? { [runtime.request.id]: runtime.request } : {});
  for (const request of Object.values(requests)) {
    const at = session.lastActivity;
    if (!(Date.parse(at) <= until)) continue;
    add(source, 'open-request:' + session.id + ':' + request.id, 'waiting', at, request.prompt, { ongoing: true });
  }
}

function collectManagedWaits(
  run: CollaborationRun,
  events: { id: string; at: string; status: CollaborationRunStatus }[],
  source: Fields | undefined,
  add: Add,
  until: number,
) {
  let previous: CollaborationRunStatus | undefined;
  let waiting: (typeof events)[number] | undefined;
  const isWaiting = (status: CollaborationRunStatus) => status === 'waiting_input' || status === 'waiting_permission';
  function finish(before: (typeof events)[number], after?: (typeof events)[number]) {
    const minutes = after && (Date.parse(after.at) - Date.parse(before.at)) / 60000;
    add(source, 'run-wait:' + run.id + ':' + before.id, 'waiting', after?.at ?? before.at,
      [before.status === 'waiting_permission' ? '等待权限确认' : '等待用户回复',
        '开始 · ' + before.at, after && '结束 · ' + after.at].filter(Boolean).join('\n'),
      { durationMinutes: minutes && minutes > 0 ? minutes : undefined, ongoing: !after });
  }
  for (const event of events) {
    if (!(Date.parse(event.at) <= until) || previous === event.status) continue;
    if (waiting && !isWaiting(event.status)) {
      finish(waiting, event);
      waiting = undefined;
    }
    if (isWaiting(event.status)) waiting ??= event;
    if (event.status === 'failed' || event.status === 'lost') {
      add(source, 'run-failure:' + run.id + ':' + event.id, 'failed', event.at,
        event.status === run.status && run.error || (event.status === 'lost' ? '执行连接已失去响应' : 'Agent 执行失败'));
    }
    previous = event.status;
  }
  if (waiting) finish(waiting);
}

export function weeklyWorkFacts(projects: Snapshot[], notes: KnowledgeNote[], archive: ActivityReview | undefined,
  start: string, end: string, zone: string): WeeklyFact[] {
  projects = projects.filter(s => !s.project.deletedAt).map(visibleWork);
  const facts = new Map<string, WeeklyFact>();
  const until = dayBounds(end, zone)[1] - 1;
  function add(source: Fields | undefined, sourceId: string, weeklyKind: WeeklyKind, at: string | null | undefined,
    detail: string, extra: Partial<WeeklyFact> = {}) {
    if (!source || !at) return;
    const ms = Date.parse(at);
    if (!Number.isFinite(ms)) return;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : dateInZone(ms, zone);
    if (date < start || date > end) return;
    const id = JSON.stringify([source.project ?? '', sourceId]);
    const text = (source.progressSource || extra.progressSource || weeklyKind==='outcome' || weeklyKind==='milestone') ? detail : clampExcerpt(detail, 2600);
    facts.set(id, { ...source, ...extra, id, date, at, weeklyKind, kind: reportKinds[weeklyKind], detail:text });
  }
  const legacy=legacyNoteSources(projects,notes);
  const from=dayBounds(start,zone)[0];
  for (const snapshot of projects) {
    collectProjectFacts(snapshot, add, until, zone);
    for(const reply of replyProgress(snapshot,legacy,from,until+1)){
      const task=snapshot.tasks[reply.task];
      add({...taskScope(snapshot,task),title:task.title},reply.id,'progress',reply.at,reply.text,{action:'reply',progressSource:'agent'});
    }
  }
  for (const {weeklyId,weeklyKind,id,at,detail,...source} of reportAgenda(projects,notes,legacy,start,end,zone)) {
    add(source,weeklyId,weeklyKind,at,detail);
  }
  for (const note of notes) {
    if (!reportableNote(note)) continue;
    const source = { title: note.title, note: note.id };
    const changes=weeklyNoteChanges(note, start, end, zone);
    const created=noteCreatedOn(note,start,end,zone);
    if (created && !changes.some(change=>dateInZone(Date.parse(change.at),zone)===created))
      add(source,'note:new:'+note.id,'note',note.createdAt,'新建笔记');
    for (const change of changes) {
      add(source, 'note:' + change.id, 'note', change.at, '', {
        before: clampExcerpt(change.before), after: clampExcerpt(change.after),
      });
    }
  }
  for (const day of Object.values(archive?.days ?? {})) {
    for (const row of day.rows) {
      const source = row.sources.length === 1 && row.sources[0];
      if (!source || source.module !== 'ideas' || !source.ref.startsWith('canvas:')) continue;
      add({ title: row.title, note: source.ref.slice('canvas:'.length) }, 'canvas:' + row.id, 'canvas', day.date, row.details.join('\n'));
    }
  }
  return [...facts.values()].sort((a, b) => b.date.localeCompare(a.date)
    || Date.parse(b.at ?? b.date) - Date.parse(a.at ?? a.date) || a.id.localeCompare(b.id));
}
