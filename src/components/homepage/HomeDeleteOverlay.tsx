import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useReducedEffects } from '../ui/useReducedEffects';
import { cancelAgendaQuestion } from '../../data/agendaQuestions';
import { deletionLabel, type HomeDeletion } from '../../data/homeDeletion';
import { removeNoteTodo } from '../../data/knowledgeStore';
import { moveNoteAnswer } from '../../data/noteAnswerTrash';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { projectDeletionWarning, useWorkDeletion, type ProjectDeletionPlan } from '../../state/useWorkDeletion';
import { AnimatedDeleteButton, type DeleteStatus } from '../ui/AnimatedDeleteButton';
import './home-delete.css';

function warning(target: HomeDeletion, plan?: ProjectDeletionPlan) {
  switch (target.kind) {
    case 'project': return plan ? projectDeletionWarning(plan) : '正在核对删除范围…';
    case 'task': return target.fromAgenda ? '同时删除关联任务、子任务和专属日程。保留笔记原文。' : '停止执行并删除子任务和专属日程。保留笔记原文、历史和附件。';
    case 'todo': return target.split ? '删除待办及后续提醒，保留已拆分的任务。' : '删除待办及后续提醒，保留笔记原文。';
    case 'plan': return '删除此安排及后续提醒。';
    case 'question': return target.question.answeredAt === undefined ? '停止并移除此提问。' : '移至笔记中已删除的回答。';
  }
}

export function HomeDeleteOverlay({ selection: { button, target }, dismiss }: {
  selection: { button: HTMLButtonElement; target: HomeDeletion };
  dismiss: () => void;
}) {
  const { api, refreshProjects, toast } = useWorkdeck();
  const { previewProject, deleteProject, deleteTask } = useWorkDeletion();
  const [plan, setPlan] = useState<ProjectDeletionPlan>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<DeleteStatus>('idle');
  const busy = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const description = useId();
  const reduced = useReducedEffects();
  const label = deletionLabel(target);
  const ready = target.kind !== 'project' || !!plan;
  const cancel = () => {
    if (busy.current) return;
    setOpen(false);
    setStatus('kept');
    button.focus({preventScroll:true});
  };

  // Keep a single sibling control outside the native card button and its scroll clip.
  useLayoutEffect(() => {
    const layer = root.current!;
    const radius = getComputedStyle(button).borderRadius;
    const original = button.getAttribute('aria-label');
    let frame = 0;
    let previous: DOMRect | undefined;
    function position() {
      const box = button.getBoundingClientRect();
      if (!box.width || !box.height || button.closest('[inert]') || button.getAttribute('aria-label') !== original) {
        if (!busy.current) dismiss();
        return;
      }
      if (!previous || box.x !== previous.x || box.y !== previous.y || box.width !== previous.width || box.height !== previous.height) {
        Object.assign(layer.style, { left: box.left+'px', top: box.top+'px', width: box.width+'px', height: box.height+'px', borderRadius: radius });
        layer.dataset.below = String(box.top + box.height/2 < 154);
        layer.style.setProperty('--qh-tip-width', Math.min(275, box.right - 20)+'px');
        previous = box;
      }
      frame = requestAnimationFrame(position);
    }
    position();
    function outside(event: Event) {
      if (!busy.current && !layer.contains(event.target as Node)) dismiss();
    }
    function key(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
    function leave() { if (!busy.current) dismiss(); }
    function scrolled(event: Event) {
      if (event.target instanceof Node && event.target.contains(button)) leave();
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', scrolled, true);
    window.addEventListener('blur', leave);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('blur', leave);
    };
  }, [button, dismiss]);

  useEffect(() => {
    if (status !== 'deleted' && status !== 'kept') return;
    const timer = window.setTimeout(dismiss, reduced ? 80 : status === 'deleted' ? 810 : 460);
    return () => window.clearTimeout(timer);
  }, [dismiss, status, reduced]);

  async function expand() {
    setOpen(true);
    setError('');
    if (target.kind === 'project') {
      try { setPlan(await previewProject(target.projectId)); }
      catch (cause) { setError(cause instanceof Error ? cause.message : '无法读取项目删除范围'); }
    }
  }

  async function confirm() {
    if (!open || !ready || busy.current || !button.isConnected) return;
    busy.current = true;
    setStatus('busy');
    setOpen(false);
    const region = button.closest('section.qh-panel');
    const buttons = Array.from(region?.querySelectorAll<HTMLButtonElement>('[data-home-deletable]') ?? []);
    const index = buttons.indexOf(button);
    try {
      switch (target.kind) {
        case 'project':
          if (!plan || !await deleteProject(plan)) { dismiss(); return; }
          break;
        case 'task':
          await deleteTask(target.projectId, target.taskId);
          break;
        case 'plan':
          await api.removePlan(target.planId, target.projectId);
          await refreshProjects().catch(() => toast('日程已删除，列表暂未刷新', 'error'));
          break;
        case 'todo':
          await removeNoteTodo(target.noteId, target.todoId);
          break;
        case 'question':
          if (target.question.answeredAt === undefined) cancelAgendaQuestion(target.question);
          else await moveNoteAnswer(target.question.noteId, target.question.answerId);
          break;
      }
      setStatus('deleted');
      const next = buttons.slice(index+1).concat(buttons.slice(0,index).reverse()).find(el => el.isConnected);
      (next ?? region?.querySelector<HTMLButtonElement>('header button, .qh-home-toolbar button'))?.focus({preventScroll:true});
    } catch (cause) {
      busy.current = false;
      setStatus('idle');
      setPlan(undefined);
      setError(cause instanceof Error ? cause.message : '删除失败，请重试');
      requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true}));
    }
  }

  const closing = status === 'deleted' || status === 'kept';
  return <div className="qh-delete-layer" ref={root} data-open={open} data-status={status}
    onBlur={event => {
      // Touch browsers can return focus to the pressed card on pointerup.
      if (event.relatedTarget && event.relatedTarget !== button && !closing && !busy.current && !event.currentTarget.contains(event.relatedTarget)) dismiss();
    }}>
    <motion.div className="qh-delete-mask" initial={reduced ? false : {opacity:0}}
      animate={{opacity: closing ? 0 : 1}} transition={{duration: reduced ? 0 : 0.22}}/>
    <motion.div className="qh-delete-tools" initial={reduced ? false : {opacity:0,x:10}}
      animate={{ opacity: closing ? 0 : 1, x: 0 }}
      transition={{ duration:reduced ? 0 : 0.2, delay:reduced ? 0 : status==='deleted' ? 0.6 : status==='kept' ? 0.24 : 0 }}>
      {(open || error) && <div className="qh-delete-tip" id={description} role={error ? 'alert' : 'status'}>
        {!error && <strong>{target.kind === 'project' ? '永久删除' : '删除'}{label}「{plan?.projectName ?? target.title}」？</strong>}
        {error || warning(target, plan)}
      </div>}
      <AnimatedDeleteButton label={'删除'+label+' '+target.title} status={status} open={open} ready={ready}
        description={open || error ? description : undefined} onOpen={expand} onCancel={cancel} onConfirm={confirm}/>
    </motion.div>
    <span className="sr-only" role="status">{status==='deleted' ? label+'已删除' : status==='kept' ? '已取消删除' : status==='busy' ? '正在删除' : ''}</span>
  </div>;
}
