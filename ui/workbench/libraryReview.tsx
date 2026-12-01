import { useId, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import { NoteThumbnail } from '../../src/components/knowledge/NoteThumbnail';
import { Icon } from '../../src/components/ui/Icon';
import { cardText, readableNoteLines } from './libraryText';
import { useNoteCover } from './coverStore';
import { NoteCoverPicker } from './NoteCoverPicker';
import { DirectoryTitle } from './DirectoryTitle';

type Row = { note: KnowledgeNote; draftAt?: string; at: string; group: string; label: string };

const dateGroups = ['今天', '昨天', '更早'];

function NoteCardCover({ note }: { note: KnowledgeNote }) {
  const cover=useNoteCover(note.coverId);
  return <span className="qr-card-media" aria-hidden="true">
    {cover
      ? <img className="qr-card-photo" src={cover} alt="" loading="lazy" decoding="async"/>
      : <NoteThumbnail note={note}/>}
  </span>;
}

function LibraryCard({entry,badge,onOpen,onDelete}:{
  entry:Row;badge:ReactNode;onOpen:(id:string)=>void;onDelete:(note:KnowledgeNote)=>void;
}) {
  const {note,at,label,draftAt}=entry;
  const description = useId();
  const lines=useMemo(()=>readableNoteLines(note.body),[note.body]);
  const title=note.title.trim()||'未命名';
  const summary=cardText(lines.join(' '),100);
  return <li className="qr-library-row">
    <button type="button" className="qr-library-link" data-library-id={note.id} onClick={()=>onOpen(note.id)}
      aria-label={title} title={title} aria-describedby={description+' '+description+'-receipts'}>
      <span className="qr-card-cover">
        <NoteCardCover note={note}/>
        <span className="qr-card-copy">
          <span className="qr-card-caption">
            <strong>{title}</strong>
            <span id={description+'-receipts'}>{badge}</span>
          </span>
          <span className="qr-card-description" id={description}>
            {summary && <span className="qr-card-summary">{summary}</span>}
            <small className="qr-card-time">{draftAt && '草稿 · '}<time dateTime={at}>{label}</time></small>
          </span>
        </span>
      </span>
    </button>
    <NoteCoverPicker noteId={note.id} title={title} original={note.coverId}/>
    <button type="button" className="qr-library-delete" aria-label={'删除笔记「'+title+'」'} title="删除笔记"
      onClick={()=>onDelete(note)}><Icon name="trash" size={15}/></button>
  </li>;
}

export function LibraryReview({ entries, group, onGroup, controls, onCreate, onOpen, onDelete, badge, returnId }: {
  entries: Row[]; group: string; onGroup: (group: string) => void; controls: ReactNode; onCreate: () => void; onOpen: (id: string) => void;
  onDelete: (note: KnowledgeNote) => void; badge: (note: KnowledgeNote) => ReactNode; returnId?: string;
}) {
  const index = useRef<HTMLElement>(null);
  const restoreId = useRef(returnId);
  const groups = dateGroups.filter(name => group === '全部' || name === group)
    .map(name => ({ name, cards: entries.filter(entry => entry.group === name) }))
    .filter(section => section.cards.length);
  useLayoutEffect(() => {
    const id = restoreId.current;
    if (!id) return;
    const destination = entries.find(entry => entry.note.id === id)?.group;
    if (group !== '全部' && destination && destination !== group) {
      onGroup(destination);
      return;
    }
    restoreId.current = undefined;
    const card = index.current?.querySelector<HTMLButtonElement>('[data-library-id="' + CSS.escape(id) + '"]');
    (card ?? index.current?.querySelector<HTMLButtonElement>('.qr-new-note'))?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'nearest' });
  }, [group, entries, onGroup]);

  const createButton = <button type="button" className="qr-new-note qr-primary-action" onClick={onCreate}><Icon name="plus" size={16}/>新建笔记</button>;
  return <section className="qr-library-page" aria-labelledby="qr-library-title" ref={index}>
    <div className="qr-library-head">
      <DirectoryTitle id="qr-library-title" icon="pencil">笔记库</DirectoryTitle>
      <div className="qr-library-actions">
      {controls}
      <select className="qr-library-date-filter" aria-label="笔记时间分类" value={group}
        onChange={event => onGroup(event.target.value)}>
        {['全部', ...dateGroups].map(name => <option key={name} value={name}>{name}</option>)}
      </select>
      {entries.length > 0 && createButton}
      </div>
    </div>
    <div className="qr-library-collection" aria-label={group === '全部' ? '全部笔记' : group + '的笔记'}>
      {groups.map(({name, cards}) => <section className="qr-library-section" key={name}
        aria-label={name + '的笔记'}>
        <h2>{name}<small>{cards.length}</small></h2>
        <ul className="qr-library-list">{cards.map(entry => <LibraryCard key={entry.note.id}
          entry={entry} badge={badge(entry.note)} onOpen={onOpen} onDelete={onDelete}/>)}</ul>
      </section>)}
      {!groups.length && <section className="qr-library-empty">
        <span className="qr-library-empty-icon" aria-hidden="true"><Icon name="pencil" size={25}/></span>
        <h2>{entries.length ? '这个时间段还没有笔记' : '写下第一篇笔记'}</h2>
        {entries.length
          ? <button type="button" className="qr-library-show-all" onClick={() => onGroup('全部')}>查看全部笔记<Icon name="chevron-right" size={14}/></button>
          : <><p>在这里收集文字、图片和附件。</p>{createButton}</>}
      </section>}
    </div>
  </section>;
}
