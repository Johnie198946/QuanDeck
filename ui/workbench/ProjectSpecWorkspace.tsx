import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoadingState } from '../../src/components/ui/LoadingState';
import { Icon } from '../../src/components/ui/Icon';
import { SpecLineagePanel } from '../../src/components/results/SpecLineagePanel';
import type { KnowledgeLibrary, KnowledgeNote } from '../../src/data/knowledgeNotes';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { mutateKnowledge } from '../../src/data/knowledgeStore';
import { listIntegrationSources } from '../../src/data/resultIntegration';
import { projectSpecBundle } from '../../src/data/specLineage';
import type { Snapshot } from '../../src/data/types';
import { isProjectWorkingNote, workingNote, importWorkingNote } from './projectWorkingNotes';
import './project-spec.css';

interface Props {
  snapshot: Snapshot;
  renderEditor: (note: KnowledgeNote, library: KnowledgeLibrary) => ReactNode;
}
const date = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle:'h23' });

export function ProjectSpecWorkspace({ snapshot, renderEditor }: Props) {
  const id = snapshot.project.id;
  const { library, error: loadError, ready } = useKnowledgeLibrary();
  const [selected, select] = useState('');
  const [query, search] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const working = useRef(false);
  const index = useRef<HTMLElement>(null);
  const focusRow = useRef('');
  const docs = library.notes.filter(isProjectWorkingNote).filter(note => note.specProjectId === id && !note.archivedAt)
    .sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
  const chosen = docs.find(note => note.id === selected);
  const needle = query.trim().toLocaleLowerCase();
  const rows = docs.filter(note => !needle || (note.title+'\n'+note.body).toLocaleLowerCase().includes(needle));
  useEffect(() => {
    if (chosen) {
      index.current?.querySelector<HTMLInputElement>('.qd-note-title-field input')?.focus({preventScroll:true});
    } else if (focusRow.current) {
      index.current?.querySelector<HTMLButtonElement>(`[data-spec-id="${CSS.escape(focusRow.current)}"]`)?.focus({preventScroll:true});
      focusRow.current = '';
    }
  }, [chosen?.id]);
  async function add(files?: File[]) {
    if (working.current || (files && !files.length)) return;
    working.current = true;
    setBusy(true); setError('');
    try {
      const notes = files ? await Promise.all(files.map(file=>importWorkingNote(id,file))) : [workingNote(id,'未命名规范')];
      await mutateKnowledge(current => { current.notes.unshift(...notes); });
      search('');
      if (notes.length === 1) select(notes[0].id);
    } catch (err) { setError(err instanceof Error ? err.message : '保存失败，请重试。'); }
    finally { working.current = false; setBusy(false); }
  }
  function close() {
    focusRow.current = selected;
    select('');
  }
  const hasLineage = !!projectSpecBundle(snapshot) || listIntegrationSources(snapshot).some(source => source.eligible);
  return <section ref={index} className="qr-spec-workspace" aria-label="项目规范工作台">
    {chosen ? <div className="qr-spec-writer qd-notes-shell">
      <button type="button" className="qr-spec-back" onClick={close}><Icon name="chevron-left" size={16}/>规范文档</button>
      <div className="qd-notebook">{renderEditor(chosen,library)}</div>
    </div> : <>
      <header><h2>规范文档</h2><button className="qr-spec-primary" type="button" disabled={busy || !ready || !!loadError} onClick={()=>void add()}><Icon name="plus" size={16}/>新建文档</button></header>
      <label className="qr-spec-search"><Icon name="search" size={16}/><input type="search" aria-label="搜索规范文档" placeholder="搜索规范文档" value={query} onChange={e=>search(e.target.value)}/></label>
      <div className="qr-spec-table">
        <div className="qr-spec-columns"><span>文档名称</span><span>更新于</span></div>
        {rows.map(note=><button key={note.id} data-spec-id={note.id} type="button" onClick={()=>select(note.id)}>
          <span><Icon name="list-bullets" size={17}/><strong>{note.title || '未命名规范'}</strong></span>
          <time dateTime={note.updatedAt}>{date.format(new Date(note.updatedAt))}</time>
        </button>)}
        {!ready && !loadError && <LoadingState>正在读取规范文档</LoadingState>}
        {ready && !loadError && !rows.length && <p role="status">{needle ? '没有匹配的规范文档' : '暂无规范文档'}</p>}
      </div>
      <button type="button" className="qr-spec-drop" disabled={busy || !ready || !!loadError} data-over={over || undefined}
        onClick={()=>upload.current?.click()} onDragOver={e=>{e.preventDefault();setOver(true);}}
        onDragLeave={()=>setOver(false)} onDrop={e=>{e.preventDefault();setOver(false);void add(Array.from(e.dataTransfer.files));}}>
        <Icon name="attachment" size={20}/><strong>上传规范文档</strong><small>选择或拖入 .md、.txt 文件</small>
      </button>
      <input ref={upload} type="file" accept=".md,.txt,text/plain,text/markdown" multiple hidden onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void add(files);}}/>
      {hasLineage && <SpecLineagePanel/>}
    </>}
    {(error || loadError) && <p role="alert">{error || loadError}</p>}
  </section>;
}
