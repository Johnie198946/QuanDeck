import {photoKnowledge} from '../../src/data/photoBrief';
import { useSurfaceChange } from '../../src/components/ui/surfaceMotion';
import type {Snapshot} from '../../src/data/types';
import {scheduleEntries} from '../../src/data/agendaSchedule';
import {occurrences} from '../../src/data/scheduleOccurrence';
import {dateInZone} from '../../src/data/timeline';
import {useScheduleClock} from '../../src/components/schedule/useScheduleClock';
import {previewTitle} from './previewText';
import './list-review.css';
import './ink-library.css';
import './project-inbox-review.css';
import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import {travelStage} from '../../src/data/travelStudio';
import {directoryCover} from '../../src/data/tripPictureScope';
import {setLibraryFavorite} from '../../src/data/knowledgeStore';
import {travelDay} from '../../src/data/travelTime';
import {Picture} from './studio/Pictures';
import {StudioStart} from './studio/StudioStart';
import { NoteThumbnail } from '../../src/components/knowledge/NoteThumbnail';
import { Icon } from '../../src/components/ui/Icon';
import { viewportObserver } from '../../src/components/ui/viewport';
import { cardText, readableNoteLines } from './libraryText';
import { prepareEditor } from '../../src/components/knowledge/DeferredNoteViews';
import { DirectoryCard } from './DirectoryCard';
import { NoteCoverPicker } from './NoteCoverPicker';
import { DirectoryHeader } from './DirectoryTitle';

type Row = { note: KnowledgeNote; draftAt?: string; at: string; group: string; label: string };

const filters=['全部','梳理中','已成稿','收藏'] as const;
function isDraft({note,draftAt}:Row) {
  const stage=travelStage(note);
  if(stage)return !!draftAt||stage!=='旅行手册';
  return !!draftAt||!!note.studio&&!note.studio.turns.some(t=>t.applied)&&!note.studio.manual&&!note.projectTripPlan;
}

function tripDates(plan:KnowledgeNote['projectTripPlan']) {
  if(!plan?.days.length)return '';
  const start=travelDay(plan.schedule?.startDate,0);
  const end=travelDay(start,plan.days.length-1);
  const month=(v:string)=>Number(v.slice(5,7))+' 月 ';
  const day=(v:string)=>Number(v.slice(8))+' 日';
  const dates=start?month(start)+day(start)+(start===end?'':' – '+month(end)+day(end)):'';
  return (dates?dates+' · ':'')+plan.days.length+' 天';
}

const observeRow=viewportObserver('800px',100);
// Returning to the directory should not parse the same long Markdown again.
// Keep only the short preview for the lifetime of the library's note object.
const previews = new WeakMap<KnowledgeNote, {body:string; summary:string}>();
function previewSummary(note:KnowledgeNote) {
  const cached = previews.get(note);
  if (cached?.body === note.body) return cached.summary;
  const summary = cardText(readableNoteLines(note.body).join(' '), 100);
  previews.set(note, {body:note.body,summary});
  return summary;
}

function LibraryCard({entry,eager,badge,onOpen,onDelete,onError}:{
  entry:Row;eager:boolean;badge:(note:KnowledgeNote)=>ReactNode;onOpen:(id:string)=>void;onDelete:(note:KnowledgeNote)=>void;onError:(error:string)=>void;
}) {
  // Keep the actual button and card dimensions for keyboard navigation,
  // scroll restoration and find-in-page. Only build nearby previews/controls.
  const row=useRef<HTMLLIElement>(null);
  const [near,setNear]=useState(false);
  const [focused,setFocused]=useState(false);
  const [picking,setPicking]=useState(false);
  const [busy,working]=useState(false);
  useEffect(()=>{
    if(!eager&&row.current)return observeRow(row.current,setNear);
  },[eager]);
  const detailed=eager||near||focused||picking||busy;
  const marked=entry.note.libraryStarred===true;
  async function mark(){
    working(true);onError('');
    try{await setLibraryFavorite(entry.note.id,!marked)}
    catch{onError('收藏状态未保存，请重试。')}
    finally{working(false)}
  }
  const {note,at,label}=entry;
  const description = useId();
  const photo=useMemo(()=>detailed&&!note.coverId&&note.studio?.kind==='travel'&&!note.body.includes('](attachment:')
    ?directoryCover(note.studio,note.projectTripPlan):undefined,[detailed,note.coverId,note.studio,note.projectTripPlan,note.body]);
  const summary=detailed?previewSummary(note):undefined;
  const title=note.title.trim()||'未命名';
  const ink=note.studio?.kind==='travel'?'trip':note.studio?.format==='工作汇报'?'office':note.studio?.format==='研究报告'?'study':'note';
  const travel=detailed&&ink==='trip'?note.projectTripPlan:undefined;
  const dates=tripDates(travel);
  const start=travelDay(travel?.schedule?.startDate,0);
  const glyph=ink==='trip'?'map':ink==='study'?'chart':ink==='office'?'list-bullets':'pencil';
  const kind=detailed&&(travelStage(note)||(isDraft(entry)?'梳理中':note.studio?.format||'笔记'));
  return <li className="qr-library-row" data-art={ink} ref={row} data-deferred={!detailed||undefined}
    onFocusCapture={()=>setFocused(true)} onBlurCapture={event=>{
      if(!event.currentTarget.contains(event.relatedTarget))setFocused(false);
    }}>
    <DirectoryCard {...prepareEditor} className="qr-library-link" data-library-id={note.id} onClick={()=>onOpen(note.id)}
      aria-label={title} title={title} aria-describedby={detailed?description+' '+description+'-receipts':undefined}
      heading={detailed?<><Icon name={glyph} size={16}/><span className="qr-recent-title">{previewTitle(title)}</span></>:title}
      pictureClassName={detailed?'qr-card-media':'qr-card-media qr-still-life'} picture={detailed&&<>{photo?<span aria-hidden="true" className="qd-note-thumbnail has-picture">
        <Picture photos={photo.photos} local={photo.local} alt=""/></span>:<NoteThumbnail note={note}/>}
        {travel&&<span className="qr-ink-pass"><Icon name={start?'calendar':'map'} size={13}/>{kind==='旅行手册'&&start?start.slice(5).replace('-','/')+' 出发':kind}</span>}</>}
      summaryId={description} summary={summary}
      metadata={detailed?<>{dates?<span className="qr-recent-dates" title={label}>{entry.draftAt && '草稿 · '}{dates}</span>:<time dateTime={at}>{kind} · {label}</time>}<span id={description+'-receipts'}>{badge(note)}</span></>:label}
    />
    {detailed&&<>
    <button type="button" className="qr-mark" disabled={busy} aria-pressed={marked} title={marked?'取消收藏':'收藏笔记'}
      aria-label={(marked?'取消收藏':'收藏笔记')+'「'+title+'」'} onClick={mark}><Icon name="bookmark" size={16}/></button>
    <NoteCoverPicker noteId={note.id} title={title} original={note.coverId} onOpenChange={setPicking}/>
    <button type="button" className="qr-library-delete" aria-label={'删除笔记「'+title+'」'} title="删除笔记"
      onClick={()=>onDelete(note)}><Icon name="trash" size={15}/></button>
    </>}
  </li>;
}

export type LibraryView = 'start'|'notes'|'experience';

export function LibraryReview({ openGuide,projects,notes,onDesk,entries, onCreate, onOpen, onDelete, badge, returnId, mode, onMode, experience }: {
  notes:KnowledgeNote[];
  projects:Snapshot[];onDesk?:(view:'projects'|'schedule')=>void;
  mode: LibraryView; onMode: (mode: LibraryView) => void; experience: (searchSlot: HTMLElement | null) => ReactNode;
  openGuide:(id:string)=>void; entries: Row[]; onCreate: () => void; onOpen: (id: string) => void;
  onDelete: (note: KnowledgeNote) => void; badge: (note: KnowledgeNote) => ReactNode; returnId?: string;
}) {
  const [query,search]=useState('');
  const [tab,select]=useState<typeof filters[number]>('全部');
  const [message,notify]=useState('');
  const clock=useScheduleClock(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone,today=dateInZone(clock,zone);
  const showStart=mode==='start';
  const index = useSurfaceChange<HTMLElement>(showStart ? 0 : mode === 'experience' ? 2 : 1, 'page');
  const matchesList = useSurfaceChange<HTMLUListElement>(filters.indexOf(tab), 'panel');
  const showDesk=showStart&&!!onDesk;
  const daily=useMemo(()=>showDesk?occurrences(scheduleEntries(notes,projects),today,today,zone):[],[showDesk,notes,projects,today,zone]);
  function changeView(next:boolean){
    search('');select('全部');notify('');onMode(next?'notes':'start');
    window.scrollTo(0,0);
    requestAnimationFrame(()=>index.current?.querySelector<HTMLElement>(next?'.qr-new-note':'.qds-prompt textarea')?.focus({preventScroll:true}));
  }
  const filter=useDeferredValue(query.trim().toLocaleLowerCase());
  const restoreId = useRef(returnId);
  const [searchSlot, setSearchSlot] = useState<HTMLSpanElement | null>(null);
  const tiles=useMemo(()=>{
    if(mode==='experience')return [];
    // NotesPage already sorted by draft time or last edit, most recent first.
    const rows=showStart?entries:entries.filter(entry=>{
      const n=entry.note;
      if(tab==='收藏'?!n.libraryStarred:tab!=='全部'&&isDraft(entry)!==(tab==='梳理中'))return false;
      return !filter||n.title.toLocaleLowerCase().includes(filter)||n.body.toLocaleLowerCase().includes(filter)||
        photoKnowledge(n.studio).toLocaleLowerCase().includes(filter)||
        n.studio?.turns.some(t=>(t.question+' '+(t.result?.shape.answer||'')).toLocaleLowerCase().includes(filter));
    });
    return rows.map((entry,i)=><LibraryCard key={entry.note.id} entry={entry} eager={i<12} badge={badge}
      onError={notify} onOpen={onOpen} onDelete={onDelete}/>);
  },[entries,showStart,mode,tab,filter,badge,onOpen,onDelete]);
  useLayoutEffect(() => {
    const id = restoreId.current;
    if (!id || mode !== 'notes') return;
    restoreId.current = undefined;
    const card = index.current?.querySelector<HTMLButtonElement>('[data-library-id="' + CSS.escape(id) + '"]');
    (card ?? index.current?.querySelector<HTMLButtonElement>('.qr-new-note'))?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'nearest' });
  }, [entries, mode]);

  const createButton = <button type="button" className="qr-new-note qr-primary-action" {...prepareEditor} onClick={onCreate}><Icon name="plus" size={16}/>新建笔记</button>;
  if(showStart)return <section className="qr-library-page qr-record-page" aria-label="帮你记" ref={index}>
    <div className="qr-ink-main">
      <StudioStart notes={notes} open={onOpen} openGuide={openGuide}/>
      {onDesk&&<div className="qr-ink-entries">
        <button type="button" onClick={()=>onDesk('schedule')}><Icon name="calendar" size={17}/><strong>日程待办</strong>
          <small>{Number(today.slice(5,7))} 月 {Number(today.slice(8))} 日{daily.length?' · '+daily.filter(v=>v.entry.done).length+'/'+daily.length:''}</small><Icon name="chevron-right" size={14}/></button>
        <button type="button" onClick={()=>onDesk('projects')}><Icon name="folder" size={17}/><strong>项目成果</strong><small>{projects.filter(p=>!p.project.deletedAt).length} 个项目</small><Icon name="chevron-right" size={14}/></button>
      </div>}
      <header><h2>{entries.length?'继续上次的想法':'从一篇笔记开始'}</h2>
        <div className="qr-ink-actions">
          {!!entries.length&&<button type="button" onClick={onCreate} aria-label="新建笔记" title="新建空白笔记">
            <Icon name="plus" size={16}/><span>新建<span>笔记</span></span>
          </button>}
          <button type="button" onClick={()=>changeView(true)}>笔记库 <Icon name="chevron-right" size={15}/></button>
        </div></header>
      <ul className="qr-ink-cards qdir-cards">
        {tiles}
        {!entries.length&&<li><button type="button" className="qr-ink-add" {...prepareEditor} onClick={onCreate}><Icon name="plus" size={20}/>新建空白笔记</button></li>}
      </ul>
      {message&&<p role="alert">{message}</p>}
    </div>
  </section>;
  const back=<button type="button" className="qr-back-start" onClick={()=>changeView(false)}><Icon name="pencil" size={15}/>帮你记</button>;
  if(mode==='experience')return <section className="qr-library-page" aria-labelledby="qr-library-title" ref={index}>
    <DirectoryHeader title="笔记库" icon="pencil" id="qr-library-title" center={<div className="qd-library-mode qd-header-controls" role="group" aria-label="笔记库视图">
      <button type="button" aria-pressed="false" onClick={()=>onMode('notes')}>笔记</button>
      <button type="button" aria-pressed="true">经验</button>
    </div>}>
      <span className="qr-experience-search-slot" ref={setSearchSlot}/>
      {back}{createButton}
    </DirectoryHeader>
    {experience(searchSlot)}
  </section>;
  return <section className="qr-library-page qr-record-page" aria-labelledby="qr-library-title" ref={index}>
    <div className="qr-ink-main qr-book-index">
      <div className="qr-book-head">
        <h1 id="qr-library-title">笔记库</h1>
        {back}<button type="button" className="qr-back-start" onClick={()=>onMode('experience')}><Icon name="bulb" size={16}/>经验</button>
        {createButton}
      </div>
      <div className="qr-book-filter" role="group" aria-label="筛选笔记">
        {filters.map(k=><button type="button" key={k} aria-pressed={tab===k} onClick={()=>select(k)}>{k}</button>)}
        <label className="qr-filter-note"><Icon name="search" size={16}/><input value={query} type="search" aria-label="搜索笔记" onChange={e=>search(e.target.value)} placeholder="搜索标题、正文和对话"/></label>
      </div>
      {message&&<p role="alert">{message}</p>}
      {tiles.length?<ul ref={matchesList} className="qr-library-list qr-ink-cards qdir-cards" aria-label={tab+'笔记'}>{tiles}</ul>:
        <p role="status">{filter?'没有找到匹配的笔记':tab==='收藏'?'还没有收藏。点击封面上的书签，笔记就会出现在这里。':tab==='全部'?'还没有笔记':'还没有'+tab+'的笔记'}</p>}
    </div>
  </section>;
}
