import type { Snapshot } from '../types';

/** Only actual deletion hides history from the product. Archived work, rejected
 * deliveries and manual completion keep their existing, distinct semantics. */
export function deletedWork(s: Snapshot, taskId?: string | null, itemId?: string | null) {
  return !!taskId && (!!s.deletedTasks?.[taskId] || (!!itemId && !!s.deletedWorkItems?.[taskId + '::' + itemId]));
}

export function deletedKey(s: Snapshot, key?: string) {
  if (!key) return false;
  const row = s.collaboration?.tasks[key];
  return !!s.deletedWorkItems?.[key] || deletedWork(s, row?.taskId ?? key.split('::')[0]);
}

function keepValues<T>(rows: Record<string,T>, keep: (row:NoInfer<T>) => boolean) {
  return Object.fromEntries(Object.entries(rows).filter(([,row]) => keep(row)));
}

// The persistence and audit layers need complete immutable facts. Consumers of
// this read model must never save it in place of the original project snapshot.
const views = new WeakMap<Snapshot,Snapshot>();
export function visibleWork(s: Snapshot): Snapshot {
  const cached = views.get(s);
  if (cached) return cached;
  if (!s.deletedTasks && !s.deletedWorkItems) {
    // removePlan retains the timing record for audit, even on projects where
    // no task has ever been deleted. Do not replay its progress in reports.
    if (!s.plans?.some(plan => plan.cancelled)) return s;
    const active = {...s, plans:s.plans.filter(plan => !plan.cancelled)};
    views.set(s,active);
    views.set(active,active);
    return active;
  }
  const keep = (key?: string) => !deletedKey(s, key);
  const byKey = (v: {key?:string}) => keep(v.key);
  const byTask = (v: {taskId?:string | null; workItemId?:string | null}) => !deletedWork(s, v.taskId, v.workItemId);
  const sessions = keepValues(s.sessions, session =>
    !deletedWork(s, session.runtime?.taskId ?? session.taskId, session.runtime?.workItemId));
  const keepSession = (id: string) => !s.sessions[id] || !!sessions[id];
  const c = s.collaboration, planning = s.projectPlanning;
  // Resolve the latest revision before filtering so deleting an item's new
  // owner cannot bring an older, unrelated revision back into the project log.
  const logOwners = new Map(planning?.log?.map(row => [row.id,row.taskId]));
  const goalPlans = c?.goalPlans && Object.fromEntries(Object.entries(c.goalPlans).flatMap(([id,versions]) => {
    const current = versions.at(-1);
    if (current?.scope === 'task' && !byTask(current)) return [];
    return [[id,versions.map(version => ({
      ...version, tasks:version.tasks.filter(byKey), slots:version.slots.filter(row => keep(row.taskKey)),
      pendingTaskRevisions:version.pendingTaskRevisions?.filter(byKey),
    }))]];
  }));
  const orchestrations = s.orchestrations && keepValues(s.orchestrations,byTask);
  if (orchestrations && s.deletedWorkItems) {
    for (const [id,group] of Object.entries(orchestrations)) {
      const live = (item: string) => !deletedWork(s,group.taskId,item);
      orchestrations[id] = {
        ...group, itemOrder:group.itemOrder.filter(live),
        items:keepValues(group.items,item => live(item.id)),
        attempts:keepValues(group.attempts,attempt => live(attempt.workItemId)),
      };
    }
  }
  const view: Snapshot = {
    ...s, sessions,
    tasks: keepValues(s.tasks, t => !deletedWork(s, t.id)),
    plans: s.plans.filter(p => !p.cancelled && byTask(p)),
    journal: {...s.journal, blocks: s.journal.blocks.filter(block =>
      block.kind === 'task' ? byTask(block) : block.kind !== 'session' || keepSession(block.sessionId))},
    recent: s.recent.filter(row => keepSession(row.id)),
    ...(s.timeline && {timeline:{...s.timeline, intervals:s.timeline.intervals.filter(row => byTask(row) && keepSession(row.sessionId))}}),
    ...(orchestrations && {orchestrations}),
    ...(s.outputs && {outputs:keepValues(s.outputs,byTask)}),
    ...(s.ideaPlans && {ideaPlans:keepValues(s.ideaPlans, plan =>
      plan.scope === 'project' || !deletedWork(s,plan.taskId,plan.itemId))}),
    ...(planning && {projectPlanning:{
      ...planning, tasks:Object.fromEntries(Object.entries(planning.tasks).filter(([key])=>keep(key))),
      order:planning.order?.filter(keep), changes:planning.changes?.filter(byKey),
      log:planning.log?.filter(row => byTask(row) && !deletedWork(s,logOwners.get(row.id))),
      priorityAssessments:planning.priorityAssessments && Object.fromEntries(Object.entries(planning.priorityAssessments).filter(([key])=>keep(key))),
      scheduleAfter:planning.scheduleAfter && Object.fromEntries(Object.entries(planning.scheduleAfter).filter(([key,prior])=>keep(key)&&keep(prior))),
    }}),
    ...(c && {collaboration:{
      ...c, goalPlans, tasks:keepValues(c.tasks,byKey), runs:keepValues(c.runs,byKey),
      proposals:keepValues(c.proposals,row=>keep(row.taskKey)),
      externalActions:keepValues(c.externalActions,byKey),
      events:c.events.filter(event=>keep(event.taskKey)), specs:c.specs.filter(byKey),
      decisions:c.decisions.filter(decision=>keep(decision.taskKey)), artifacts:c.artifacts.filter(byKey),
      submissions:c.submissions.filter(byKey), reviews:c.reviews.filter(byKey),
      checkpoints:c.checkpoints.filter(byKey), handoffs:c.handoffs?.filter(byKey),
      handoffTransfers:c.handoffTransfers?.filter(row=>keep(row.sourceTaskKey)&&keep(row.targetTaskKey)),
      ledgerFields:c.ledgerFields?.filter(byKey), verifiedUses:c.verifiedUses?.filter(byKey),
      taskAnnotations:c.taskAnnotations?.filter(byKey), executionLinks:c.executionLinks?.filter(byTask),
      memoryNotes:c.memoryNotes?.filter(note=>keep(note.source.taskKey)),
      contextPackages:c.contextPackages.filter(byKey),
    }}),
  };
  views.set(s,view);
  views.set(view,view);
  return view;
}
