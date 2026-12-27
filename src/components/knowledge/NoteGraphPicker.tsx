import { useId, useRef, useState, type ReactNode } from 'react';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import { saveNoteGraphLinks } from '../../data/knowledgeStore';
import { Icon } from '../ui/Icon';
import {ReviewDialogFrame} from '../../../ui/workbench/ReviewDialogFrame';
import '../../../ui/workbench/review-search.css';
import './note-graph-picker.css';

type Props = {
  notes: KnowledgeNote[];
  onClose: () => void;
  title?: string;
  caption?: string;
  details?: ReadonlyMap<string,string>;
  preview?: ReactNode;
  onCreate?: () => void;
  disabled?: boolean;
  error?: string;
} & ({root: KnowledgeNote; initialIds: string[]; onUpdated: () => void} | {root?: undefined; onPick: (id: string) => void});

export function NoteGraphPicker(props: Props) {
  const {notes, onClose, root, disabled, preview, details} = props;
  const detailId = useId();
  const [initial] = useState(() => new Set(props.root ? props.initialIds : []));
  const [chosen, setChosen] = useState(() => new Set(initial));
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const saving = useRef(false);
  const query = search.trim().normalize('NFKC').toLocaleLowerCase();
  const candidates = notes.filter(n => n.id !== root?.id &&
    [n.title,details?.get(n.id)].some(value=>value?.normalize('NFKC').toLocaleLowerCase().includes(query)));
  const added = [...chosen].filter(id => !initial.has(id)).length;
  const removed = [...initial].filter(id => !chosen.has(id)).length;
  async function save() {
    if (!props.root || saving.current || !added && !removed) return;
    saving.current = true;
    setBusy(true);
    setIssue('');
    try {
      await saveNoteGraphLinks(props.root.id,[...initial],[...chosen]);
      props.onUpdated();
    } catch (cause) {
      setIssue(cause instanceof Error ? cause.message : '保存失败，请重试');
    } finally { saving.current = false; setBusy(false); }
  }
  return <ReviewDialogFrame className="qd-note-picker" title={props.title ?? (root ? '关联其他图谱' : '选择中心笔记')}
    close={onClose} caption={props.caption} busy={busy || disabled} focusAnswer>
    {preview && <div className="qd-note-picker-preview" data-excerpt={details ? true : undefined}>{preview}</div>}
    {root && <p className="qd-note-picker-preview">为《{root.title}》勾选直接关联的笔记。更新后，两篇笔记都能看到这条连线。</p>}
    <div className="qr-search-input">
      <Icon name="search" size={17}/>
      <input type="search" aria-label="搜索笔记" placeholder={details ? '搜索笔记标题或所属项目' : '搜索笔记标题'}
        value={search} disabled={busy || disabled} onChange={e => setSearch(e.target.value)}
        onKeyDown={event=>{
          if (!details || event.key!=='ArrowDown' || event.nativeEvent.isComposing || !candidates.length) return;
          event.preventDefault();
          event.currentTarget.closest('dialog')?.querySelector<HTMLButtonElement>('.qd-note-picker-choices button')?.focus();
        }}/>
      {search && <button type="button" aria-label="清空搜索" disabled={busy || disabled} onClick={event=>{
        setSearch('');
        event.currentTarget.parentElement?.querySelector('input')?.focus();
      }}><Icon name="close" size={14}/></button>}
    </div>
    <div className="qr-search-results qd-note-picker-choices" aria-label="可选笔记">
      {candidates.map((n,i) => root ? <label key={n.id}><input type="checkbox" aria-label={n.title} checked={chosen.has(n.id)} disabled={busy || disabled} onChange={event => {
        const checked = event.target.checked;
        setChosen(previous => {const next = new Set(previous); if (checked) next.add(n.id); else next.delete(n.id); return next;});
      }}/><span>{n.title}<small>{n.body.trim().slice(0,64)}</small></span></label>
        : <button key={n.id} type="button" disabled={disabled} aria-label={details ? n.title : undefined}
          aria-describedby={details ? detailId+i : undefined}
          onKeyDown={event=>{
            if (!details || event.nativeEvent.isComposing || !['ArrowDown','ArrowUp'].includes(event.key)) return;
            event.preventDefault();
            const row = event.currentTarget;
            const next = event.key==='ArrowDown' ? row.nextElementSibling :
              row.previousElementSibling ?? row.closest('dialog')?.querySelector('input[type=search]');
            if (next instanceof HTMLElement) next.focus();
          }}
          onClick={() => {if (!props.root) props.onPick(n.id);}}>
          <Icon name="bookmark" size={17}/><span>{n.title}{details && <small id={detailId+i} title={details.get(n.id)}>{details.get(n.id)}</small>}</span><Icon name="arrow-right" size={14}/>
        </button>)}
      {!candidates.length && <p>{search ? '没有匹配的笔记' : root ? '还没有其他可关联的笔记' : '暂无可选笔记'}</p>}
    </div>
    {(issue || props.error) && <p className="qd-note-picker-error" role="alert">{issue || props.error}</p>}
    <footer className="qd-note-picker-footer">{root && <small role="status">{added || removed ? [added && ('新增 '+added+' 篇'),removed && ('解除 '+removed+' 篇')].filter(Boolean).join(' · ') : '已关联 '+initial.size+' 篇'}</small>}
      <button type="button" className="qd-note-picker-cancel" disabled={busy || disabled} onClick={onClose}>取消</button>
      {props.onCreate && <button type="button" className="qr-primary-action" disabled={disabled} onClick={props.onCreate}>新建笔记</button>}
      {root && <button type="button" className="qr-primary-action" disabled={busy || disabled || !added && !removed} onClick={() => void save()}>{busy ? '正在保存…' : '更新图谱'}</button>}</footer>
  </ReviewDialogFrame>;
}
