import { noteQueryOutcome } from './relayReply';
import type { DiscussionConclusion, IdeaPlan, Orchestration, PlanDoc, Snapshot, WorkItem, OutputAttachment, Session, TaskOutput } from "./types";
import { latestAttempt, summarize } from "./orchestration";
import { indexTaskChildren } from "./taskMap";
import { rootPlanOf } from "./ideaEngine";
import { taskView } from "./derive";
import { adoptedConclusionsAt } from "./discussion";
import { businessTasks } from './businessTasks';

export interface ResultRecord {
  id: string;
  title: string;
  text: string;
  at: string;
  origin?: "human" | "agent";
  outputId?: string;
  artifactId?: string;
  replyRoundId?: string;
  links?: { label: string; url: string }[];
  attachments?: OutputAttachment[];
  agentId?: string;
  attemptId?: string;
  sessionId?: string;
  itemId?: string;
}

export interface TaskMethod {
  plan: IdeaPlan | null;
  doc: PlanDoc | null;
  version: number | null;
  adopted: boolean;
  inherited: boolean;
  unavailableVersion: number | null;
  conclusions: DiscussionConclusion[];
}

export function methodFor(snap: Snapshot, taskId: string, item: WorkItem | null): TaskMethod {
  const root = rootPlanOf(snap, taskId);
  const local = Object.values(snap.ideaPlans ?? {}).find(plan => plan.taskId === taskId && plan.itemId === item?.id);
  const plan = item?.source ? snap.ideaPlans?.[item.source.planId] : local ?? root;
  if (item?.source && (!plan || plan.taskId !== taskId)) {
    return { plan: null, doc: null, version: item.source.version, adopted: false, inherited: false, unavailableVersion: item.source.version, conclusions: [] };
  }
  if (!plan) return { plan: null, doc: null, version: null, adopted: false, inherited: false, unavailableVersion: null, conclusions: [] };
  const version = item?.source?.version ?? plan.adopted?.version ?? plan.draftVersion;
  const adopted = plan.adopted?.version === version ? plan.adopted : null;
  let doc = adopted ? adopted.doc : !item?.source && plan.draftVersion === version ? plan.draft : null;
  const unavailableVersion = doc ? null : version;
  // Task method versions and editable draft versions are separate sequences.
  // Legacy snapshots without a mapping keep the method body, never a guessed summary.
  const sourceDraftVersion = adopted ? adopted.draftVersion ?? null : plan.draftVersion;
  const conclusions = !doc ? [] : adopted?.conclusionIds ? (plan.discussion?.conclusions ?? []).filter(conclusion => adopted.conclusionIds!.includes(conclusion.id)) : sourceDraftVersion == null ? [] : adoptedConclusionsAt(plan, sourceDraftVersion);
  if (doc && item?.source?.lineIds.length) {
    const lines = new Set(item.source.lineIds);
    doc = { sections: doc.sections.map(section => ({ ...section, lines: section.lines.filter(line => lines.has(line.id)) })).filter(section => section.lines.length) };
  }
  return { plan, doc, version, adopted: !!adopted, inherited: !!item && plan.itemId !== item.id, unavailableVersion, conclusions };
}

function indexWorkBranches(o: Orchestration) {
  const values = Object.values(o.items);
  const children = indexTaskChildren(values);
  const order = new Map(values.map((item, index) => [item, index]));
  return (itemId: string) => {
    const root = o.items[itemId];
    if (!root || root.id !== itemId) return [];
    const branch = new Set([root]);
    for (const item of branch) for (const child of children(item.id)) branch.add(child);
    // Reports with matching timestamps must keep their saved order.
    return [...branch].sort((a,b) => order.get(a)! - order.get(b)!);
  };
}

export function workBranch(o: Orchestration, itemId: string | null) {
  return itemId ? indexWorkBranches(o)(itemId) : Object.values(o.items);
}

/** Index only references. The readers never outlive one projection of one snapshot. */
function byTask<T extends {taskId: string | null}>(records: Record<string,T>) {
  let index: Map<string,T[]> | undefined;
  return (taskId:string) => {
    if (!index) {
      index = new Map();
      for (const entry of Object.values(records)) {
        if (!entry.taskId) continue;
        const rows = index.get(entry.taskId);
        if (rows) rows.push(entry);
        else index.set(entry.taskId, [entry]);
      }
    }
    return index.get(taskId) ?? [];
  };
}

export function createResultRecords(snap: Snapshot) {
  const outputs = byTask(snap.outputs ?? {});
  const sessions = byTask(snap.sessions);
  const branches = new Map<Orchestration, ReturnType<typeof indexWorkBranches>>();
  function itemsOf(tree: Orchestration, itemId: string | null) {
    if (!itemId) return Object.values(tree.items);
    let read = branches.get(tree);
    if (!read) {
      read = indexWorkBranches(tree);
      branches.set(tree, read);
    }
    return read(itemId);
  }
  function records(taskId: string, itemId: string | null) {
    const tree = snap.orchestrations?.[taskId];
    const items = tree ? itemsOf(tree, itemId) : [];
    const scope = new Set(itemId ? items.map(item => item.id) : []);
    return {
      items,
      completed: () => completedInBranch(snap, taskId, itemId, items, scope, outputs(taskId)),
      drafts: () => draftsInBranch(snap, taskId, itemId, scope, sessions(taskId)),
    };
  }
  return {records, sessions};
}

export function completedResults(snap: Snapshot, taskId: string, itemId: string | null) {
  return createResultRecords(snap).records(taskId, itemId).completed();
}

export function executionDrafts(snap: Snapshot, taskId: string, itemId: string | null) {
  return createResultRecords(snap).records(taskId, itemId).drafts();
}

/** Completed reports keep their exact attempt identity. Ongoing replies remain progress. */
function completedInBranch(snap: Snapshot, taskId: string, itemId: string | null, items: WorkItem[],
  scope: Set<string>, outputs: TaskOutput[]): ResultRecord[] {
  const orchestration = snap.orchestrations?.[taskId];
  let reports: ResultRecord[] = [];
  if (!snap.tasks[taskId]) return [];
  const manual: ResultRecord[] = outputs.filter(output => output.status === "published" && (!itemId || !!output.workItemId && scope.has(output.workItemId))).map(output => ({
    id: `output:${output.id}`, outputId: output.id, title: output.title, text: output.body, at: output.updatedAt,
    origin: output.origin, itemId: output.workItemId ?? undefined, links: output.links, attachments: output.attachments,
  }));
  if (orchestration) {
    reports = items.flatMap(item => {
      const attempt = latestAttempt(orchestration, item);
      const round = attempt?.rounds.at(-1);
      if (item.status !== "done" || !round || !attempt || attempt.status !== "done" || (attempt.sessionId && snap.sessions[attempt.sessionId]?.runtime?.collaboration)) return [];
      return [{ origin: "agent" as const, id: attempt.id, title: item.title, text: round.reply, at: round.at,
        agentId: orchestration.executors[attempt.executorId]?.agentId,
        attemptId: attempt.id, itemId: item.id, sessionId: attempt.sessionId }];
    });
  }
  if (itemId) return [...reports, ...manual];
  // A main task also owns the final coordinator report and merged external sessions.
  // Child sessions already represented by attempts must not appear twice; embedded
  // child calls may share the main session, whose final report remains independent.
  const childSessions = new Set(Object.values(orchestration?.attempts ?? {}).map(attempt => attempt.sessionId).filter(id => id && id !== orchestration?.mainSessionId));
  const sessions = [...new Set(snap.tasks[taskId]?.sessionIds ?? [])].flatMap(id => {
    if (childSessions.has(id) || snap.sessions[id]?.runtime?.relay || snap.sessions[id]?.runtime?.collaboration) return [];
    const session = snap.sessions[id];
    const round = session?.rounds.at(-1);
    if (!session || session.status !== "archived" || !round) return [];
    return [{ origin: "agent" as const, id: session.id, title: session.title, text: round.reply, at: round.at, agentId: session.agentId, sessionId: session.id }];
  });
  // Transfer snapshots stay in the old task's history; they are not counted as a second deliverable.
  return [...sessions, ...reports, ...manual];
}

/** Unreviewed public execution replies, scoped to the task tree. */
function draftsInBranch(snap: Snapshot, taskId: string, itemId: string | null, branch: Set<string>, sessions: Session[]): ResultRecord[] {
  const drafts: ResultRecord[] = [];
  for (const session of sessions) {
    const runtime = session.runtime;
    if (runtime?.relay || runtime?.purpose !== 'execution' || runtime.taskId !== taskId || runtime.projectId !== snap.project.id ||
        session.taskId !== taskId || session.linkedAsHistory ||
        (itemId && (!runtime.workItemId || !branch.has(runtime.workItemId)))) continue;
    const last = session.rounds.at(-1);
    if (!last) continue;
    const replied = new Set(Object.values(runtime.controlDeliveries ?? {}).flatMap(delivery =>
      delivery.resultRoundId && delivery.status !== 'failed' ? [delivery.resultRoundId] : [],
    ));
    const first = replied.size ? session.rounds.find(round => replied.has(round.id)) : undefined;
    const showLatest = (['waiting_reply', 'archived'].includes(session.status) ||
      session.status === 'paused' && runtime.stoppedConfirmed === true && runtime.finalReplyId === last.id) && !runtime.request;
    // A reply the user is revising must stay readable while its next turn is running.
    const addRound = (round: typeof last) => drafts.push({
      id: !first || first.id === round.id ? `draft:${session.id}` : 'turn:' + JSON.stringify([session.id, round.id]),
      replyRoundId: first ? round.id : undefined, title: session.title, text: round.reply, at: round.at,
      origin: 'agent', sessionId: session.id, agentId: session.agentId, itemId: runtime.workItemId,
    });
    if (first) for (const round of session.rounds) {
      if (replied.has(round.id) && (round !== last || !showLatest)) addRound(round);
    }
    if (!showLatest || !last.reply.trim()) continue;
    // Structured candidates are readable through the artifact, never as raw protocol JSON.
    const runId = runtime.collaboration?.runId;
    const submission = runId ? snap.collaboration?.submissions.slice().reverse().find(entry => entry.runId === runId) : undefined;
    const accepted = submission && snap.collaboration?.tasks[submission.key]?.acceptedArtifactId === submission.artifactId;
    if (accepted) continue;
    const artifact = submission && snap.collaboration?.artifacts.find(entry => entry.id === submission.artifactId);
    if (artifact && submission) {
      drafts.push({ id: first ? 'submission:' + artifact.id : `draft:${session.id}`, artifactId: artifact.id, title: artifact.title, text: artifact.body,
        at: submission.at, origin: 'agent', sessionId: session.id, agentId: session.agentId, itemId: runtime.workItemId });
    } else if (!submission && !/<quandeck[-_]/i.test(last.reply)) {
      addRound(last);
    }
  }
  return drafts.sort((a, b) => b.at.localeCompare(a.at));
}

export function taskOverviewRows(snap: Snapshot) {
  return businessTasks(snap).map(task => {
    const orchestration = snap.orchestrations?.[task.id];
    const summary = orchestration && Object.keys(orchestration.items).length ? summarize(snap, orchestration) : null;
    const query = noteQueryOutcome(snap,task.id);
    const status = task.completion || query?.confirmed ? "done" : query ? "waiting_reply" : summary?.overall.status ?? taskView(snap, task);
    return {
      task, status, query,
      running: status !== "done" && (summary ? summary.running > 0 : status === "running"),
      waiting: status !== "done" && (status === "review" || (summary ? summary.pending.length > 0 : ["waiting_reply", "waiting_permission"].includes(status))),
    };
  });
}

export function reportMarkdown(record: ResultRecord) {
  return [`# ${record.title}`, '', record.text, '', ...(record.links ?? []).map(link => `[${link.label || link.url}](${link.url})`), ...(record.attachments ?? []).map(file => `- 附件：${file.name}（${file.size} bytes）`), '', `${record.origin === 'human' ? '人工提交' : 'Agent 回报'} · ${record.at}`].join('\n');
}

export function resultComposition(records: ResultRecord[]) {
  return { total: records.length, human: records.filter(record => record.origin === 'human').length, agent: records.filter(record => record.origin !== 'human').length,
    text: records.filter(record => record.text.trim()).length, links: records.reduce((sum, record) => sum + (record.links?.length ?? 0), 0),
    files: records.reduce((sum, record) => sum + (record.attachments?.length ?? 0), 0) };
}

export function resultTime(at: string) {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(at)) return at;
  const date = new Date(at);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : at;
}
