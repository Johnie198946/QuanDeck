import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AgendaEntry } from '../../data/agendaSchedule';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import { setNoteTodoCompleted } from '../../data/knowledgeStore';
import type { BoardCard } from '../../data/projections/homeBoardData';
import { hasOutcomeDraft } from '../../data/scheduleOutcomeDraft';
import type { ClosingProgress } from '../../data/scheduleProgress';
import { settleTask, taskCheckMode } from '../../data/taskDisposition';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { TaskDispositionDialog } from '../projects/TaskDispositionButton';
import { ScheduleOutcomeDialog } from './ScheduleOutcomeDialog';
import type { OutcomeAction } from './ScheduleOutcomes';
import { progressDraft } from './ScheduleProgressLog';

export type CheckAction = { toggle: () => void; busy?: boolean; dialog?: boolean };
type PlanEntry = Extract<AgendaEntry, {planId: string}>;
type Actions = {
  agenda: (entry: AgendaEntry, detail?: boolean) => CheckAction | undefined;
  project: (card: BoardCard) => CheckAction | undefined;
  record: OutcomeAction;
  openPlan: (entry: PlanEntry) => void;
  savePlanResult: (entry: PlanEntry) => (text: string, progress?: ClosingProgress) => Promise<void>;
};
const HomeCompletion = createContext<Actions | null>(null);
export function useHomeCompletion() {
  const actions = useContext(HomeCompletion);
  if (!actions) throw Error('Missing HomeCompletionProvider');
  return actions;
}

type Confirmation = {snapshot: Snapshot; taskId: string; action: 'complete' | 'reopen'};
type Props = {projects: Snapshot[]; notes: KnowledgeNote[]; showBriefs: boolean; children: ReactNode};

// The agenda and project card may represent the very same task. Both use the
// ledger command and the same in-flight key. Only saved data changes the check.
export function HomeCompletionProvider({projects, notes, showBriefs, children}: Props) {
  const {api, refreshProjects, toast} = useWorkdeck();
  const [confirmation, confirm] = useState<Confirmation>();
  const [outcome, showOutcome] = useState<{noteId: string; todoId: string} | PlanEntry>();
  const [announcement, announce] = useState('');
  const pending = useRef(new Set<string>());
  const [busy, setBusy] = useState(new Set<string>());
  const byId = useMemo(() => new Map(projects.map(snapshot =>
    [snapshot.project.id, {snapshot, mode:taskCheckMode(snapshot)}])), [projects]);
  const record: OutcomeAction = (noteId, todo) => showOutcome({noteId, todoId:todo.id});
  const savePlanResult = (entry: PlanEntry) => async (text: string, progress?: ClosingProgress) => {
    await api.completePlanFollowup(entry.planId, true, entry.projectId, text, progress);
    await refreshProjects();
  };

  function save(key: string, title: string, done: boolean, write: () => Promise<void>): CheckAction {
    return {busy: busy.has(key), toggle: async () => {
      if (pending.current.has(key)) return;
      pending.current.add(key);
      setBusy(new Set(pending.current));
      try {
        await write();
        announce('「' + title + '」' + (done ? '已重新打开' : '已完成'));
      } catch (error) {
        toast(error instanceof Error ? error.message : '更改未能保存，请重试', 'error');
      } finally {
        pending.current.delete(key);
        setBusy(new Set(pending.current));
      }
    }};
  }

  function taskAction(projectId: string, taskId: string, done: boolean): CheckAction | undefined {
    const project = byId.get(projectId);
    const action = done ? 'reopen' : 'complete';
    if (!project) return;
    const {snapshot} = project;
    const mode = project.mode(taskId, action);
    if (!mode) return;
    const key = JSON.stringify([projectId, taskId]);
    if (mode === 'confirm') {
      return {dialog: true, busy: busy.has(key), toggle: () => confirm({snapshot, taskId, action})};
    }
    return save(key, snapshot.tasks[taskId].title, done, async () => {
      await settleTask(api, snapshot, taskId, action);
      await refreshProjects();
    });
  }

  function agenda(entry: AgendaEntry, detail = false): CheckAction | undefined {
    if (entry.cancelled || entry.splitStatus || entry.taskUpdate?.artifactId) return;
    if (entry.linkedTask) return taskAction(entry.linkedTask.project, entry.linkedTask.task, entry.done);
    if (entry.taskUpdate && !entry.done) return;
    const {key, title, done} = entry;
    const result = {dialog: true, toggle: () => showOutcome(entry)};
    if ('noteId' in entry) {
      if (!done && detail) return result;
      const action = save(key, title, done, () => setNoteTodoCompleted(entry.noteId, entry.todoId, !done));
      return {...action, toggle: () => {
        if (!done && (hasOutcomeDraft(key) || progressDraft(key))) showOutcome(entry);
        else action.toggle();
      }};
    }
    const plan = byId.get(entry.projectId)?.snapshot.plans.find(p => p.id === entry.planId);
    if (!plan || (done && !plan.completedAt)) return;
    if (!done) return result;
    return save(key, title, done, async () => {
      await api.completePlanFollowup(entry.planId, false, entry.projectId);
      await refreshProjects();
    });
  }

  function project(card: BoardCard) {
    if (!showBriefs || card.state === 'review') return;
    if (card.projectId && card.taskId) return taskAction(card.projectId, card.taskId, card.state === 'done');
    if (card.schedule?.length === 1) return agenda(card.schedule[0]);
  }

  const todo = outcome && 'noteId' in outcome
    ? notes.find(n => n.id === outcome.noteId)?.todos?.find(t => t.id === outcome.todoId) : undefined;
  return <HomeCompletion.Provider value={{agenda, project, record, openPlan:showOutcome, savePlanResult}}>
    {children}
    <span className="qd-visually-hidden" role="status" aria-live="polite">{announcement}</span>
    {confirmation && <TaskDispositionDialog {...confirmation} onClose={() => confirm(undefined)}/>}
    {outcome && ('noteId' in outcome
      ? todo && <ScheduleOutcomeDialog projects={projects} noteId={outcome.noteId} todo={todo} onClose={() => showOutcome(undefined)}/>
      : <ScheduleOutcomeDialog projects={projects} title={outcome.title} entryKey={outcome.key} completed={outcome.done}
          currentResult={byId.get(outcome.projectId)?.snapshot.plans.find(plan => plan.id === outcome.planId)?.outcomeText ?? ''}
          onClose={() => showOutcome(undefined)} submitPlan={savePlanResult(outcome)}/>)}
  </HomeCompletion.Provider>;
}
