import { visibleWork } from './visibleWork';
import {linkedTasks} from './taskLinks';
import {statusLookup,taskStages as boardStates,type TaskStage as BoardState,type ProjectTaskStatuses} from './taskStatus';
import {closureLabel} from '../taskClosure';
import {taskScope} from './projectProgress';
import {publishedMaterials} from './publishedMaterial';
import { taskDisplayTitle } from '../taskDisplayTitle';
import { createDeliveryReader } from '../deliveryPresentation';
import { taskDependencyReady, taskKey } from '../collaboration';
import type { KnowledgeNote } from '../knowledgeNotes';
import { compareProductAttention, type ProductAttention } from '../productAttention';
import type { NoteSourceRef } from '../noteTaskSource';
import { planningTask, type TaskPriority } from '../projectPlanning';
import { flattenOverview } from '../overviewTree';
import { resultExcerpt, type PresentedResult } from '../resultPresentation';
import type { ScheduleProgress } from '../scheduleProgress';
import { dateInZone, planFinished } from '../timeline';
import { carriedScheduleAt, scheduleEntries, type AgendaEntry } from '../agendaSchedule';
import type { Snapshot } from '../types';
import { projectRegister, type ProjectRegisterNode } from './projectRegister';

export {boardStates};
type BoardOwner = 'me' | 'agent' | 'unassigned';

interface BoardSource {
  id?: string; at: string; title: string; text: string; noteId?: string; todoId?: string; lineIndex?: number; selection?: NoteSourceRef['selection'];
}
export interface BoardResult {
  id: string; itemId?: string; title: string; at: string; text: string; status: string; ai: boolean;
  currentSubmission?: boolean;
  materialPins?:Record<string,import('../outputFiles').PublishedAttachmentPreview>; outputId?:string; attachments?: import('../types').OutputAttachment[]; links?:{label:string;url:string}[];
}
export interface BoardCard {
  key: string; projectId?: string; taskId?: string; planId?: string; todoId?: string; noteId?: string;
  project: string; subproject?:string; title: string; state: BoardState; owners: BoardOwner[]; ownerName: string; agentIds?:string[];
  queryLabel?: '回复待确认' | '已完成';
  parallelReceipts?:boolean[];
  parallelPhase?:string;
  at: string; due?: string; priority?: TaskPriority; reason?: string; progress: ScheduleProgress[];
  schedule?: AgendaEntry[];
  noteResult?: { at:string; text:string };
  attention?: ProductAttention;
  attentionOwner?: BoardOwner;
  sources: BoardSource[]; results: BoardResult[];
  steps: {id: string; title: string; state: string; bucket?: BoardState; owner?: string; priority?: TaskPriority}[];
}

export const boardLanes = (Object.keys(boardStates) as BoardState[]).map(state => [state,boardStates[state]] as const);

export function boardCardStatus(card: BoardCard) {
  if (card.state==='done' && card.reason==='已废止') return card.reason;
  return boardStates[card.state];
}

/** A reply, a submission and an authorization request can all need the
 * user's attention. Never route an action using the shared badge text. */
export function reviewReason(card:BoardCard) {
  if (card.state!=='review') return;
  if (card.attention) return ['question','permission','decision','review'].includes(card.attention.kind) ? card.attention.label : undefined;
  if (card.queryLabel==='回复待确认'||card.reason==='回复待确认'||card.reason==='结果已生成') return '回复待确认';
  return card.reason;
}

export function reviewAction(card:BoardCard) {
  const reason=reviewReason(card);
  if (!reason) return;
  if (card.attention?.kind==='permission'||reason==='等我授权') return '查看请求';
  if (card.attention?.kind==='question'||reason==='等我回复') return '查看问题';
  if (card.attention?.kind==='decision') return '查看方案';
  return reason==='回复待确认'?'查看回复':'查看成果';
}

export function needsHandoff(card: BoardCard) {
  return card.state === 'blocked' || card.state === 'review';
}

interface BoardSignal {
  state: BoardState;
  parallelReceipts?:boolean[];
  parallelPhase?:string;
  reason?: string;
  attention?: ProductAttention;
}
function executionLane(snapshot: Snapshot, node: ProjectRegisterNode, view?:ReturnType<ProjectTaskStatuses['get']>): BoardSignal {
  const relay=view?.state.root.relay;
  const closure = node.taskId && snapshot.tasks[node.taskId]?.manualClosure;
  if (closure) return {state:'done',reason:closureLabel(closure)};
  if (node.query) return {state:node.query.confirmed ? 'done' : 'review',reason:node.query.label};
  const attention = node.attention;
  const record = snapshot.collaboration?.tasks[taskKey(node.taskId!, node.itemId)];
  if (node.workBucket === 'done' && !record?.requiresRevalidation) return {state:'done'};
  const team=node.taskId && !node.itemId && snapshot.tasks[node.taskId]?.parallel;
  if(team && !team.merge && node.taskId){
    if(attention?.kind==='permission'||attention?.kind==='question')
      return {state:'review',reason:attention.label,attention};
    if(relay)return {state:relay.state==='parallel_blocked'?'blocked':'running',reason:relay.label,parallelReceipts:relay.receipts,parallelPhase:relay.phase};
  }
  if (attention && ['question','permission','decision','review'].includes(attention.kind))
    return {state:'review', reason:attention.label, attention};
  // An active run may need input after a return, even without a live session.
  if (view?.stage==='review' && (attention?.returned || relay?.state==='reply_pending'))
    return {state:'review',reason:view.state.root.label};
  if (attention?.kind==='partial'||attention?.kind==='blocked')
    return {state:'blocked', reason:attention.label, attention};
  if (node.automaticReview) return {state:'running',reason:node.state};
  if (node.receiptRepair) return {state:node.receiptRepair.state==='needs_help'?'blocked':'running',reason:node.state};
  if (node.awaitingReview || record?.status === 'in_review') return {state:'review',reason:'待验收'};
  if (record?.blockReason) return {state:'blocked',reason:record.blockReason};
  const unmet = record?.dependencies?.find(id => !taskDependencyReady(snapshot,record.key,id));
  if (unmet) {
    const prerequisite = snapshot.collaboration?.tasks[unmet]?.title;
    return {state:'blocked',reason:prerequisite ? '等待 '+prerequisite : '等待前置任务'};
  }
  if(view && view.stage!=='pending') {
    const detail=view.state.root.label;
    return {state:view.stage,reason:detail==='待推进'?attention?.label:detail,attention:view.stage==='review'?undefined:attention};
  }
  if (node.workBucket === 'attention' || record?.status === 'blocked' || node.waitingForPeer)
    return {state:'blocked',reason:node.waitingForPeer ? '等待任务分工' : '执行受阻'};
  const running = node.workBucket === 'running' || record?.status === 'running' || attention?.kind === 'stalled';
  return {state:running ? 'running' : 'pending',reason:attention?.label,attention};
}

const noteKey = (noteId: string, todoId: string) => JSON.stringify([noteId, todoId]);
export function boardResults(snapshot: Snapshot) {
  snapshot = visibleWork(snapshot);
  const reader = createDeliveryReader(snapshot);
  const deliveries = reader.view({}, true);
  const grouped = new Map<string, BoardResult[]>();
  const slotted = new Set<string>();
  const ledger = snapshot.collaboration;
  const submissions = new Map(ledger?.submissions.map(row => [row.id, row]));
  const artifacts = new Map(ledger?.artifacts.map(row => [row.id, row]));
  const add = (taskId: string, id: string, entry: PresentedResult, slotArtifactId?: string) => {
    const record = entry.record;
    const entries = grouped.get(taskId) ?? [];
    const scope = taskKey(taskId, record.itemId);
    const submission = submissions.get(ledger?.tasks[scope]?.latestSubmissionId ?? '');
    const current = submission?.key === scope ? artifacts.get(submission.artifactId) : undefined;
    const currentSubmission = !!current && current.key === scope && (slotArtifactId !== undefined ?
      current.id === slotArtifactId : !!current.outputId && current.outputId === record.outputId && current.body === record.text);
    entries.push({ id, itemId: record.itemId, title: record.title, at: record.at, text: record.text,
      materialPins:publishedMaterials(snapshot,entry,id),outputId:record.outputId,attachments:record.attachments,links:record.links,status: entry.status, ai: record.origin === 'agent' || !!entry.sessionId || !!entry.runId, currentSubmission });
    grouped.set(taskId, entries);
  };
  for (const slot of deliveries.contributions) {
    const entry = reader.slot(slot);
    if (!entry) continue;
    add(slot.taskId, slot.id, entry, slot.artifact?.id);
    if (entry.record.outputId) slotted.add(entry.record.outputId);
  }
  for (const {taskId, entry} of deliveries.history) {
    if (!entry.record.outputId || !slotted.has(entry.record.outputId)) add(taskId, entry.record.id, entry);
  }
  for (const entries of grouped.values()) entries.sort((a,b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  return grouped;
}

export function homeBoardCards(projects: Snapshot[], notes: KnowledgeNote[], legacy: ReadonlyMap<string, NoteSourceRef>, now: number) {
  return homeBoardModel(projects,notes,legacy,now).cards;
}

/** Resolve the calendar once. Project-only entries have no task card but are
 * still part of the calendar and Gantt views. */
export function homeBoardModel(projects: Snapshot[], notes: KnowledgeNote[], legacy: ReadonlyMap<string, NoteSourceRef>, now: number,scopeProjectId?:string) {
  const activeNotes = notes.filter(note => !note.archivedAt);
  // The home agenda also includes archived notes and never infers legacy
  // ownership. Only share a projection when both inputs are equivalent.
  const shareAgenda = activeNotes.length === notes.length && !legacy.size;
  notes = activeNotes;
  projects = projects.filter(s => !s.project.deletedAt).map(visibleWork);
  const cards: BoardCard[] = [];
  const byNote = new Map(notes.map(note => [note.id, note]));
  const represented = new Set<string>();
  const lookup=statusLookup(projects,notes,legacy);
  const {ownerOf,statuses}=lookup;
  const links=linkedTasks(projects,legacy,statuses);
  for (const snapshot of projects) {
    // Ownership is resolved over the directory. Build costly task cards only
    // for the visible project without changing ambiguous reference handling.
    if(scopeProjectId&&snapshot.project.id!==scopeProjectId)continue;
    const view=statuses(snapshot);
    const register = projectRegister(snapshot, now, view);
    const deliveries = boardResults(snapshot);
    const progressIndex=view.updates();
    const project = snapshot.project.name, projectId = snapshot.project.id;
    for (const node of register.children) {
      if (!node.taskId || node.bucket === 'cancelled' || snapshot.collaboration?.tasks[node.taskId]?.archived) continue;
      const task = snapshot.tasks[node.taskId];
      const progress:ScheduleProgress[] = [...(progressIndex.get(task.id)??[])];
      const sources: BoardSource[] = [];
      for (const input of task.inputs ?? []) {
        const ref = input.noteSource ?? legacy.get(input.id);
        const note = ref && byNote.get(ref.noteId);
        const origin = /^来自笔记《([^\n]*)》\n([\s\S]*)$/.exec(input.text);
        const todo = ref?.todoId ? note?.todos?.find(item => item.id === ref.todoId)
          : note?.todos?.find(item => !item.association && item.lineIndex === ref?.lineIndex && item.text === origin?.[2]);
        if (note && todo) {
          const owner=ownerOf(note.id,todo.id);
          if(owner?.project===projectId && owner.task===task.id)represented.add(noteKey(note.id,todo.id));
          else if(!ref?.todoId){
            // Legacy transfers predate the persisted checkbox ID.
            represented.add(noteKey(note.id,todo.id));
            progress.push(...(todo.progress??[]).filter(point=>!progress.some(p=>p.id===point.id)));
          }
        }
        // A note transfer stores the original line and notebook title, even if the note is renamed or deleted.
        sources.push({ id:input.id, at:input.at, title:note?.title || origin?.[1] || '任务补充', text:origin?.[2] ?? input.text,
          noteId:note?.id, todoId:todo?.id, lineIndex:todo?.lineIndex ?? ref?.lineIndex, selection:ref?.selection });
      }
      const origin = task.createdFrom;
      const intake = origin?.type === 'input' ? snapshot.intelligence?.intakes.find(input => input.id === origin.id) : undefined;
      const suggestion = origin?.type === 'suggestion' ? snapshot.intelligence?.suggestions[origin.id] : undefined;
      if (intake) sources.unshift({at:intake.createdAt,title:'最初输入',text:intake.text});
      if (suggestion) sources.unshift({at:suggestion.createdAt,title:'已采用的建议',text:suggestion.description || suggestion.goal || suggestion.title});
      if (!sources.length || task.originalTitle && !sources.some(source => source.text === task.originalTitle)) {
        sources.unshift({at:task.createdAt,title:'创建时的想法',text:task.originalTitle ?? task.title});
      }
      progress.sort((a,b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
      const results = deliveries.get(task.id) ?? [];
      const children = flattenOverview(node.children).filter(child => child.itemId && child.bucket !== 'cancelled');
      const signals = [executionLane(snapshot,node,view.get(task.id,progress.at(-1)?.at)),...children.map(scope => executionLane(snapshot,scope))];
      let {state} = signals[0];
      if (state !== 'done') {
        if (signals.some(signal=>signal.state==='blocked')) state='blocked';
        else if (signals.some(signal=>signal.state==='review')) state='review';
        else if (signals.some(signal=>signal.state==='running')) state='running';
      }
      const matching = signals.filter(signal=>signal.state===state);
      const attention = matching.flatMap(signal => signal.attention ? [signal.attention] : []).sort(compareProductAttention)[0]
        ?? (state==='running' && signals[0].state==='pending' ? signals[0].attention : undefined);
      const manual=snapshot.collaboration?.tasks[task.id];
      const reason = state==='blocked'&&manual?.owner==='me'&&manual.blockReason?manual.blockReason:
        attention?.label ?? matching.find(signal=>signal.reason)?.reason;
      const attentionItem = attention?.itemId ? snapshot.orchestrations?.[task.id]?.items[attention.itemId] : undefined;
      const actionNeedsUser = state === 'review' || attention?.kind === 'permission' || attention?.kind === 'question' || attention?.kind === 'decision';
      const attentionOwner = actionNeedsUser ? 'me' : attention?.entry?.agentId ? 'agent' : attentionItem?.owner ??
        (attentionItem?.executorId ? 'agent' : attention?.itemId ? undefined : task.owner);
      const owners = new Set<BoardOwner>();
      if (task.owner) owners.add(task.owner);
      const agentId = task.parallel?.coordinatorId || node.agentId || task.noteWork?.agentId || task.plannedAgentId || task.scheduleDispatch?.agentId;
      const agentIds = new Set<string>(agentId?[agentId]:[]);
      if (agentId) owners.add('agent');
      const agents = new Set<string>();
      if (agentId) agents.add(snapshot.agents.find(agent => agent.id === agentId)?.name || agentId);
      for(const member of task.parallel?.members??[]){
        agentIds.add(member.agentId);
        agents.add(snapshot.agents.find(agent=>agent.id===member.agentId)?.name || member.agentId);
      }
      for (const child of children) {
        const assigned = snapshot.orchestrations?.[task.id]?.items[child.itemId!]?.owner;
        if (assigned && assigned !== 'unassigned') owners.add(assigned);
        if (child.agentId) {
          agentIds.add(child.agentId);
          owners.add('agent');
          agents.add(snapshot.agents.find(agent => agent.id === child.agentId)?.name || 'AI');
        }
      }
      if (!owners.size) owners.add('unassigned');
      const ownerName = [owners.has('me') && '我', owners.has('agent') && ([...agents].join('、') || 'AI'), owners.has('unassigned') && '待分派'].filter(Boolean).join(' · ');
      const at = [task.createdAt, task.completion?.at, task.manualClosure?.at, node.query?.confirmedAt ?? node.query?.at, progress.at(-1)?.at, results[0]?.at].filter((s): s is string => !!s).sort().at(-1)!;
      const planning=planningTask(snapshot,task.id);
      cards.push({key:node.key,projectId,project,subproject:taskScope(snapshot,task).subprojectName,taskId:task.id,title:taskDisplayTitle(task, results.map(result=>result.title)),queryLabel:node.query?.label,
        ...(signals[0].parallelReceipts && {parallelReceipts:signals[0].parallelReceipts,parallelPhase:signals[0].parallelPhase}),
        state,owners:[...owners],ownerName,agentIds:[...agentIds],at,
        due:planning.end ?? task.due?.date,priority:planning.priority,reason,attention,attentionOwner,
        progress,sources,results,steps:children.map((child,index) => ({id:child.itemId!, title:child.title,state:child.state,bucket:signals[index+1].state,owner:child.owner,priority:planningTask(snapshot,task.id,child.itemId).priority}))});
    }
    for (const plan of snapshot.plans) {
      if (plan.cancelled || plan.taskId) continue;
      const date = plan.date ?? snapshot.date;
      const progress = plan.progress ?? [];
      cards.push({key:JSON.stringify([projectId,'plan',plan.id]),projectId,project,planId:plan.id,title:plan.scheduleTitle ?? plan.title,
        owners:['me'],ownerName:'我',at:progress.at(-1)?.at ?? date,due:date,
        state:planFinished(plan,snapshot) ? 'done' : progress.length || plan.manualStartedAt ? 'running' : 'pending',
        noteResult:plan.outcomeText ? {at:plan.completedAt || date,text:plan.outcomeText} : undefined,
        progress,sources:[{at:date,title:'项目日程',text:plan.title}],results:[],steps:[]});
    }
  }
  for (const note of notes) {
    for (const todo of note.todos ?? []) {
      if(scopeProjectId&&!todo.follows)continue;
      const key = noteKey(note.id,todo.id);
      // Project-only meetings belong to the calendar. Task appointments are
      // appended to their existing card below. Neither creates another task.
      if (todo.association||represented.has(key)||links.resolve(note.id,todo.id)) continue;
      const progress = todo.progress ?? [];
      const outcome = todo.outcome;
      const noteResult = outcome && {at:outcome.at,text:outcome.text || outcome.files?.map(f=>f.name).join('、') || outcome.url || ''};
      cards.push({key,project:'个人待办',title:todo.scheduleTitle ?? todo.text,noteId:note.id,todoId:todo.id,
        owners:['me'],ownerName:'我',state:todo.completedAt ? 'done' : progress.length ? 'running' : 'pending',
        at:todo.completedAt ?? progress.at(-1)?.at ?? todo.createdAt,due:todo.dueAt,noteResult,
        progress,sources:[{id:todo.id,at:todo.createdAt,title:note.title || '未命名笔记',text:todo.text,noteId:note.id,todoId:todo.id,lineIndex:todo.lineIndex}],results:[],steps:[]});
    }
  }
  // A note sent to a project keeps its original calendar appointment. Attach every
  // appointment to the existing card; follow-ups have their own identity and status.
  const byNoteTodo = new Map<string, BoardCard>();
  const byTask = new Map<string, BoardCard>();
  const byKey = new Map(cards.map(card => [card.key, card]));
  for (const card of cards) {
    if (card.taskId) byTask.set(JSON.stringify([card.projectId, card.taskId]), card);
    for (const source of card.sources) {
      if (source.noteId && source.todoId && !byNoteTodo.has(noteKey(source.noteId, source.todoId)))
        byNoteTodo.set(noteKey(source.noteId, source.todoId), card);
    }
  }
  const entries=scheduleEntries(notes,projects,lookup);
  for (const entry of entries) {
    if(entry.unavailable||entry.cancelled||entry.splitStatus)continue;
    const target=entry.association;
    const owner=target?.taskId&&!entry.unavailable?byTask.get(JSON.stringify([target.projectId,target.taskId])):undefined;
    const parent = target ? owner : entry.linkedTask ? byTask.get(JSON.stringify([entry.linkedTask.project,entry.linkedTask.task]))
      : ('noteId' in entry ? byNoteTodo.get(noteKey(entry.noteId,entry.todoId))
      : entry.taskId ? byTask.get(JSON.stringify([entry.projectId, entry.taskId]))
      : byKey.get(JSON.stringify([entry.projectId, 'plan', entry.planId])));
    if (parent) {
      (parent.schedule ??= []).push(entry);
      if(entry.linkedTask?.task===parent.taskId&&entry.linkedTask?.project===parent.projectId&&entry.timeSource==='manual'&&entry.timing==='immediate')
        parent.due=new Date(entry.at).toISOString();
      if(entry.linkedTask?.plan&&entry.linkedTask.task===parent.taskId&&entry.linkedTask.project===parent.projectId)
        parent.due=new Date(entry.at).toISOString();
    }
  }
  // A follow-up on a delegated note belongs beside its parent. Resolve by stable
  // appointment keys because a child's deadline can precede the parent's.
  const appointmentOwners = new Map<string,BoardCard>();
  for (const card of cards)
    for (const entry of card.schedule ?? []) appointmentOwners.set(entry.key,card);
  for (const card of cards) {
    if (card.projectId || !card.schedule?.[0]?.followup) continue;
    const seen = new Set<BoardCard>([card]);
    let parentKey = card.schedule[0].parentKey;
    while (parentKey) {
      const parent = appointmentOwners.get(parentKey);
      if (!parent || seen.has(parent)) break;
      if (parent.projectId) {
        card.projectId = parent.projectId;
        card.project = parent.project;
        break;
      }
      seen.add(parent);
      parentKey = parent.schedule?.[0]?.parentKey;
    }
  }
  cards.sort((a,b) => a.state.localeCompare(b.state) || Number(!!b.reason)-Number(!!a.reason) ||
    (a.state === 'done' && b.state === 'done' ? b.at.localeCompare(a.at) : (a.due ?? '9999').localeCompare(b.due ?? '9999')) ||
    b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
  return {cards, entries, sharedAgenda: shareAgenda ? entries : undefined};
}

export function cardSource(card: BoardCard) {
  if (card.owners.includes('agent')) return { kind:'agent', label:'AI 任务' };
  if (!card.taskId) return { kind:'agenda', label:'日程待办' };
  return { kind:'project', label:'项目任务' };
}

// The calendar carries overdue work to today's local clock. Keep the stored due date
// for overdue calculations while using the displayed occurrence for navigation.
export function agendaDisplayAt(entry: AgendaEntry, today: string, zone: string) {
  if (!entry.followup && !(entry.timing === 'immediate' && entry.remindAt === undefined) && !entry.done && dateInZone(entry.at, zone) < today) return carriedScheduleAt(entry.at, today, zone);
  return entry.at;
}

/** Keep the parent in its lane. A named child is a separate, explicitly scoped destination. */
export function matchingBoardSteps(card: BoardCard, words: readonly string[]) {
  if(!words.length || !card.taskId || !card.projectId || !card.steps.length)return [];
  const parent=[card.project,card.subproject,card.title].join('\n').toLocaleLowerCase();
  const terms=words.filter(word=>!parent.includes(word));
  if(!terms.length)return [];
  return card.steps.filter(step=>{
    const title=step.title.toLocaleLowerCase();
    return terms.every(term=>title.includes(term));
  });
}

export function boardSearchIndex(card: BoardCard) {
  return [card.project,card.subproject,card.title,card.noteResult?.text,cardSource(card).label,...(card.schedule ?? []).map(entry => entry.title),card.ownerName,boardCardStatus(card),card.reason,
    ...card.sources.flatMap(source => [source.title,source.text]), ...card.progress.map(log => log.text),
    ...card.steps.map(step => step.title), ...card.results.flatMap(result => [result.title,result.text])].join('\n').toLocaleLowerCase();
}

export function cardTakeaway(card: BoardCard) {
  const entry = card.progress.at(-1), result = card.results[0];
  if (card.noteResult?.text && (!entry || card.noteResult.at >= entry.at) && (!result || card.noteResult.at >= result.at))
    return {label:'成果',text:resultExcerpt(card.noteResult.text,65)};
  if (entry && (!result || entry.at >= result.at)) return {label:'最新进展',text:entry.text};
  if (result) return {label:result.ai ? 'AI 交回' : '成果',text:resultExcerpt(result.text,65) || result.title};
  return undefined;
}
