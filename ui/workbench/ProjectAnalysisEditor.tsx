import { LoadingState } from '../../src/components/ui/LoadingState';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { noteDraftSession, flushDraft, syncSavedNote } from '../../src/components/knowledge/noteDraft';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { Icon } from '../../src/components/ui/Icon';
import type { KnowledgeLibrary, KnowledgeNote } from '../../src/data/knowledgeNotes';
import type { Snapshot } from '../../src/data/types';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { analysisNoteId, applyAnalysisGeneration, captureAnalysis, ensureAnalysisNote, type AnalysisCapture } from './projectAnalysisNotes';
import { readTaskSelection, persistAnalysisTasks, savedAnalysisTask, tasksUnderHeading, isNextTasksHeading, type AnalysisSelection } from './analysisSelection';
import { type GenerationEvidence } from './analysisRecord';
import './project-analysis-editor.css';

export { analysisTaskIds, type AnalysisCapture } from './projectAnalysisNotes';
type Point = { x: number; y: number };
export interface ProjectAnalysisEditorHandle {
  capture(): AnalysisCapture | undefined;
  sendSuggestion(task: {lineIndex:number;text:string;body:string}, origin: Point): Promise<void>;
  save(): Promise<void>;
  applyGenerated(expected: AnalysisCapture, markdown: string, evidence?: GenerationEvidence, current?:()=>boolean): Promise<{ ok: boolean; error?: string }>;
}
export interface AnalysisTasksCreated { projectId: string; taskIds: string[]; origin: Point }
interface Props {
  s: Snapshot;
  renderEditor: (note: KnowledgeNote, library: KnowledgeLibrary) => ReactNode;
  onTasksCreated?: (result: AnalysisTasksCreated) => void;
  onTaskPersisted?: (id: string) => void;
  editing: boolean;
  onReady?: (ready: boolean) => void;
  onSourceIssue?: (error: string) => void;
}

export const ProjectAnalysisEditor = forwardRef<ProjectAnalysisEditorHandle, Props>(function ProjectAnalysisEditor(
  { s, renderEditor, onTasksCreated, onTaskPersisted, editing, onReady, onSourceIssue }, ref) {
  const id = s.project.id, noteId = analysisNoteId(id);
  const { api } = useWorkdeck(), { ready, library, error } = useKnowledgeLibrary();
  const note = library.notes.find(row => row.id === noteId && !row.archivedAt);
  const session = note && noteDraftSession(note, true);
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const active = useRef(''), busy = useRef(false);
  const pressedSelection = useRef<AnalysisSelection | undefined>(undefined);
  const [menu, setMenu] = useState<{ selection: AnalysisSelection; position: Point; keyboard: boolean }>();
  const [sending, setSending] = useState(false), [receipt, setReceipt] = useState(''), [issue, setIssue] = useState('');
  useLayoutEffect(() => { active.current = id; return () => { active.current = ''; }; }, [id]);
  useEffect(() => {
    if (!ready || error || note || !id || s.project.deletedAt) return;
    let mounted = true;
    const reserved = library.notes.some(row => row.id === noteId) || library.deletedNoteIds?.includes(noteId);
    if (reserved) { setIssue('这篇项目分析笔记已归档或删除。'); return; }
    void ensureAnalysisNote(id, s.project.name).catch(e => { if (mounted) setIssue(String(e.message || e)); });
    return () => { mounted = false; };
  }, [id, ready, error, note, noteId, library.notes, library.deletedNoteIds, s.project.name, s.project.deletedAt]);
  useLayoutEffect(() => {
    if (session && note) syncSavedNote(session,note);
    onReady?.(!!session);
  }, [session,note,onReady]);

  useEffect(() => { onSourceIssue?.(error || (!session ? issue : '')); }, [session,error,issue,onSourceIssue]);

  async function persist(body: string, tasks: AnalysisSelection['tasks'], origin: Point) {
    if (!session || !note) throw Error('项目笔记正在载入。');
    const current = () => active.current === id && !s.project.deletedAt && !session.discarded && session.view.body === body;
    if (!current()) throw Error('笔记已变化，请重新选择要发送的任务。');
    const stored = await flushDraft(session, true);
    if (!current() || stored?.body !== body) throw Error('选中的正文尚未保存，请重新核对。');
    const result = await persistAnalysisTasks(api, id, stored.title, tasks, current, onTaskPersisted);
    if (result.ids.length && active.current === id) onTasksCreated?.({ projectId:id, taskIds:result.ids, origin });
    return result;
  }

  useImperativeHandle(ref, () => ({
    capture: () => session && active.current === id ? captureAnalysis(id, session) : undefined,
    applyGenerated: (captured, markdown, evidence, current) => session && captured.projectId === id
      ? applyAnalysisGeneration(session, captured, markdown, () => active.current === id && (!current || current()), evidence)
      : Promise.resolve({ ok: false, error: '项目未就绪，生成内容还未写入。' }),
    async save() {
      if (!session) throw Error('项目笔记正在载入。');
      await flushDraft(session,true);
      if (session.view.conflict || session.view.dirty) throw Error('请先保存当前笔记，再返回聊天。');
    },
    async sendSuggestion({body,lineIndex,text}, origin) {
      const result = await persist(body, [savedAnalysisTask(noteId,body,lineIndex,text)], origin);
      if (result.error) throw Error(result.error);
    },
  }));
  useEffect(() => {
    const root = box.current;
    if (!root || !note) return;
    const mark = () => {
      for (const heading of root.querySelectorAll<HTMLElement>('.qd-writer-content :is(h1,h2,h3)')) {
        if (isNextTasksHeading(heading)) {
          heading.dataset.runNextTasks = '';
          heading.tabIndex = 0;
          heading.title = '执行本节任务';
          heading.setAttribute('aria-description','点击或按回车，在右栏执行本节任务');
        } else if (heading.hasAttribute('data-run-next-tasks')) {
          delete heading.dataset.runNextTasks;
          for (const key of ['title','tabindex','aria-description']) heading.removeAttribute(key);
        }
      }
    };
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(root,{subtree:true,childList:true,characterData:true});
    return () => observer.disconnect();
  }, [noteId, !!note, editing]);

  function startSection(heading: HTMLElement) {
    if (!box.current || !session) return;
    const selected = tasksUnderHeading(box.current, heading, noteId, session.view.body);
    if (selected) void send(selected, {x:selected.x, y:selected.y});
    else setIssue('请先在「接下来的任务」下写入要执行的事项。');
  }

  const selection = useCallback(() => session && box.current ? readTaskSelection(box.current, noteId, session.view.body) : undefined, [session, noteId]);
  function showMenu(selected: AnalysisSelection, at: Point, keyboard: boolean) {
    setIssue(''); setReceipt('');
    setMenu({ selection: selected, position: at, keyboard });
  }
  useLayoutEffect(() => { if (menu?.keyboard) button.current?.focus({ preventScroll: true }); }, [menu]);
  const closeMenu = useCallback((restore: boolean) => {
    if (!menu || busy.current) return;
    setMenu(undefined);
    if (!restore || !box.current?.contains(menu.selection.range.commonAncestorContainer)) return;
    box.current.querySelector<HTMLElement>('.qd-writer-content')?.focus({ preventScroll: true });
    const live = window.getSelection();
    live?.removeAllRanges(); live?.addRange(menu.selection.range);
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => { if (!button.current?.contains(event.target as Node)) closeMenu(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(true); } };
    document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
  }, [menu, closeMenu]);

  async function send(selected: AnalysisSelection, origin: Point) {
    if (busy.current || !session || !note) return;
    busy.current = true;
    setSending(true); setIssue(''); setReceipt('');
    try {
      const result = await persist(selected.body,selected.tasks,origin);
      if (active.current !== id) return;
      if (result.error) {
        setIssue((result.ids.length ? '已保存 ' + result.ids.length + ' 项。' : '') + result.error);
        if (session.view.body === selected.body) setMenu({ selection: selected, position: origin, keyboard: false });
        else setMenu(undefined);
      } else {
        setReceipt('已加入项目任务 · ' + result.ids.length + ' 项');
        setMenu(undefined);
        if (box.current?.contains(window.getSelection()?.anchorNode ?? null)) window.getSelection()?.removeAllRanges();
      }
    } catch (e) { if (active.current === id) { setIssue(e instanceof Error ? e.message : '发送失败，请重试。'); setMenu(undefined); } }
    finally { busy.current = false; if (active.current === id) setSending(false); }
  }
  if (!editing) return null;
  return <div ref={box} className="qpa-editor qd-notes-shell" data-plane-menu={menu ? '' : undefined}
    onContextMenu={event => {
      if (!(event.target instanceof Element) || !event.target.closest('.qd-writer-content')) return;
      const selected = selection(); if (!selected) return;
      event.preventDefault();
      showMenu(selected, event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : selected, false);
    }}
    onKeyDownCapture={event => {
      if ((event.key === 'Enter' || event.key === ' ') && !event.nativeEvent.isComposing &&
          event.target instanceof HTMLElement && event.target.hasAttribute('data-run-next-tasks') &&
          document.activeElement === event.target) {
        event.preventDefault(); event.stopPropagation(); startSection(event.target); return;
      }
      if (!(event.target instanceof Element) || !event.target.closest('.qd-writer-content') || !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) return;
      const selected = selection(); if (!selected) return;
      event.preventDefault(); event.stopPropagation(); showMenu(selected, selected, true);
    }}
    onPointerDownCapture={event => {
      if (event.target instanceof Element && event.target.closest('button[aria-label="发送选段到帮你管"]')) {
        pressedSelection.current = selection();
        event.preventDefault();
      }
    }}
    onClickCapture={event => {
      const heading = event.target instanceof Element && event.target.closest<HTMLElement>('[data-run-next-tasks]');
      if (heading && !event.ctrlKey && !event.metaKey && !event.shiftKey && (window.getSelection()?.isCollapsed ?? true)) {
        event.preventDefault(); event.stopPropagation(); startSection(heading); return;
      }
      const plane = event.target instanceof Element && event.target.closest('button[aria-label="发送选段到帮你管"]');
      if (!plane) return;
      event.preventDefault(); event.stopPropagation();
      const selected = selection() ?? pressedSelection.current;
      pressedSelection.current = undefined;
      if (!selected) { setIssue('请重新选中要加入项目的文字。'); return; }
      const bounds = plane.getBoundingClientRect();
      void send(selected, { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
    }}>
    {note ? <div className="qd-notebook">{renderEditor(note, library)}</div> : !(issue || error) && <LoadingState>正在打开项目笔记</LoadingState>}
    {(issue || error) && <p className="qpa-editor-status" role="alert">{issue || error}</p>}
    <p className="qpa-editor-status" role="status">{receipt}</p>
    {menu && createPortal(<div className="qpa-plane-menu" data-note-prompt style={{ left: Math.max(6, Math.min(innerWidth - 172, menu.position.x)), top: Math.max(6, Math.min(innerHeight - 54, menu.position.y + 5)) }}>
      <button type="button" ref={button} disabled={sending} onPointerDown={event=>event.preventDefault()} onClick={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        void send(menu.selection, event.detail ? { x: event.clientX, y: event.clientY } : { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
      }}><Icon name="plane" size={16}/>{sending ? '正在加入…' : '加入项目任务'}{!sending && menu.selection.tasks.length > 1 && <span>{menu.selection.tasks.length}</span>}</button>
    </div>, document.body)}
  </div>;
});
