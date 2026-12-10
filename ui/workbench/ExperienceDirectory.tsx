import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { listExperiences, reviseExperience, subscribeExperiences, type ExperienceEntry, type ExperienceSource } from '../../src/data/experienceStore';
import { NoteAnswerChart, readNoteChart } from '../../src/components/knowledge/NoteAnswerChart';
import { Icon } from '../../src/components/ui/Icon';
import './experience-directory.css';

const pageSize = 12;
const baseScenes = ['住宿', '交通', '会议', '报价', '交付'];
const sourceFilters = ['我交代的', '我保存的 AI 建议', '任务中发现', '我的笔记'];
const aliases = [['退订', '取消', '退房政策'], ['订房', '饭店', '旅馆', '酒店', '住宿'], ['换站', '换乘', '转车', '接驳'], ['会议', '开会'], ['报价', '比价', '价格'], ['交付', '验收']];
export type DirectoryState = { query: string; scene: string; owner: string; projectId: string; page: number; open: string };
export const initialDirectory: DirectoryState = { query: '', scene: '', owner: '', projectId: '', page: 1, open: '' };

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
function MarkedText({text, query}: {text: string; query: string}) {
  const words = query.trim().split(/\s+/).filter(Boolean).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp('(' + words.join('|') + ')', 'gi'));
  return <>{parts.map((part, index) => index % 2 ? <mark key={index}>{part}</mark> : <Fragment key={index}>{part}</Fragment>)}</>;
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
  projects: {id: string; name: string}[];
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

export function ExperienceDirectory({state, onChange, projects, linkFor, openSource}: Props) {
  const {query, scene, owner, page, open} = state;
  const scopeAllowed = !state.projectId || projects.some(p => p.id === state.projectId);
  const scope = scopeAllowed ? state.projectId : '';
  const [loaded, setLoaded] = useState<{scope: string; rows: ExperienceEntry[]}>();
  const [failed, setFailed] = useState<{scope: string; message: string}>();
  const [retry, setRetry] = useState(0);
  const sheet = useRef<HTMLElement>(null);
  const restore = useRef(open);
  const focusPage = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const uid = useId();
  useEffect(() => {
    let latest = 0;
    const refresh = async () => {
      const request = ++latest;
      try {
        const rows = await listExperiences({projectId: scope || undefined});
        if (request === latest) {
          setLoaded({scope, rows: rows.filter(e => e.status !== 'withdrawn' && (e.scope === 'device' || e.projectId === scope))});
          setFailed(undefined);
        }
      } catch (cause) {
        if (request === latest) setFailed({scope, message: cause instanceof Error ? cause.message : '经验暂时无法读取。'});
      }
    };
    const stop = subscribeExperiences(() => void refresh());
    void refresh();
    return () => { latest++; stop(); };
  }, [scope, retry]);
  const rows = loaded?.scope === scope ? loaded.rows : undefined;
  const scenes = useMemo(() => Array.from(new Set([...baseScenes, ...(rows ?? []).map(row => row.scene).filter(Boolean)])), [rows]);
  const queryMatches = useMemo(() => (rows ?? []).filter(entry => findText(entry, normalize(query))), [rows, query]);
  const represented = useMemo(() => new Set(queryMatches.filter(entry => !scene || entry.scene === scene)
    .flatMap(entry => entry.sources.map(sourceLabel))), [queryMatches, scene]);
  const owners = [...sourceFilters, ...(['我保存的选段','任务记录'] as const).filter(label => represented.has(label))];
  const effectiveOwner = owners.includes(owner) ? owner : '';
  useEffect(() => {
    if (rows && owner !== effectiveOwner) onChange({...state, owner:'', page:1, open:''});
  }, [rows, owner, effectiveOwner, state, onChange]);
  const relevant = useMemo(() => effectiveOwner
    ? queryMatches.filter(entry => entry.sources.some(s => sourceLabel(s) === effectiveOwner)) : queryMatches, [effectiveOwner, queryMatches]);
  const found = scene ? relevant.filter(entry => entry.scene === scene) : relevant;
  const pages = Math.max(1, Math.ceil(found.length/pageSize));
  const current = Math.min(page, pages);
  const visible = found.slice((current-1)*pageSize, current*pageSize);
  useLayoutEffect(() => {
    if (!rows) return;
    const buttons = Array.from(sheet.current?.querySelectorAll<HTMLButtonElement>('[data-qdx-row]') ?? []);
    const button = focusPage.current ? buttons[0] : buttons.find(b => b.dataset.qdxRow === restore.current);
    if (button) {button.focus({preventScroll:true}); button.scrollIntoView({block:'nearest'});}
    restore.current = '';
    focusPage.current = false;
  }, [rows, current]);
  function filter(change: Partial<DirectoryState>) {
    onChange({...state, page:1, open:'', ...change});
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
    <div className="qdx-sheet"><div className="qdx-bar">
      <div className="qdx-search"><Icon name="search" size={16}/>
        <input type="search" aria-label="搜索经验" placeholder="搜索经验、关键词或来源" data-qdx-search ref={search}
          value={query} onChange={event => filter({query:event.target.value})} onKeyDown={event => {if (event.key === 'Escape') filter({query:''});}}/>
        {query && <button type="button" aria-label="清除搜索" onClick={() => {filter({query:''}); search.current?.focus();}}><Icon name="close" size={14}/></button>}
      </div>
      <div className="qdx-owner">
        {projects.length > 0 && <select aria-label="经验范围" value={scope} onChange={event => filter({projectId:event.target.value, scene:''})}>
          <option value="">设备经验</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        <select aria-label="按来源筛选" data-qdx-owner value={effectiveOwner} onChange={event => filter({owner:event.target.value})}>
          <option value="">全部来源</option>{owners.map(name => <option key={name}>{name}</option>)}</select>
      </div>
    </div><div className="qdx-facetbar"><span className="qdx-label">适用场景</span>
      <div className="qdx-facets" role="group" aria-label="适用场景">{['',...scenes].map(item =>
        <button type="button" key={item} data-qdx-scene={item || '全部'} aria-pressed={item === scene} onClick={() => filter({scene:item})}>{item || '全部'}</button>)}</div>
      {rows && <span className="qdx-match" aria-live="polite" data-qdx-count>{found.length} 条</span>}
    </div>
    {failed?.scope === scope ? <div className="qdx-zero" role="alert">{failed.message} <button type="button" onClick={() => setRetry(retry+1)}>重试</button></div>
      : !rows ? <p className="qdx-zero" role="status">正在读取经验…</p>
      : !found.length ? <div className="qdx-zero"><p>{rows.length ? '没有相符的经验。' : '还没有经验。可以在笔记或 AI 回答里选中一句话，记为经验。'}</p>
        {rows.length > 0 && <div>{scene && relevant.length > 0 && <button type="button" onClick={() => filter({scene:''})}>在全部场景中查找（{relevant.length}）</button>}
        <button type="button" onClick={() => {filter({scene:'',owner:'',query:''}); search.current?.focus();}}>清除条件</button></div>}</div>
      : <ul className="qdx-list" aria-label="经验条目">{visible.map(entry => {
        const expanded = open === entry.id;
        const label = entry.sources[0] && sourceLabel(entry.sources[0]);
        return <li className="qdx-item" key={entry.id}>
          <button type="button" className="qdx-row" data-qdx-row={entry.id} aria-expanded={expanded} aria-controls={expanded ? uid+entry.id : undefined}
            onClick={() => onChange({...state, open:expanded ? '' : entry.id})}>
            <span className="qdx-text"><MarkedText text={entry.text} query={query}/></span>
            <span className="qdx-meta">{entry.scene}{label && <> · {label}</>}{entry.status === 'paused' && ' · 已暂停'}</span>
            <span className="qdx-chevron"><Icon name="chevron-right" size={12}/></span>
          </button>
          {expanded && <div className="qdx-source" id={uid+entry.id}><ExperienceDetail entry={entry} linkFor={linkFor} openSource={openSource}/></div>}
        </li>;
      })}</ul>}
    {pages > 1 && <nav className="qdx-paging" aria-label="经验分页">
      <button type="button" disabled={current === 1} data-qdx-page="prev" onClick={() => {focusPage.current=true; onChange({...state,page:current-1,open:''});}}><Icon name="chevron-left" size={12}/>上一页</button>
      <span>{current} / {pages}</span>
      <button type="button" disabled={current === pages} data-qdx-page="next" onClick={() => {focusPage.current=true; onChange({...state,page:current+1,open:''});}}>下一页<Icon name="chevron-right" size={12}/></button>
    </nav>}
    </div>
  </section>;
}
