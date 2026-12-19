import type {Snapshot} from '../../src/data/types';
import {scheduleEntries} from '../../src/data/agendaSchedule';
import {occurrences} from '../../src/data/scheduleOccurrence';
import {dateInZone} from '../../src/data/timeline';
import {useScheduleClock} from '../../src/components/schedule/useScheduleClock';
import {previewTitle} from './previewText';
import './list-review.css';
import './ink-library.css';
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

function LibraryCard({entry,badge,onOpen,onDelete,recent=false}:{
  recent?:boolean;
  entry:Row;badge:ReactNode;onOpen:(id:string)=>void;onDelete:(note:KnowledgeNote)=>void;
}) {
  const {note,at,label,draftAt}=entry;
  const description = useId();
  const photo=useMemo(()=>!note.coverId&&note.studio?.kind==='travel'&&!note.body.includes('](attachment:')
    ?subjectCover(studioPlaces(note.studio),note.studio.seed)?.photo:undefined,[note.coverId,note.studio,note.body]);
  const lines=useMemo(()=>readableNoteLines(note.body),[note.body]);
  const title=note.title.trim()||'未命名';
  const summary=cardText(lines.join(' '),100);
  const ink=note.studio?.kind==='travel'?'trip':note.studio?.format==='工作汇报'?'office':note.studio?.format==='研究报告'?'study':'note';
  return <li className="qr-library-row" data-art={recent?ink:undefined}>
    <DirectoryCard className="qr-library-link" data-library-id={note.id} onClick={()=>onOpen(note.id)}
      aria-label={title} title={title} aria-describedby={description+' '+description+'-receipts'} heading={<>{recent&&<Icon name={note.studio?.kind==='travel'?'map':'pencil'} size={17}/>}{previewTitle(title)}</>}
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

export function LibraryReview({ indexRequested,projects,onDesk,entries, onCreate, onOpen, onDelete, badge, returnId, mode, onMode, experience }: {
  indexRequested?:boolean;projects:Snapshot[];onDesk?:(view:'projects'|'schedule')=>void;
  mode: 'notes'|'experience'; onMode: (mode: 'notes'|'experience') => void; experience: (searchSlot: HTMLElement | null) => ReactNode;
  entries: Row[]; onCreate: () => void; onOpen: (id: string) => void;
  onDelete: (note: KnowledgeNote) => void; badge: (note: KnowledgeNote) => ReactNode; returnId?: string;
}) {
  const index = useRef<HTMLElement>(null);
  const [all,openAll]=useState(!!indexRequested||!!returnId);
  const [query,search]=useState('');
  const clock=useScheduleClock(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone,today=dateInZone(clock,zone);
  const daily=useMemo(()=>occurrences(scheduleEntries(entries.map(e=>e.note),projects),today,today,zone),[entries,projects,today,zone]);
  const only=projects.filter(p=>!p.project.deletedAt);
  const showStart=mode==='notes'&&!all;
  useLayoutEffect(()=>{
    openAll(!!indexRequested||!!returnId);
    const back=(event:Event)=>{if(!(event instanceof CustomEvent))openAll(!!indexRequested)};
    window.addEventListener('quandeck:workbench-open-library',back);
    return ()=>window.removeEventListener('quandeck:workbench-open-library',back);
  },[indexRequested,returnId]);
  function changeView(next:boolean){
    openAll(next);search('');onMode('notes');
    window.scrollTo(0,0);
    requestAnimationFrame(()=>index.current?.querySelector<HTMLElement>(next?'.qr-new-note':'.qds-prompt textarea')?.focus({preventScroll:true}));
  }
  const filter=query.trim().toLocaleLowerCase();
  const matches=!filter?entries:entries.filter(({note:n})=>[n.title,n.body,...n.studio?.turns.map(t=>t.question+' '+(t.result?.shape.answer||''))||[]]
    .some(s=>s.toLocaleLowerCase().includes(filter)));
  const restoreId = useRef(returnId);
  const [searchSlot, setSearchSlot] = useState<HTMLSpanElement | null>(null);
  const groups = dateGroups
    .map(name => ({ name, cards: matches.filter(entry => entry.group === name) }))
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
  if(showStart)return <section className="qr-library-page qr-record-page" aria-label="帮你记" ref={index}>
    <div className="qr-ink-main">
      <StudioStart open={onOpen}/>
      {onDesk&&<div className="qr-ink-entries">
        <button type="button" onClick={()=>onDesk('schedule')}><Icon name="calendar" size={17}/><strong>日程待办</strong>
          <small>{Number(today.slice(5,7))} 月 {Number(today.slice(8))} 日{daily.length?' · '+daily.filter(v=>v.entry.done).length+'/'+daily.length:''}</small><Icon name="chevron-right" size={13}/></button>
        <button type="button" onClick={()=>onDesk('projects')}><Icon name="folder" size={17}/><strong>项目成果</strong><small>{only.length} 个项目</small><Icon name="chevron-right" size={13}/></button>
      </div>}
      <header><h2>{entries.length?'继续上次的想法':'从一篇笔记开始'}</h2>
        <button type="button" onClick={()=>changeView(true)}>笔记库 <Icon name="chevron-right" size={14}/></button></header>
      <ul className="qr-ink-cards qdir-cards">
        {[...entries].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,6).map(entry=><LibraryCard key={entry.note.id}
          entry={entry} badge={badge(entry.note)} recent onOpen={onOpen} onDelete={onDelete}/>)}
        {!entries.length&&<li><button type="button" className="qr-ink-add" onClick={onCreate}><Icon name="plus" size={20}/>新建空白笔记</button></li>}
      </ul>
    </div>
  </section>;
  return <section className="qr-library-page" aria-labelledby="qr-library-title" ref={index}>
    <DirectoryHeader title="笔记库" icon="pencil" id="qr-library-title" center={<div className="qd-library-mode qd-header-controls" role="group" aria-label="笔记库视图">
      <button type="button" aria-pressed={mode === 'notes'} onClick={() => onMode('notes')}>笔记</button>
      <button type="button" aria-pressed={mode === 'experience'} onClick={() => onMode('experience')}>经验</button>
    </div>}>
      {mode === 'experience' && <span className="qr-experience-search-slot" ref={setSearchSlot}/>}
      <button type="button" className="qr-back-start" onClick={()=>changeView(false)}><Icon name="pencil" size={15}/>帮你记</button>
      {createButton}
    </DirectoryHeader>
    {mode === 'experience' ? experience(searchSlot) :
    <div className="qr-library-collection" aria-label="全部笔记">
      <label className="qr-filter-note"><Icon name="search" size={16}/><input value={query} type="search" aria-label="搜索笔记" onChange={e=>search(e.target.value)} placeholder="搜索标题、正文和对话"/></label>
      {!groups.length&&<p>{filter?'没有找到匹配的笔记':'还没有笔记'}</p>}
      {groups.map(({name, cards}) => <section className="qr-library-section" key={name}
        aria-label={name + '的笔记'}>
        <h2>{name}<small>{cards.length}</small></h2>
        <ul className="qr-library-list qdir-cards">{cards.map(entry => <LibraryCard key={entry.note.id}
          entry={entry} badge={badge(entry.note)} onOpen={onOpen} onDelete={onDelete}/>)}</ul>
      </section>)}
    </div>}
  </section>;
}
