import {previewTitle} from './previewText';
import './list-review.css';
import './project-inbox-review.css';
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import {studioPlaces,subjectCover} from '../../src/data/travelStudio';
import {Picture} from './studio/Pictures';
import {StudioStart} from './studio/StudioStart';
import { NoteThumbnail } from '../../src/components/knowledge/NoteThumbnail';
import { Icon } from '../../src/components/ui/Icon';
import { cardText, readableNoteLines } from './libraryText';
import { DirectoryCard } from './DirectoryCard';
import { NoteCoverPicker } from './NoteCoverPicker';
import { DirectoryHeader } from './DirectoryTitle';

type Row = { note: KnowledgeNote; draftAt?: string; at: string; group: string; label: string };

const dateGroups = ['今天', '昨天', '更早'];

function LibraryCard({entry,badge,onOpen,onDelete}:{
  entry:Row;badge:ReactNode;onOpen:(id:string)=>void;onDelete:(note:KnowledgeNote)=>void;
}) {
  const {note,at,label,draftAt}=entry;
  const description = useId();
  const photo=useMemo(()=>!note.coverId&&note.studio?.kind==='travel'&&!note.body.includes('](attachment:')
    ?subjectCover(studioPlaces(note.studio),note.studio.seed)?.photo:undefined,[note.coverId,note.studio,note.body]);
  const lines=useMemo(()=>readableNoteLines(note.body),[note.body]);
  const title=note.title.trim()||'未命名';
  const summary=cardText(lines.join(' '),100);
  return <li className="qr-library-row">
    <DirectoryCard className="qr-library-link" data-library-id={note.id} onClick={()=>onOpen(note.id)}
      aria-label={title} title={title} aria-describedby={description+' '+description+'-receipts'} heading={previewTitle(title)}
      pictureClassName="qr-card-media" picture={photo?<span aria-hidden="true" className="qd-note-thumbnail has-picture">
        <Picture photos={[photo]} alt=""/></span>:<NoteThumbnail note={note}/>}
      summaryId={description} summary={summary}
      metadata={<><time dateTime={at}>{draftAt && '草稿 · '}{label}</time><span id={description+'-receipts'}>{badge}</span></>}
    />
    <NoteCoverPicker noteId={note.id} title={title} original={note.coverId}/>
    <button type="button" className="qr-library-delete" aria-label={'删除笔记「'+title+'」'} title="删除笔记"
      onClick={()=>onDelete(note)}><Icon name="trash" size={15}/></button>
  </li>;
}

export function LibraryReview({ entries, onCreate, onOpen, onDelete, badge, returnId, mode, onMode, experience }: {
  mode: 'notes'|'experience'; onMode: (mode: 'notes'|'experience') => void; experience: (searchSlot: HTMLElement | null) => ReactNode;
  entries: Row[]; onCreate: () => void; onOpen: (id: string) => void;
  onDelete: (note: KnowledgeNote) => void; badge: (note: KnowledgeNote) => ReactNode; returnId?: string;
}) {
  const index = useRef<HTMLElement>(null);
  const restoreId = useRef(returnId);
  const [searchSlot, setSearchSlot] = useState<HTMLSpanElement | null>(null);
  const groups = dateGroups
    .map(name => ({ name, cards: entries.filter(entry => entry.group === name) }))
    .filter(section => section.cards.length);
  useLayoutEffect(() => {
    const id = restoreId.current;
    if (!id || mode !== 'notes') return;
    restoreId.current = undefined;
    const card = index.current?.querySelector<HTMLButtonElement>('[data-library-id="' + CSS.escape(id) + '"]');
    (card ?? index.current?.querySelector<HTMLButtonElement>('.qr-new-note'))?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'nearest' });
  }, [entries, mode]);

  const createButton = <button type="button" className="qr-new-note qr-primary-action" onClick={onCreate}><Icon name="plus" size={16}/>新建笔记</button>;
  return <section className="qr-library-page" aria-labelledby="qr-library-title" ref={index}>
    <DirectoryHeader title="笔记库" icon="pencil" id="qr-library-title" center={<div className="qd-library-mode qd-header-controls" role="group" aria-label="笔记库视图">
      <button type="button" aria-pressed={mode === 'notes'} onClick={() => onMode('notes')}>笔记</button>
      <button type="button" aria-pressed={mode === 'experience'} onClick={() => onMode('experience')}>经验</button>
    </div>}>
      {mode === 'experience' && <span className="qr-experience-search-slot" ref={setSearchSlot}/>}
      {createButton}
    </DirectoryHeader>
    {mode === 'experience' ? experience(searchSlot) :
    <div className="qr-library-collection" aria-label="全部笔记">
      <StudioStart open={onOpen}/>
      {groups.map(({name, cards}) => <section className="qr-library-section" key={name}
        aria-label={name + '的笔记'}>
        <h2>{name}<small>{cards.length}</small></h2>
        <ul className="qr-library-list qdir-cards">{cards.map(entry => <LibraryCard key={entry.note.id}
          entry={entry} badge={badge(entry.note)} onOpen={onOpen} onDelete={onDelete}/>)}</ul>
      </section>)}
    </div>}
  </section>;
}
