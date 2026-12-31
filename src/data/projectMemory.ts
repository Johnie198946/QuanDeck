import {masterRecord,coordinationLines} from './projections/masterRecord';
import { taskRequirementsReader, requirementSummary, criterionWithNotes } from './projections/taskRequirements';
import { deletedKey } from './projections/visibleWork';
import {agendaBrief,agendaSections,appointmentRows,appointmentSections} from './projections/projectAgendaMemory';
import {currentAppointments} from './projectTodoMemory';
import {needsSplitReview} from './splitReview';
import { projectWorkFacts, memoryExcerpt, type ProjectWorkFact } from './projectMemoryFacts';
import { projectProfile } from './projectUnderstanding';
import { currentChangeRequest, currentChangeRequestFor } from './deliveryReview';
import type { Snapshot } from './types';
import { deriveLedger, taskDependencyReady, type LedgerRow } from './collaboration';
import { hashText, stableContent } from './contentHash';
import { currentProjectSpec, projectSpecPin } from './specLineage';
import { pinTaskHandoff, renderTaskHandoff, type HandoffContent } from './taskHandoff';
import { isGeneratedDiscussionSummary, isGeneratedDiscussionSummaryDecision } from './discussionAuthority';
import { specAttachmentContext } from './specAttachments';
import { leafTaskRows } from './taskMap';
import { planFinished } from './timeline';

const list = (items: string[]) => items.length ? items.map(item => '- ' + item).join('\n') : '尚无记录';

/** Workflow guidance is derived from current facts, never recorded as an Agent's handoff. */
function stateNextSteps(snapshot: Snapshot, row: LedgerRow, stale: boolean, reviewNote?: string): string[] {
  if (snapshot.tasks[row.taskId]?.manualClosure) return [];
  if (row.status === 'cancelled') return ['本任务已取消，不安排继续执行。'];
  if (reviewNote) return ['按验收意见修改并重新提交：' + reviewNote];
  if (stale) return ['先核对已变化的要求或前置成果，更新交付后重新验收。'];
  if (row.legacyCompletion) return ['该完成状态来自历史导入；先补齐可核对的成果与验收记录。'];
  if (row.status === 'in_review') return ['按本任务验收条件核对已提交候选，并记录验收结果。'];
  if (row.status === 'blocked') {
    if (row.blockReason) return ['先处理已记录的阻塞：' + row.blockReason];
    const waiting = row.dependencies.filter(key => !taskDependencyReady(snapshot, row.key, key));
    return [waiting.length ? '等待前置任务满足交付条件：' + waiting.map(key => snapshot.collaboration?.tasks[key]?.title ?? key).join('、') : '先核对并解除当前任务的阻塞条件。'];
  }
  if (row.status === 'ready') return ['按已确认的职责与验收条件推进，完成后提交候选成果。'];
  if (row.status === 'running') return ['等待当前执行提交进展或候选成果，再按验收条件核对。'];
  if (row.status === 'paused') return ['任务当前暂停；确认继续后恢复本任务。'];
  if (row.status === 'failed') return ['先核对本任务失败原因，再安排继续。'];
  if (row.status === 'done') return ['本任务已记录完成，按后续依赖交接；没有新的执行要求。'];
  return ['先核对本任务职责与验收条件，再确定执行安排。'];
}

/** One project, one business-memory projection. Never spread raw records into this boundary. */
export function memoryTaskScope(snapshot: Snapshot, key: string): Set<string> {
  const scope = new Set<string>();
  const task = snapshot.collaboration?.tasks[key];
  if (!task) return scope;
  scope.add(key); scope.add(task.taskId);
  let itemId = task.workItemId;
  const items = snapshot.orchestrations?.[task.taskId]?.items;
  const seen = new Set<string>();
  while (itemId && items?.[itemId] && !seen.has(itemId)) {
    seen.add(itemId);
    const parent = items[itemId].parentTaskId;
    if (!parent || parent === task.taskId) break;
    const parentId = parent.startsWith(task.taskId + '::') ? parent.slice(task.taskId.length + 2) : parent;
    const parentKey = task.taskId + '::' + parentId;
    if (!snapshot.collaboration?.tasks[parentKey]) break;
    scope.add(parentKey); itemId = parentId;
  }
  return scope;
}

export function confirmedConstraints(snapshot: Snapshot, scopes?: Set<string>) {
  const c = snapshot.collaboration;
  const latest = new Map<string, NonNullable<typeof c>['decisions'][number]>();
  for (const decision of c?.decisions ?? []) latest.set(decision.decisionId, decision);
  return [...latest.values()].filter(decision => !deletedKey(snapshot,decision.taskKey) && decision.authority === 'confirmed' && !isGeneratedDiscussionSummaryDecision(snapshot, decision) && (!scopes || !decision.taskKey || scopes.has(decision.taskKey)))
    .map(decision => ({ id: decision.id, revision: decision.revision, scope: decision.taskKey ?? 'project', kind: decision.kind, text: decision.text }));
}

export function buildProjectMemory(snapshot: Snapshot, ledger: LedgerRow[] = deriveLedger(snapshot), options: { compact?: boolean; scopes?: Set<string>; facts?:Map<string,ProjectWorkFact> } = {}) {
  const c = snapshot.collaboration;
  const constraints = confirmedConstraints(snapshot, options.scopes);
  const profile=projectProfile(snapshot);
  const normative = currentProjectSpec(snapshot);
  const directions = options.compact ? [] : Object.values(snapshot.ideaPlans ?? {}).filter(plan => plan.scope === 'project' && plan.adopted).map(plan => ({
    id: plan.id, version: plan.adopted!.version,
    sections: plan.adopted!.doc.sections.filter(section=>!(section.id==='s-goal' &&
      (profile.source==='selection'||profile.revision>0) && section.lines.every(line=>line.id===plan.id+'-goal'))).map(section => ({ title: section.title,
      lines: section.lines.filter(line => !isGeneratedDiscussionSummary(plan, line.id, line.text)).map(line => ({ id: line.id, text: line.text, state: line.state })),
    })).filter(section => section.lines.length),
  }));
  const submissions = new Map(c?.submissions.map(item => [item.id, item]));
  const reviews = new Map(c?.reviews.map(item => [item.submissionId, item]));
  const liveRows = ledger.filter(row => !deletedKey(snapshot,row.key) && !row.archived && !row.key.startsWith('planning:') && !needsSplitReview(snapshot,snapshot.tasks[row.taskId]));
  const leaves = new Set(leafTaskRows(snapshot, liveRows).map(row => row.key));
  const work=options.facts??projectWorkFacts(snapshot,liveRows);
  const requirements=taskRequirementsReader(snapshot);
  const entries = liveRows.sort((a,b) => a.key.localeCompare(b.key)).map(row => {
    const record=work.get(row.key)!;
    const requested=requirements(row.taskId,row.workItemId);
    const memory = row.handoff;
    const closure = snapshot.tasks[row.taskId]?.manualClosure;
    const review = row.latestSubmissionId ? currentChangeRequest(row, submissions.get(row.latestSubmissionId), reviews.get(row.latestSubmissionId)) : undefined;
    const valid = memory && !memory.stale && !row.requiresRevalidation && memory.current;
    const summary = memory?.record.content.summary ?? record.reply?.excerpt ??
      (record.latest ? memoryExcerpt(record.latest.text) : record.checkpoint?.note) ?? '尚未提交任务总结与交接';
    const handoff: HandoffContent | undefined = valid ? {
      summary: summary.slice(0, 500), completed: [...memory.record.content.completed], decisions: [...memory.record.content.decisions],
      remaining: [...memory.record.content.remaining], nextSteps: [...memory.record.content.nextSteps],
    } : undefined;
    const stale = record.stale;
    // A submission's proposed next steps are historical after completion/cancellation.
    // Keep the original handoff intact; current actions come from current ledger facts.
    const recordedNextSteps = review || record.settled || row.status==='in_review' ? [] : handoff?.nextSteps ?? [];
    const next = record.nextStep ? [record.nextStep] :
      record.state==='reply_pending' ? ['核对本轮回复，确认或继续追问。'] :
      record.state==='query_complete' ? [] :
      record.state==='reply_confirmed' ? ['本轮回复已确认，核对任务还有哪些交付要求。'] :
      record.state==='updated' ? [] : stateNextSteps(snapshot, row, stale, review?.note);
    return {
      key: row.key, title: row.title, owner: row.owner, status: row.status,
      state:record.state, label:record.label, subproject:record.subproject, reply:record.reply,
      settled:record.settled, accepted:record.accepted,
      ...(record.latest && {latestProgress:{...record.latest,text:memoryExcerpt(record.latest.text)}}),
      ...(requested&&requirementSummary(requested)&&{requirements:requested}),
      goal: row.spec.goal, criteria: [...row.spec.criteria], specId: row.spec.id, specRevision: row.specRevision,
      dependencies: [...row.dependencies],
      ...(closure ? {manualClosure: closure} : {}),
      summary: valid ? summary.slice(0, 500) : memory ? '已有交接来源失效，需重新核对；不能作为当前结论' : summary,
      summaryTruncated: !!valid && summary.length > 500, summaryTotalChars: summary.length,
      contentOrigin: memory?.record.contentOrigin,
      ...(memory ? { handoff: pinTaskHandoff(memory) } : {}),
      ...(handoff ? { content: handoff } : {}), stale,
      nextSteps: recordedNextSteps.length ? recordedNextSteps : next,
      nextStepsSource: recordedNextSteps.length ? 'handoff' as const : record.nextStep ? 'progress' as const : 'current-state' as const,
      ...(!closure && row.blockReason ? { blocker: row.blockReason } : {}),
      successors: (memory?.successors ?? []).map(item => ({ key: item.key, title: item.title, status: item.status })),
      legacyCompletion: !!row.legacyCompletion,
    };
  });
  const facts = {
    schema: 'quandeck.project-memory.v1' as const,
    project: { id: snapshot.project.id, name: snapshot.project.name, ...profile },
    projectSpec: normative ? { ...projectSpecPin(snapshot)!, sections: options.compact ? [] : normative.sections.map(section => ({ title: section.title, body: section.body + specAttachmentContext(section.attachmentSources) })), sources: normative.sourcePins.map(pin => ({ artifactId: pin.artifactId, hash: pin.artifactHash })) } : undefined,
    directions, directionsOmitted: !!options.compact, constraints, entries,
    progress: {
      leafCount: leaves.size,
      running: entries.filter(row => row.status === 'running').map(row => row.key),
      review: entries.filter(row => row.status === 'in_review').map(row => row.key),
      blocked: entries.filter(row => row.status !== 'cancelled' && (row.status === 'blocked' || row.stale || row.legacyCompletion)).map(row => row.key),
      ready: entries.filter(row => row.state === 'ready' && !row.stale).map(row => row.key),
      completed: entries.filter(row => leaves.has(row.key) && (row.status === 'done' || row.state==='query_complete') && !row.stale && !row.legacyCompletion).map(row => row.key),
    },
  };
  // Audit sequence is provenance only; ordinary heartbeat/usage events do not change memory identity.
  return { ...facts, sourceSequence: c?.sequence ?? 0, hash: hashText(stableContent(facts)) };
}
export type ProjectMemory = ReturnType<typeof buildProjectMemory>;

/** Human lookup intentionally includes archived tasks, unlike the execution packet. */
export function renderTaskMemoryDetail(snapshot: Snapshot, key: string): string {
  const [row] = deriveLedger(snapshot, [key]);
  const dispatch=masterRecord(snapshot,snapshot.tasks[key]);
  if (!row) return '没有找到这项任务。';
  const fact=projectWorkFacts(snapshot,[row]).get(row.key)!;
  const current=taskRequirementsReader(snapshot)(row.taskId,row.workItemId);
  const criteria=current?.criteria.length?current.criteria.map(c=>criterionWithNotes(c,current.criterionNotes)):row.spec.criteria;
  const stale = fact.stale;
  const reply=fact.reply && snapshot.sessions[fact.reply.sessionId]?.rounds.find(r=>r.id===fact.reply!.roundId);
  const action=fact.nextStep || (fact.state==='reply_pending' ? '核对这轮回复或继续追问。' :
    fact.state==='reply_confirmed' ? '核对剩余交付要求。' :
    fact.state==='updated' ? '' : stateNextSteps(snapshot,row,stale,currentChangeRequestFor(snapshot,row.key)?.note).join('。'));
  return [
    '## ' + row.title,
    [fact.subproject?.name, fact.label, row.legacyCompletion && '历史导入，未重新验收'].filter(Boolean).join(' · '),
    ...(snapshot.tasks[row.taskId]?.manualClosure?.note ? ['结束说明：' + snapshot.tasks[row.taskId].manualClosure!.note] : []),
    '职责：' + row.spec.goal,
    ...(current?.background?['任务背景：'+current.background]:[]),
    ...(current?.deliverable?['预期成果：'+current.deliverable]:[]),
    ...(criteria.length ? ['验收标准：\n' + list(criteria)] : []),
    ...(current?.plan?['验收方案：'+current.plan]:[]),
    ...(row.dependencies.length ? ['前置任务：' + row.dependencies.map(id => snapshot.collaboration?.tasks[id]?.title ?? id).join('、')] : []),
    '要求来源：' + row.spec.id + ' · v' + row.specRevision,
    ...(dispatch ? ['### 调度与评估',...coordinationLines(snapshot,dispatch)] : []),
    ...(reply ? ['### 公开回复 · '+(fact.reply!.confirmed?'已确认':'待确认'), reply.reply] : []),
    ...fact.updates.map(entry=>'### 工作进展 · '+entry.at+'\n\n'+entry.text+(entry.nextStep?'\n\n下一步  '+entry.nextStep:'')),
    ...(fact.checkpoint?.note?['### 执行记录',fact.checkpoint.note]:[]),
    ...(row.handoff ? [(row.archived || stale || row.status === 'done' ? '提交时的交接记录：\n\n' : '') + renderTaskHandoff(row.handoff)] :
      reply || fact.latest || fact.checkpoint ? [] : ['尚未提交总结与交接。']),
    ...(!fact.settled && action && (!row.handoff || stale || fact.returned || row.status === 'in_review') ? ['当前下一步：' + action] : []),
  ].join('\n\n');
}

/** The task packet carries only its own and explicitly required handoffs. No project-wide body. */
export function buildScopedProjectMemory(snapshot: Snapshot, keys: string[]): ProjectMemory {
  const scopes = new Set<string>();
  for (const key of keys) for (const scope of memoryTaskScope(snapshot, key)) scopes.add(scope);
  return buildProjectMemory(snapshot, deriveLedger(snapshot, keys), { compact: true, scopes });
}

const briefText = (value: string, max = 240) => value.length <= max ? value : value.slice(0, max) + '…（节选，完整内容按来源查看）';
const actionRank: Record<string, number> = { blocked: 0, in_review: 1, running: 2, ready: 3, failed: 4, paused: 5, draft: 6, done: 7, cancelled: 8 };
const needsMemoryReview = (row: LedgerRow) => !!(row.requiresRevalidation || row.legacyCompletion || row.handoff?.stale);

function briefSchedule(snapshot: Snapshot, rows: LedgerRow[]) {
  const dates = new Map<string, { sort: string; label: string }>();
  function add(key: string, sort: string, label: string) {
    const previous = dates.get(key);
    if (!previous || sort < previous.sort) dates.set(key, { sort, label });
  }
  for (const row of rows) {
    const due = !row.workItemId && snapshot.tasks[row.taskId]?.due;
    if (due) add(row.key, due.date + 'T' + (due.time ?? '23:59'), '截止 ' + due.rawText);
  }
  for (const plan of snapshot.plans) {
    const day = plan.date ?? snapshot.date;
    if (!plan.taskId || plan.cancelled || day < snapshot.date || planFinished(plan, snapshot)) continue;
    const key = plan.workItemId ? plan.taskId + '::' + plan.workItemId : plan.taskId;
    add(key, day + 'T' + plan.start, '已安排 ' + day + ' ' + plan.start);
  }
  return dates;
}

/** Human entrypoint is bounded. Complete requirements are read separately before execution. */
export function buildProjectBrief(snapshot: Snapshot, ledger = deriveLedger(snapshot)) {
  const rows = ledger.filter(row => !deletedKey(snapshot,row.key) && !row.archived && !row.key.startsWith('planning:') && !needsSplitReview(snapshot,snapshot.tasks[row.taskId]));
  const work=projectWorkFacts(snapshot,rows);
  const actionable = rows.filter(row => !work.get(row.key)?.settled);
  const dates = briefSchedule(snapshot, actionable);
  const selected = actionable.sort((a,b) => Number(needsMemoryReview(b)) - Number(needsMemoryReview(a))
    || (actionRank[a.status] ?? 9) - (actionRank[b.status] ?? 9)
    || (dates.get(a.key)?.sort ?? '9999-99-99').localeCompare(dates.get(b.key)?.sort ?? '9999-99-99')
    || a.key.localeCompare(b.key)).slice(0, 8);
  const order = new Map(selected.map((row, index) => [row.key, index]));
  const memory = buildProjectMemory(snapshot, selected, { compact: true, scopes: new Set(), facts:work });
  const leaves = leafTaskRows(snapshot, rows);
  const counts = { total: rows.length, leafCount: leaves.length, completed: leaves.filter(row => (row.status === 'done' || work.get(row.key)?.state==='query_complete') && !needsMemoryReview(row)).length,
    running: rows.filter(row => row.status === 'running').length, review: rows.filter(row => row.status === 'in_review').length, blocked: rows.filter(row => row.status !== 'cancelled' && (row.status === 'blocked' || needsMemoryReview(row))).length };
  const agendaProgress=agendaBrief(snapshot);
  const appointments=appointmentRows(currentAppointments(snapshot),agendaProgress,snapshot.projectPlanning?.subprojects,snapshot.project.timeZone);
  const facts = { ...memory, project: { ...memory.project, goal:briefText(memory.project.goal,800), background: briefText(memory.project.background, 800) },
    agendaProgress,appointments,
    constraints: memory.constraints.slice(0, 8).map(item => ({ ...item, text: briefText(item.text) })),
    entries: memory.entries.sort((a,b) => order.get(a.key)! - order.get(b.key)!).map(({requirements,...row}) => ({ ...row, schedule: dates.get(row.key)?.label, goal: briefText(row.goal), criteria: [],
      content: undefined, nextSteps: row.nextSteps.slice(0, 2).map(step => briefText(step)), summary: briefText(row.summary),
      dependencies: [], successors: [], blocker: row.blocker ? briefText(row.blocker) : undefined })),
    coverage: { taskTotal: rows.length, taskIncluded: selected.length, omittedTasks: Math.max(0, rows.length - selected.length), actionableTotal: actionable.length, constraintTotal: memory.constraints.length }, counts };
  const { hash: _hash, sourceSequence: _sequence, ...content } = facts;
  return { ...facts, hash: hashText(stableContent(content)) };
}

export function renderProjectBriefDocument(memory: ReturnType<typeof buildProjectBrief>): string {
  return [
    '# ' + memory.project.name + ' · 项目记忆',
    '这是当前项目简报。完整要求、规范与交接按来源查看；候选不代表已验收。',
    '## 项目目标\n' + (memory.project.goal || '待补充'),
    ...(memory.project.background ? ['## 项目背景\n'+memory.project.background] : []),
    ...(memory.project.reference ? ['## 创建时的笔记选段（仅作参考）\n'+memory.project.reference] : []),
    '## 已经确定什么\n' + list(memory.constraints.map(item => `${item.text}（${item.kind} · v${item.revision} · 来源 ${item.id}）`)),
    '## 当前规范\n' + (memory.projectSpec ? `已发布 v${memory.projectSpec.version}；完整正文见项目成果地图中的规范。来源 ${memory.projectSpec.versionId}。` : '尚未发布项目规范，不能把候选当作正式要求。'),
    `## 现在到哪\n末级任务已完成：${memory.counts.completed}/${memory.counts.leafCount}\n进行中 ${memory.counts.running} · 待验收 ${memory.counts.review} · 阻塞/需复核 ${memory.counts.blocked}`,
    ...appointmentSections(memory.appointments),
    ...agendaSections(memory.agendaProgress),
    '## 接下来做什么',
    ...(memory.entries.length ? memory.entries.map(row => `### ${row.title}\n${row.label}${row.stale ? ' · 需复核' : ''} · 负责人：${row.owner}${row.schedule ? ' · ' + row.schedule : ''}\n${row.summary}\n${row.handoff ? `交付：${row.handoff.reviewStatus === 'accepted' ? '已验收' : row.handoff.reviewStatus === 'needs_changes' ? '待修改' : '候选，尚未验收'}${row.contentOrigin === 'derived' ? '；摘要来自正文节选，交接仍需核对' : ''}\n` : ''}${list(row.nextSteps)}\n来源：任务 ${row.key}${row.handoff ? ' · 交接 ' + row.handoff.id : ' · 当前任务状态'}`) : [memory.coverage.taskTotal ? '当前没有待推进任务。可查看成果或记录复盘；历史交接保留在“任务台账”中。' : '尚无任务。可以直接添加下一步行动，无需先与 Agent 聊天。']),
    '## 去哪里查\n在“协作黑板”查看当前分工，在“任务台账”查看任务来源和交接记录。完整要求见“方向与规范”，交付结果见成果地图。',
    `简报列出 ${memory.coverage.taskIncluded}/${memory.coverage.actionableTotal} 项待推进或需核对任务，${Math.min(8, memory.coverage.constraintTotal)}/${memory.coverage.constraintTotal} 条项目条件；全部 ${memory.coverage.taskTotal} 项任务的完整交接可按需查阅。`,
  ].join('\n\n');
}

export function renderProjectMemory(snapshot: Snapshot): string {
  return renderProjectBriefDocument(buildProjectBrief(snapshot));
}
