import { LoadingState } from '../../src/components/ui/LoadingState';
import type {Snapshot} from '../../src/data/types';
import {ProjectReflection} from '../../src/components/projects/ProjectReflection';
import {projectMemoryNotes} from '../../src/data/projectMemoryNotes';
import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { listExperiences, reviseExperience, subscribeExperiences, type ExperienceEntry, type ExperienceSource } from '../../src/data/experienceStore';
import { NoteAnswerChart, readNoteChart } from '../../src/components/knowledge/NoteAnswerChart';
import { Icon } from '../../src/components/ui/Icon';
import { ConfirmDialog } from '../../src/components/ui/ConfirmDialog';
import { ReviewSearch } from './ReviewSearch';
import './experience-directory.css';

const pageSize = 12;
const baseScenes = ['住宿', '交通', '会议', '报价', '交付'];
const aliases = [['退订', '取消', '退房政策'], ['订房', '饭店', '旅馆', '酒店', '住宿'], ['换站', '换乘', '转车', '接驳'], ['会议', '开会'], ['报价', '比价', '价格'], ['交付', '验收']];
export type DirectoryState = { projectId?:string; scene: string; page: number; open: string };
export const initialDirectory: DirectoryState = { scene: '', page: 1, open: '' };

function sourceLabel(source: ExperienceSource) {
  if (source.kind === 'ai') return '我保存的 AI 建议';
  if (source.mode === 'revision') return '任务中发现';
  if (source.mode === 'instruction' || source.kind === 'todo') return '我交代的';
  if (source.kind === 'note') return '我的笔记';
  if (source.mode === 'selection') {
    // Older chat selections encoded the speaker in the stable range ID.
    const user = source.author === 'user' || /\/user\/\d*\/\d+\/[a-f0-9]{64}$/u.test(source.id);
    return user ? '我交代的' : '我保存的选段';
  }
  return '任务记录';
}

const normalize = (text: string) => text.normalize('NFKC').toLocaleLowerCase().trim();
function findText(entry: ExperienceEntry, query: string) {
  const text = normalize([entry.text, entry.scene, ...entry.sources.flatMap(s => [sourceLabel(s), s.title, s.quote ?? ''])].join(' '));
  return query.split(/\s+/).every(term => text.includes(term) || aliases.some(group => group.includes(term) && group.some(word => text.includes(word))));
}
function EvidenceQuote({quote}: {quote: string}) {
  // Structured evidence is the same validated chart format used by the note reader.
  const parts = quote.split(/(`{3}quandeck-chart\s*\n[\s\S]*?\n`{3})/g);
  return <>{parts.map((part, index) => {
    if (!part.trim()) return null;
    const data = /^`{3}quandeck-chart\s*\n([\s\S]*?)\n`{3}$/.exec(part);
    const chart = data && readNoteChart(data[1]);
    return chart ? <NoteAnswerChart key={index} chart={chart}/> : <blockquote key={index}>{part}</blockquote>;
  })}</>;
}

type Props = {
  state: DirectoryState; onChange: (next: DirectoryState) => void;
  searchSlot: HTMLElement | null;
  linkFor: (source: ExperienceSource) => string | undefined;
  openSource: (source: ExperienceSource) => void;
};

function ExperienceDetail({entry, linkFor, openSource}: Pick<Props,'linkFor'|'openSource'> & {entry: ExperienceEntry}) {
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const version = useRef(entry.revision);
  async function update(change: 'replace'|'pause'|'resume') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await reviseExperience({experienceId: entry.id, projectId: entry.projectId, change,
        expectedRevision: change === 'replace' ? version.current : entry.revision, ...(change === 'replace' && {text: draft?.trim()})});
      setDraft(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '没有保存成功，请重试。');
    } finally { setBusy(false); }
  }
  return <>
    {entry.sources.map(source => {
      const link = linkFor(source);
      return <div className="qdx-evidence" key={source.id}>
        <div className="qdx-source-head"><strong>{sourceLabel(source)} · {source.title}</strong>
          {link && <button type="button" className="qdx-note" data-qdx-note onClick={() => openSource(source)}>{link}<Icon name="arrow-right" size={12}/></button>}
        </div>
        {source.quote && <EvidenceQuote quote={source.quote}/>}
      </div>;
    })}
    <div className="qdx-detail-actions">
      {draft === undefined ? <>
        <button type="button" onClick={() => {version.current = entry.revision; setDraft(entry.text); setError('');}}>修改经验</button>
        <button type="button" disabled={busy} onClick={() => void update(entry.status === 'paused' || entry.quiet ? 'resume' : 'pause')}>{entry.status === 'paused' || entry.quiet ? '恢复提醒' : '暂停提醒'}</button>
        {entry.status === 'paused' ? <span>已暂停</span> : entry.quiet ? <span>已静默</span> : null}
      </> : <form onSubmit={event => {event.preventDefault(); void update('replace');}}>
        <textarea autoFocus aria-label="经验内容" rows={2} value={draft} onChange={event => setDraft(event.target.value)} disabled={busy}/>
        <button type="submit" disabled={busy || !draft.trim() || draft.trim() === entry.text}>保存修改</button>
        <button type="button" disabled={busy} onClick={() => setDraft(undefined)}>取消</button>
      </form>}
    </div>
    {error && <p role="alert">{error}</p>}
  </>;
}

// Both entry points render the original project records and use their existing
// revision checks. Never copy project-only text into the device-wide store.
export function ProjectExperienceDirectory({snapshot}:{snapshot:Snapshot}){
  const [state,onChange]=useState(initialDirectory);
  return <DirectoryRows key={snapshot.project.id} snapshot={snapshot} state={state} onChange={onChange}
    searchSlot={null} linkFor={()=>undefined} openSource={()=>{}}/>;
}

export function ExperienceDirectory({projects,...props}:Props&{projects:readonly Snapshot[]}){
  const available=projects.filter(s=>!s.project.deletedAt&&s.project.id);
  const snapshot=available.find(s=>s.project.id===props.state.projectId);
  return <>
    {!!available.length && <div className="qdx-scope">
      <label><Icon name="folder" size={16}/>经验范围
        <select value={snapshot?.project.id??''} aria-label="经验范围"
          onChange={e=>props.onChange({...initialDirectory,projectId:e.target.value||undefined})}>
          <option value="">本机通用</option>
          <optgroup label="项目复盘与笔记">
            {available.map(s=><option value={s.project.id} key={s.project.id}>{s.project.name}</option>)}
          </optgroup>
        </select>
      </label>
      <small>{snapshot?'仅在选定项目内使用，母项目和子项目共享。':'切换项目可查看复盘与该项目的笔记经验。'}</small>
    </div>}
    <DirectoryRows {...props} key={snapshot?.project.id??''} snapshot={snapshot}/>
  </>;
}

function DirectoryRows({state,onChange,searchSlot,linkFor,openSource,snapshot}:Props&{snapshot?:Snapshot}) {
  const projectId=snapshot?.project.id;
  const lessons=useMemo(()=>snapshot?projectMemoryNotes(snapshot).filter(r=>r.status!=='withdrawn'):[],[snapshot]);
  const [matchLesson,setMatchLesson]=useState<string>();
  const {scene, page, open} = state;
  const [rows, setRows] = useState<ExperienceEntry[]>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [deleting, setDeleting] = useState<ExperienceEntry>();
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const sheet = useRef<HTMLElement>(null);
  const restore = useRef(open);
  const focusPage = useRef(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [term, setTerm] = useState('');
  const uid = useId();
  useEffect(() => {
    let latest = 0;
    const refresh = async () => {
      const request = ++latest;
      try {
        const entries = await listExperiences({projectId});
        if (request === latest) {
          setRows(entries.filter(entry => entry.status !== 'withdrawn' && (projectId?
            entry.scope==='project' && entry.projectId===projectId:entry.scope==='device')));
          setError('');
        }
      } catch (cause) {
        if (request === latest) setError(cause instanceof Error ? cause.message : '经验暂时无法读取。');
      }
    };
    const stop = subscribeExperiences(() => void refresh());
    void refresh();
    return () => { latest++; stop(); };
  }, [retry,projectId]);
  const scenes = useMemo(() => Array.from(new Set([...baseScenes, ...(rows ?? []).map(row => row.scene).filter(Boolean)])), [rows]);
  const found = (rows ?? []).filter(entry => !scene || entry.scene === scene);
  const pages = Math.max(1, Math.ceil(found.length/pageSize));
  const current = Math.min(page, pages);
  const visible = found.slice((current-1)*pageSize, current*pageSize);
  useLayoutEffect(() => {
    if (!rows) return;
    const buttons = Array.from(sheet.current?.querySelectorAll<HTMLButtonElement>('[data-qdx-row]') ?? []);
    const button = focusPage.current ? buttons[0] ?? sheet.current?.querySelector<HTMLButtonElement>('[data-qdx-scene][aria-pressed=true]') : buttons.find(b => b.dataset.qdxRow === restore.current);
    if (button) {button.focus({preventScroll:true}); button.scrollIntoView({block:'nearest'});}
    restore.current = '';
    focusPage.current = false;
  }, [rows, current, open, searchOpen]);
  function filter(change: Partial<DirectoryState>) {
    onChange({...state, page:1, open:'', ...change});
  }
  async function confirmDelete() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await reviseExperience({ experienceId: deleting.id, projectId:deleting.projectId, change: 'withdraw', expectedRevision: deleting.revision });
      const index = found.findIndex(entry => entry.id === deleting.id);
      restore.current = (found[index + 1] ?? found[index - 1])?.id ?? '';
      focusPage.current = !restore.current;
      setRows(previous => previous?.filter(entry => entry.id !== deleting.id));
      onChange({ ...state, page: Math.min(current, Math.max(1, Math.ceil((found.length - 1) / pageSize))), open: open === deleting.id ? '' : open });
      setDeleting(undefined);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : '删除失败，请重试。');
    } finally {
      setDeleteBusy(false);
    }
  }
  return <section className="qdx" aria-label="经验目录" ref={sheet} onKeyDown={event => {
    if (!(event.target instanceof HTMLButtonElement)) return;
    const selector = event.target.hasAttribute('data-qdx-scene') ? '[data-qdx-scene]' : event.target.hasAttribute('data-qdx-row') ? '[data-qdx-row]' : '';
    if (!selector) return;
    const buttons = Array.from(sheet.current!.querySelectorAll<HTMLButtonElement>(selector));
    const index = buttons.indexOf(event.target);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length-1 :
      (event.key === (selector === '[data-qdx-scene]' ? 'ArrowLeft' : 'ArrowUp')) ? index-1 :
      (event.key === (selector === '[data-qdx-scene]' ? 'ArrowRight' : 'ArrowDown')) ? index+1 : undefined;
    if (next === undefined) return;
    event.preventDefault(); buttons[Math.max(0, Math.min(buttons.length-1,next))]?.focus();
  }}>
    {searchSlot && createPortal(
      <ReviewSearch title="搜索经验" inputLabel="筛选经验" placeholder="搜索经验、关键词或来源"
        noMatches="当前筛选条件下没有匹配的经验" empty="当前筛选条件下没有经验"
        open={searchOpen} onOpen={setSearchOpen} query={term} onQuery={setTerm} selectedId={open}
        entries={searchOpen ? [...lessons.filter(row=>normalize([row.situation,row.action,row.outcome,row.limitation].join(' ')).includes(normalize(term)))
          .map(row=>({id:'lesson:'+row.noteId,title:row.situation,meta:'项目复盘',excerpt:row.action})),...found.filter(entry => findText(entry, normalize(term))).map(entry => ({
          id:entry.id, title:entry.text, meta:entry.scene, excerpt:entry.sources.map(s => s.title).join(' · ')
        }))] : []}
        onSelect={id => {
          if(id.startsWith('lesson:')){
            setMatchLesson(id.slice(7));
            return;
          }
          setMatchLesson(undefined);
          const index = found.findIndex(entry => entry.id === id);
          if (index < 0) return;
          restore.current = id;
          onChange({...state, page:Math.floor(index/pageSize)+1, open:id});
        }}/>, searchSlot)}
    {snapshot && <div className="qdx-project">
      <header><h3>项目复盘 <small>{lessons.length}</small></h3>
        {matchLesson&&<button type="button" onClick={()=>setMatchLesson(undefined)}>查看全部复盘</button>}
      </header>
      <ProjectReflection snapshot={snapshot} matchLesson={matchLesson}/>
    </div>}
    {(!snapshot||error||!!rows?.length) && <div className="qdx-sheet">
    {snapshot && <h3>笔记与任务经验</h3>}
    <div className="qdx-facetbar"><span className="qdx-label">适用场景</span>
      <div className="qdx-facets" role="group" aria-label="适用场景">{['',...scenes].map(item =>
        <button type="button" key={item} data-qdx-scene={item || '全部'} aria-pressed={item === scene} onClick={() => filter({scene:item})}>{item || '全部'}</button>)}</div>
      {rows && <span className="qdx-match" aria-live="polite" data-qdx-count>{found.length} 条</span>}
    </div>
    {error ? <div className="qdx-zero" role="alert">{error} <button type="button" onClick={() => setRetry(retry+1)}>重试</button></div>
      : !rows ? <LoadingState>正在读取经验</LoadingState>
      : !found.length ? <div className="qdx-zero"><p>{rows.length ? '没有相符的经验。' : '还没有经验。可以在笔记或 AI 回答里选中一句话，记为经验。'}</p>
        {rows.length > 0 && <button type="button" onClick={() => filter({scene:''})}>查看全部经验（{rows.length}）</button>}</div>
      : <ul className="qdx-list" aria-label="经验条目">{visible.map(entry => {
        const expanded = open === entry.id;
        const label = entry.sources[0] && sourceLabel(entry.sources[0]);
        return <li className="qdx-item" key={entry.id}>
          <div className="qdx-item-head">
            <button type="button" className="qdx-row" data-qdx-row={entry.id} aria-expanded={expanded} aria-controls={expanded ? uid+entry.id : undefined}
              onClick={() => onChange({...state, open:expanded ? '' : entry.id})}>
              <span className="qdx-text">{entry.text}</span>
              <span className="qdx-meta">{entry.scene}{label && <> · {label}</>}{entry.status === 'paused' && ' · 已暂停'}</span>
              <span className="qdx-chevron"><Icon name="chevron-right" size={12}/></span>
            </button>
            <button type="button" className="qd-icon-btn qdx-delete" title="删除经验" aria-label={'删除经验：'+entry.text}
              onClick={() => { setDeleteError(''); setDeleting(entry); }}><Icon name="trash" size={16}/></button>
          </div>
          {expanded && <div className="qdx-source" id={uid+entry.id}><ExperienceDetail entry={entry} linkFor={linkFor} openSource={openSource}/></div>}
        </li>;
      })}</ul>}
    {pages > 1 && <nav className="qdx-paging" aria-label="经验分页">
      <button type="button" disabled={current === 1} data-qdx-page="prev" onClick={() => {focusPage.current=true; onChange({...state,page:current-1,open:''});}}><Icon name="chevron-left" size={12}/>上一页</button>
      <span>{current} / {pages}</span>
      <button type="button" disabled={current === pages} data-qdx-page="next" onClick={() => {focusPage.current=true; onChange({...state,page:current+1,open:''});}}>下一页<Icon name="chevron-right" size={12}/></button>
    </nav>}
    </div>}
    {deleting && createPortal(<ConfirmDialog destructive title="删除经验？" subject={deleting.text}
      text="这条经验将从目录和后续提醒中移除，来源记录会保留。" confirmLabel="删除经验"
      busy={deleteBusy} error={deleteError} onClose={() => setDeleting(undefined)} onConfirm={() => void confirmDelete()}/>, sheet.current?.closest('dialog')??document.body)}
  </section>;
}
