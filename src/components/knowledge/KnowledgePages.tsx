import '../../../ui/workbench/idea-workflow.css';
import type { WorkspaceTarget } from '../../data/workspaceQuestion';
import { useKnowledgeLibrary } from './useKnowledgeLibrary';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useWorkdeck } from '../../state/WorkdeckContext';
import {
  buildKnowledgeIndex, buildNoteGraph, knowledgeKindLabels, knowledgeRelations, searchKnowledge,
  type KnowledgeSource,
} from '../../data/knowledgeIndex';
import { KNOWLEDGE_FILES } from '../../data/knowledgeNotes';
import { downloadOutputFile } from '../../data/outputFiles';
import { Icon, type IconName } from '../ui/Icon';
import type { Snapshot } from '../../data/types';
import type { NoteSelection } from '../../data/knowledgeNotes';
import type { OpenNoteReceipt } from './NoteReceiptMarks';
import { NotesWorkspace, type NoteDraft } from './NotesPage';
import { InspirationCanvas } from './InspirationCanvas';
import './knowledge.css';
import './knowledge-graph.css';

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const asError = (error: unknown) => error instanceof Error ? error.message : '暂时无法加载资料，请重试';

function useKnowledgeIndex() {
  const { snap, projectSnapshots } = useWorkdeck();
  const state = useKnowledgeLibrary();
  const index = useMemo(() => {
    const projects = new Map(projectSnapshots.map(item => [item.project.id, item]));
    if (snap.project.id) projects.set(snap.project.id, snap);
    return buildKnowledgeIndex(state.library, [...projects.values()]);
  }, [state.library, snap, projectSnapshots]);
  return { ...state, index };
}

export interface HomeDiscovery {
  id: string;
  title: string;
  noteId: string;
  noteTitle: string;
  sourceTitle: string;
  sourceKind: string;
  kind: '冲突' | '同源' | '补充' | '复用' | '创新';
  explanation?: string;
  evidence: string[];
}

export function useHomeKnowledge() {
  const { library, index, error, ready } = useKnowledgeIndex();
  const discoveries = useMemo(() => {
    const active = [...library.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 15);
    const acknowledged = new Set(library.decisions.map(item => item.evidence));
    const unique = new Map<string, HomeDiscovery>();
    const hasReasoning = library.agentGraph?.reasoning?.version === 2;
    if (hasReasoning) {
      const graph = buildNoteGraph(library);
      for (const {from, members, relation} of graph.edges) {
        const finding = relation.agent;
        if (!finding?.category || acknowledged.has(relation.evidenceKey)) continue;
        unique.set(relation.evidenceKey, {
          id: relation.evidenceKey, noteId: from, noteTitle: graph.sources.get(from)!.title,
          title: finding.label, sourceTitle: members.length === 1 ? '本篇笔记' : members.slice(1).map(id => graph.sources.get(id)!.title).join('、'), sourceKind: '笔记',
          kind: finding.category === '矛盾' ? '冲突' : finding.category,
          explanation: finding.consequence || finding.explanation, evidence: relation.evidence,
        });
      }
    }
    const projectSources = hasReasoning ? index.filter(source => !source.noteId) : index;
    for (const note of active) {
      for (const relation of knowledgeRelations(note, projectSources, library)) {
        if (acknowledged.has(relation.evidenceKey) || relation.kind !== '冲突' && relation.kind !== '同源') continue;
        const source = relation.source;
        const key = JSON.stringify(['note:' + note.id, source.id].sort());
        if (unique.has(key)) continue;
        unique.set(key, {
          id: relation.evidenceKey, noteId: note.id, noteTitle: note.title,
          sourceKind: knowledgeKindLabels[source.kind], sourceTitle: source.title,
          kind: relation.kind, evidence: relation.evidence,
          title: relation.kind === '冲突' ? note.title + ' · ' + relation.title : note.title + ' · 和「' + source.title + '」引用同一链接',
        });
      }
    }
    return [...unique.values()].sort((a, b) => Number(b.kind === '冲突') - Number(a.kind === '冲突'));
  }, [library, index]);
  return { notes: library.notes, discoveries, error, ready };
}

export function NotesPage({ onOpenWorkspaceSource, noteId, answerId, todoId, lineIndex, quote, selection, initialDraft, projects, onOpenReceipt }: { onOpenWorkspaceSource:(target:WorkspaceTarget)=>void; projects: Snapshot[]; onOpenReceipt: OpenNoteReceipt; selection?: NoteSelection; answerId?: string; noteId?: string | null; todoId?: string; lineIndex?: number; quote?: string; initialDraft?: NoteDraft }) {
  const { library, error, ready } = useKnowledgeLibrary();
  return <main className="qd-knowledge-page">{ready
    ? <NotesWorkspace onOpenWorkspaceSource={onOpenWorkspaceSource} library={library} target={noteId} answerId={answerId} todoId={todoId} lineIndex={lineIndex} quote={quote} selection={selection} initialDraft={initialDraft} error={error} projects={projects} onOpenReceipt={onOpenReceipt} />
    : <p className="qd-knowledge-message" role="status">正在读取笔记…</p>}</main>;
}

type OpenDoors = { onOpenNote: (id: string, todoId?: string, lineIndex?: number, quote?: string) => void; onOpenProject?: (id: string) => void };
function useOpenSource({ onOpenNote, onOpenProject }: OpenDoors) {
  const { snap, switchProject, openWorkspace, openProjectDirection, closeWorkspace, toast } = useWorkdeck();
  return async (source: KnowledgeSource) => {
    if (source.file) {
      try { await downloadOutputFile(source.noteId ? KNOWLEDGE_FILES : source.projectId ?? '', source.file); }
      catch (error) { toast(asError(error), 'error'); }
      return;
    }
    if (source.noteId) { onOpenNote(source.noteId); return; }
    if (!source.projectId) return;
    if (source.projectId !== snap.project.id && !await switchProject(source.projectId)) return;
    if (source.kind === 'project' || source.kind === 'decision' && !source.taskId) {
      onOpenProject?.(source.projectId);
      return;
    }
    if (source.planId) {
      if (!source.taskId) await openProjectDirection(source.projectId);
      else openWorkspace(source.taskId, {
        view: 'plan', planId: source.planId, itemId: source.itemId ?? null, scope: source.sectionId ?? 'root',
        pane: source.conclusionId ? 'side' : 'main',
      });
      await frame();
      if (source.conclusionId) window.dispatchEvent(new CustomEvent('quandeck:select-conclusion', {
        detail: { planId: source.planId, conclusionId: source.conclusionId },
      }));
      else if (source.sectionId) document.querySelector(`[data-plan-section="${CSS.escape(source.sectionId)}"]`)?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (source.taskId) {
      const result = source.kind === 'artifact' || source.id.includes(':artifact:') || source.id.includes(':output:');
      openWorkspace(source.taskId, {
        view: result ? 'results' : 'tasks', selected: source.itemId ?? null, itemId: source.itemId ?? null,
        ...(result ? { focus: true } : {}),
      });
      return;
    }
    if (source.blockId) {
      closeWorkspace();
      window.dispatchEvent(new CustomEvent('quandeck:show-journal'));
      await frame(); await frame();
      const block = document.querySelector<HTMLElement>(`[data-journal-block="${CSS.escape(source.blockId)}"]`);
      if (block) { block.scrollIntoView({ block: 'nearest' }); block.focus(); }
      else toast('可在项目日记中查看这条记录');
    }
  };
}

const resultIcons: Record<KnowledgeSource['kind'], IconName> = {
  note: 'pencil', project: 'folder', task: 'check-square', journal: 'calendar', plan: 'flask',
  artifact: 'box', file: 'link', decision: 'check-circle', memory: 'clock',
};

export function SearchPage({ initialQuery, focusSearch = false, onOpenNote, onOpenProject }: OpenDoors & { initialQuery?: string; focusSearch?: boolean }) {
  const { error, index, ready } = useKnowledgeIndex();
  const open = useOpenSource({ onOpenNote, onOpenProject });
  const [value, setValue] = useState(initialQuery ?? '');
  const [query, setQuery] = useState(initialQuery?.trim() ?? '');
  const [max, setMax] = useState(24);
  useEffect(() => {
    if (initialQuery !== undefined) { setValue(initialQuery); setQuery(initialQuery.trim()); setMax(24); }
  }, [initialQuery]);

  const hits = useMemo(() => searchKnowledge(index, query, max + 1), [index, query, max]);
  const submit = (event: FormEvent) => { event.preventDefault(); setQuery(value.trim()); setMax(24); };

  return <main className={'qd-knowledge-page qd-knowledge-search' + (query ? ' has-query' : '')} aria-label="帮你找">
    <form onSubmit={submit} role="search" className="qd-knowledge-search-form">
      <Icon name="search" size={24} />
      <input aria-label="搜索项目、笔记、任务或成果" placeholder="搜索项目、笔记、任务或成果" maxLength={200} value={value} autoFocus={focusSearch}
        onChange={event => setValue(event.target.value)} />
      {value && <button type="button" className="qd-icon-btn" aria-label="清空搜索" onClick={() => { setValue(''); setQuery(''); }}><Icon name="close" size={16}/></button>}
      <button type="submit" className="qd-btn primary">搜索</button>
    </form>
    {!!query && <div className="qd-knowledge-hits" aria-live="polite">
      {error && <p role="alert">{error}</p>}
      {!ready && <p role="status">正在读取资料…</p>}
      {ready && !hits.length && <p className="qd-knowledge-empty">没有找到相关内容。试试更短的词。</p>}
      {hits.length > 0 && <h2>{hits.length > max ? '相关结果' : hits.length + ' 条相关结果'}</h2>}
      {hits.length > 0 && <ol aria-label="查找结果">{hits.slice(0, max).map(source => <li key={source.id}>
        <button type="button" className="qd-knowledge-hit" onClick={() => void open(source)}>
          <Icon name={resultIcons[source.kind]} size={19}/>
          <div><strong>{source.title}</strong><p>{source.excerpt}</p><small>{knowledgeKindLabels[source.kind]} · {source.projectName ?? '个人笔记'}{source.at && ` · ${new Date(source.at).toLocaleDateString('zh-CN')}`}</small></div>
          <Icon name="chevron-right" size={16}/>
        </button>
      </li>)}</ol>}
      {hits.length > max && <button type="button" className="qd-btn ghost" onClick={() => setMax(current => current + 24)}>显示更多</button>}
    </div>}
  </main>;
}

export function IdeasPage({ noteId, canvas, boardId, templateId, onOpenNote }: Pick<OpenDoors, 'onOpenNote'> & { noteId?: string; boardId?:string; templateId?: string; canvas?: 'link' | 'note' }) {
  const { library, error, ready } = useKnowledgeLibrary();
  return <main aria-label={document.documentElement.dataset.workbench === 'desktop'?'帮你想':undefined} className={document.documentElement.dataset.workbench === 'desktop'?'qd-knowledge-page qd-library-page qi-workflow-page':'qd-knowledge-page qd-library-page'}>
    {!(document.documentElement.dataset.workbench === 'desktop') && <header className="qd-idea-top"><h1>帮你想 · 灵感逻辑</h1></header>}
    {error && <p className="qd-knowledge-message" role="alert">{error}</p>}
    {ready ? <InspirationCanvas initialBoardId={boardId} initialTemplateId={templateId} initialSelection={canvas && noteId ? {kind:canvas,id:noteId} : undefined} library={library} onOpenNote={onOpenNote}/>
      : <p className="qd-knowledge-message" role="status">正在读取笔记…</p>}
  </main>;
}
