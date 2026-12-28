import { visibleWork } from './projections/visibleWork';
import {isDiscarded} from './taskClosure';
import {associationScope,planRoots,taskForTodo,taskScope,replyProgress} from './projections/projectProgress';
import { dateInZone, dayBounds, nextDate } from './timeline';
import type { Snapshot, TaskActivityNote } from './types';
import { legacyNoteSources } from './noteTaskSource';
import { reportNoteEdits, type KnowledgeNote } from './knowledgeNotes';
import type { ActivityReview } from './activityReview';

export const reportDraftPrefix='quandeck.work-report-drafts.v1:';
export type ReportPeriod = 'day' | 'week' | 'month';
export type Kind = 'progress' | 'decision' | 'request' | 'submission' | 'accepted' | 'revision' | 'done' | 'block' | 'note' | 'idea';
export const kindLabels: Record<Kind, string> = {
  progress: '任务进展', decision: '我的判断', request: '我的要求', submission: '提交成果', accepted: '验收通过',
  revision: '退回修改', done: '任务完成', block: '执行受阻', note: '笔记修订', idea: '画布更新',
};
export type ReportFact = {
  id: string; date: string; title: string; detail: string; kind: Kind;
  project?: string; projectName?: string; task?: string; item?: string; note?: string;
  subproject?:string;subprojectName?:string;manual?:boolean;discarded?:boolean;privateMemo?:boolean;progressSource?:'home'|'note'|'project'|'schedule'|'todo'|'status'|'agent'|'reply';
  version?: number; output?: string; delivery?: string; goal?: string;
  at?: string; taskTitle?: string; todoId?: string; action?: 'created' | 'started' | 'reply' | 'waiting' | 'plan';
  nextSteps?: string[]; unresolved?: string[];
};
// Fail closed for old, untyped personal records as well as "记给自己".
export function isReportProgress(note: TaskActivityNote): note is TaskActivityNote & Required<Pick<TaskActivityNote, 'progressOrigin'>> {
  const origin = note.progressOrigin;
  return !!note.text?.trim() && !!origin && (origin.kind === 'home' || origin.kind === 'project' ||
    origin.kind === 'reply' || (origin.kind === 'note' && !!origin.noteId));
}

// The status is shared by the page, evidence drawer, archive and HTML exports.
export function reportFactLabel(row: ReportFact) {
  if (row.discarded) return '已废止';
  if (row.manual) return '手动结束';
  if (row.action === 'plan') return '下一步';
  if (row.action === 'reply') return '任务回复';
  if (row.action === 'waiting') return '等待回应';
  if (row.action === 'created') return '新建任务';
  if (row.action === 'started') return '启动执行';
  if (row.kind === 'done' && row.todoId) return '待办完成';
  return kindLabels[row.kind];
}

export function reportRange(date: string, period: ReportPeriod) {
  if (period === 'day') return { start: date, end: date };
  if (period === 'week') {
    const weekday = new Date(date + 'T12:00:00Z').getUTCDay();
    const start = nextDate(date, -(weekday + 6) % 7);
    return { start, end: nextDate(start, 6) };
  }
  const start = date.slice(0, 7) + '-01';
  const following = nextDate(nextDate(start, 31).slice(0, 7) + '-01', -1);
  return { start, end: following };
}

export function workReport(projects: Snapshot[], notes: KnowledgeNote[], archive: ActivityReview | undefined,
  start: string, end: string, zone: string, daily = false) {
  projects = projects.filter(s => !s.project.deletedAt).map(visibleWork);
  const facts = new Map<string, ReportFact>();
  const legacy = legacyNoteSources(projects, notes);
  const [from, until] = [dayBounds(start, zone)[0], dayBounds(end, zone)[1]];
  function localDay(at?: string) {
    const time = Date.parse(at ?? '');
    return Number.isFinite(time) ? dateInZone(time, zone) : '';
  }
  function add(fact: ReportFact, at?: string) {
    const date = at ? localDay(at) : fact.date;
    if (date && date >= start && date <= end) facts.set(fact.id, { ...fact, date, at });
  }
  for (const snapshot of projects) {
    const project = snapshot.project.id;
    const ledger = snapshot.collaboration;
    const taskByKey = (key: string) => {
      const record = ledger?.tasks[key];
      return record && snapshot.tasks[record.taskId] && !record.archived ? record : undefined;
    };
    function taskFact(key: string, id: string, at: string, kind: Kind, detail: string, extra: Partial<ReportFact> = {}) {
      const record = taskByKey(key);
      if (!record) return;
      const spec = ledger?.specs.filter(item => item.key === key && Date.parse(item.at) <= Date.parse(at))
        .sort((a, b) => b.revision - a.revision)[0];
      add({ id: project + ':' + id, date: '', kind, title: record.title, detail,
        ...taskScope(snapshot,snapshot.tasks[record.taskId]), item: record.workItemId, goal: spec?.goal, ...extra }, at);
    }
    for(const reply of replyProgress(snapshot,legacy,from,until)){
      const task=snapshot.tasks[reply.task];
      add({date:'',title:task.title,...taskScope(snapshot,task),goal:task.brief?.background,
        id:reply.id,kind:'progress',action:'reply',progressSource:'agent',detail:reply.text},reply.at);
    }
    for (const task of Object.values(snapshot.tasks)) {
      if (daily && task.id.startsWith('planning:')) continue;
      const source = { date: '', title: task.title,...taskScope(snapshot,task), goal: task.brief?.background };
      add({ ...source, id: project + ':created:' + task.id, kind: 'progress', detail: '新建任务', action: 'created' }, task.createdAt);
      add({ ...source, id: project + ':started:' + task.id, kind: 'progress', detail: '启动执行', action: 'started' }, task.firstExecutionAt);
      if (isDiscarded(task.manualClosure)) add({...source,id:project+':discard:'+task.id,kind:'progress',discarded:true,
        detail:'已废止，不计为完成'+(task.manualClosure?.note?'。'+task.manualClosure.note:'')},task.manualClosure?.at);
      else if (task.completion||task.manualClosure) add({ ...source, id: project + ':done:' + task.id, kind: 'done',
        ...(task.manualClosure&&{manual:true}),detail: task.manualClosure?.note || (task.manualClosure?'手动结束任务，未验收':'任务已标记完成') }, task.manualClosure?.at??task.completion?.at);
      for (const input of task.inputs ?? []) {
        if (input.autoReviewCheckpointId || input.blockedSessionId || input.resultReference) continue;
        if (input.text.trim()) add({ ...source, id: project + ':input:' + input.id, kind: 'request', detail: input.text }, input.at);
      }
      for (const note of task.personalRecords ?? []) {
        // “记给自己” shares the task's record store, but has no public progress origin.
        if (!isReportProgress(note)) continue;
        add({ ...source, id: project + ':record:' + task.id + ':' + note.id, kind: 'progress', detail: note.text,
          progressSource: note.progressOrigin.kind, note: note.progressOrigin.noteId,
          ...(note.nextStep && {nextSteps: [note.nextStep]}) }, note.at);
      }
      if (!daily) continue;
      for (const id of task.sessionIds) {
        const session = snapshot.sessions[id];
        if (!session || session.taskId !== task.id || session.linkedAsHistory) continue;
        const rt = session.runtime;
        if (rt?.purpose !== 'execution' || rt.projectId !== project || rt.taskId !== task.id) continue;
        if (session.status !== 'waiting_reply' && session.status !== 'waiting_permission') continue;
        for (const request of Object.values(rt.requests ?? (rt.request ? { [rt.request.id]: rt.request } : {}))) {
          add({ ...source, id: project + ':waiting:' + id + ':' + request.id, item: rt.workItemId,
            kind: 'block', action: 'waiting', detail: request.prompt }, session.lastActivity);
        }
      }
    }
    const resolve=planRoots(snapshot);
    for(const plan of snapshot.plans){
      const root=resolve(plan);
      if(!root?.taskId || root.taskId.startsWith('planning:'))continue;
      const task=snapshot.tasks[root.taskId];
      const source={date:'',title:task.title,...taskScope(snapshot,task),item:root.workItemId};
      for(const point of plan.progress??[])add({...source,id:project+':plan-progress:'+plan.id+':'+point.id,
        kind:'progress',progressSource:'schedule',detail:point.text,...(point.progressOrigin?.noteId&&{note:point.progressOrigin.noteId}),...(point.nextStep&&{nextSteps:[point.nextStep]})},point.at);
      if(plan.completedAt && plan.outcomeText?.trim())add({...source,id:project+':plan-finish:'+plan.id,
        kind:'progress',progressSource:'schedule',detail:plan.outcomeText},plan.completedAt);
    }
    if (!ledger) continue;
    for(const event of ledger.events){
      if(!event.taskKey)continue;
      const task=snapshot.tasks[ledger.tasks[event.taskKey]?.taskId];
      if(!task?.personalChecklist)continue;
      const status=event.type==='task_reopened'?'reopen':event.type==='human_task_state'?event.detail:'';
      const label=({running:'开始推进',paused:'暂停推进',blocked:'遇到阻碍',done:'已完成',reopen:'重新开启'} as Record<string,string>)[status];
      if(!label || (status==='done' && (task.completion?.at===event.at || task.manualClosure?.at===event.at)))continue;
      taskFact(event.taskKey,'state:'+event.id,event.at,status==='done'?'done':status==='blocked'?'block':'progress',label,{progressSource:'status'});
    }
    const artifacts = new Map(ledger.artifacts.map(item => [item.id, item]));
    const submissions = new Map(ledger.submissions.map(item => [item.id, item]));
    for (const point of ledger.checkpoints) {
      const detail = [...point.completed, point.note, ...point.remaining.map(item => '待完成 · ' + item)].filter(Boolean).join('\n');
      const planOnly = !point.completed.some(line => line.trim()) && !point.note?.trim();
      if (detail) taskFact(point.key, 'checkpoint:' + point.id, point.at, 'progress', detail,
        { nextSteps: point.remaining, ...(planOnly && {action:'plan'}) });
    }
    const decisions = new Map<string, typeof ledger.decisions[number]>();
    for (const decision of ledger.decisions) {
      if (!localDay(decision.at) || localDay(decision.at) > end) continue;
      const previous = decisions.get(decision.decisionId);
      if (!previous || previous.revision < decision.revision) decisions.set(decision.decisionId, decision);
    }
    for (const decision of decisions.values()) {
      if (decision.authority !== 'confirmed') continue;
      if (decision.taskKey) taskFact(decision.taskKey, 'decision:' + decision.id, decision.at, 'decision', decision.text);
      else add({ id: project + ':decision:' + decision.id, date: '', kind: 'decision', detail: decision.text,
        title: snapshot.project.name, project, projectName: snapshot.project.name }, decision.at);
    }
    for (const submission of submissions.values()) {
      const artifact = artifacts.get(submission.artifactId);
      if (!artifact || artifact.key !== submission.key) continue;
      taskFact(submission.key, 'submission:' + submission.id, submission.at, 'submission',
        [artifact.body.trim().slice(0, 1200), ...submission.unresolved.map(item => '待解决 · ' + item),
          ...submission.nextSteps.map(item => '下一步 · ' + item)].filter(Boolean).join('\n'),
        { title: artifact.title, version: artifact.version, output: artifact.outputId, nextSteps: submission.nextSteps, unresolved: submission.unresolved, delivery: submission.key + ':' + artifact.artifactId });
    }
    for (const review of ledger.reviews) {
      const submission = submissions.get(review.submissionId);
      const artifact = submission && artifacts.get(submission.artifactId);
      if (!artifact || submission?.key !== review.key || artifact.key !== review.key) continue;
      taskFact(review.key, 'review:' + review.id, review.at, review.verdict === 'accepted' ? 'accepted' : 'revision',
        [review.reviewer && '评审人 · ' + review.reviewer, review.note,
          ...review.criteria.map(item => (item.passed ? '通过 · ' : '未通过 · ') + item.text)].filter(Boolean).join('\n'),
        { title: artifact.title, version: artifact.version, output: artifact.outputId, delivery: review.key + ':' + artifact.artifactId });
    }
    for (const run of Object.values(ledger.runs)) {
      if (daily && run.purpose !== 'execution') continue;
      if ((run.status === 'paused' || run.status === 'failed' || run.status === 'lost') && run.error) {
        taskFact(run.key, 'run:' + run.id, run.lastHeartbeatAt, 'block', run.error);
      }
    }
  }
  const lookup=taskForTodo(projects,legacy,notes);
  for (const note of notes) {
    if (note.archivedAt || 'projectAnalysisChat' in note) continue;
    const source = { date: '', title: note.title, note: note.id };
    for (const [index, change] of reportNoteEdits(note).entries()) {
      const detail = (change.after || (change.before ? '删除了' + change.field + '内容' : '')).trim();
      if (detail) add({ ...source, id: 'note:' + note.id + ':' + change.at + ':' + index, kind: 'note', detail: detail.slice(0, 650) }, change.at);
    }
    for (const todo of note.todos ?? []) {
      const owner=lookup(note.id,todo.id)??(!todo.association?.taskId?associationScope(projects,todo.association):undefined);
      for (const point of todo.progress ?? []) add({ ...source,...owner,...(owner&&{progressSource:'todo' as const}), id: 'todo:' + note.id + ':' + point.id, title: todo.text, todoId: todo.id,
        kind: 'progress', detail: point.text,...(point.nextStep&&{nextSteps:[point.nextStep]}) }, point.at);
      if (todo.completedAt) add({ ...source,...owner, id: 'todo:' + note.id + ':' + todo.id, title: todo.text, todoId: todo.id, kind: 'done', detail: '日程待办已完成' }, todo.completedAt);
    }
  }
  for (const day of Object.values(archive?.days ?? {})) for (const row of day.rows) {
    // Archived mixed summaries may mention sources outside a feature. Only use canvas-only rows here.
    if (!row.sources.length || row.sources.some(source => source.module !== 'ideas')) continue;
    const note = row.sources[0].ref.startsWith('canvas:') ? row.sources[0].ref.slice('canvas:'.length) : undefined;
    add({ id: row.id, date: day.date, kind: 'idea', title: row.title, detail: row.details.join('\n'), note });
  }
  return [...facts.values()].sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'zh-CN'));
}
