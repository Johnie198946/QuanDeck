import {BackButton,type BackAction} from '../ui/BackButton';
import {noteChatActivity} from '../../data/projections/chatTasks';
import {taskAppointments} from '../../data/projections/progressTargets';
import {pendingOutlineCounts} from '../../data/projectOutlines';
import {pruneNoteMaps} from '../../../ui/workbench/map/noteMapSession';
import type { NotePosition } from './useNoteTabPosition';
import { isAnalysisNoteId } from '../../../ui/workbench/projectAnalysisNotes';
import { isProjectWorkingNote } from '../../../ui/workbench/projectWorkingNotes';
import { ExperienceDirectory, initialDirectory } from '../../../ui/workbench/ExperienceDirectory';
import type { ExperienceSource } from '../../data/experienceStore';
import { LibraryReview, type LibraryView } from "../../../ui/workbench/libraryReview";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { WorkspaceTarget } from '../../data/workspaceQuestion';
import type { KnowledgeLibrary, KnowledgeNote, NoteSelection } from '../../data/knowledgeNotes';
import { DeleteNoteDialog } from './DeleteNoteDialog';
import { deleteKnowledgeNote, purgeDeletedNoteFiles } from '../../data/knowledgeStore';
import { Icon } from '../ui/Icon';
import { useHomeClock } from '../homepage/homeClock';
import { useVisibleClock } from '../ui/useVisibleClock';
import { blankNote, discardNoteDraft, noteDraftFiles, flushDraft, noteDraftSession, unpublishedNotes, unsavedEditTime } from './noteDraft';
import type { OpenNoteReceipt } from './NoteReceiptMarks';
import { projectNoteActivity, unreadReceiptCount } from '../../data/noteReceipts';
import type { Snapshot } from '../../data/types';
import {unreadTripCount} from '../../data/projections/tripUpdates';
import {inStudio,stopStudio} from '../../data/studioStore';
import {readDiscovery,visitDiscovery,watchDiscovery} from '../../data/discoveryStore';

import { ProjectWorkingEditor, UnifiedNote } from './DeferredNoteViews';
import type { NoteDraft } from './NoteEditor';

const clockTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const calendarDate = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
function listDate(value: string, today: Date, yesterday: Date) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return { group: '更早', label: '日期未知' };
  if (date.toDateString() === today.toDateString()) return { group: '今天', label: clockTime.format(date) };
  if (date.toDateString() === yesterday.toDateString()) return { group: '昨天', label: clockTime.format(date) };
  return { group: '更早', label: (today.getFullYear() === date.getFullYear() ? calendarDate : fullDate).format(date) };
}

function ReceiptBadge({count}:{count:number}) {
  return count > 0 ? <span className="qnr-badge" aria-label={count+'条未读回执'}>{count>99?'99+':count}</span> : null;
}

export type NoteDestination = {view: LibraryView};
type NoteLocation = {
  destination: NoteDestination;
  view: LibraryView;
  selected?: string;
  returnId?: string;
  sourceNote?: ExperienceSource;
};

export function NotesWorkspace({ backAction, tripSources,onDesk,destination, library, onOpenWorkspaceSource, target, progressId, workId, answerId, todoId, lineIndex, quote, selection, initialDraft, error, projects, onOpenReceipt }: { backAction?: BackAction; tripSources?:boolean; onDesk?:(view:'projects'|'schedule')=>void; destination:NoteDestination; onOpenWorkspaceSource:(target:WorkspaceTarget)=>void; selection?: NoteSelection; projects: Snapshot[]; onOpenReceipt: OpenNoteReceipt; library: KnowledgeLibrary; target?: string | null; progressId?:string; workId?:string; answerId?: string; todoId?: string; lineIndex?: number; quote?: string; initialDraft?: NoteDraft; error?: string }) {
  const lastPosition=useRef<NotePosition|undefined>(undefined);
  const [location, move] = useState<NoteLocation>({destination,view:destination.view,selected:target ?? undefined});
  // A fresh navigation takes precedence on the first render, including when
  // React reveals a hidden editor. A source-page return keeps the same request.
  const here: NoteLocation = location.destination === destination ? location : {destination,view:destination.view};
  const {selected, sourceNote, view:libraryMode, returnId} = here;
  const [directory, setDirectory] = useState(initialDirectory);
  const answerPassage = useMemo(() => sourceNote?.answerId && sourceNote.selection ? {answerId:sourceNote.answerId, selection:sourceNote.selection} : undefined, [sourceNote]);
  const [staged, setStaged] = useState<{ note: KnowledgeNote; draft?: NoteDraft }>();
  const [latest, setLatest] = useState<KnowledgeNote>();
  const [firstSheet,setFirstSheet] = useState(blankNote);
  const [draftRevision,refreshDraftList]=useState(0);
  useEffect(()=>{
    const changed=()=>refreshDraftList(value=>value+1);
    window.addEventListener('quandeck:note-draft-list',changed);
    return ()=>window.removeEventListener('quandeck:note-draft-list',changed);
  },[]);
  const [deleting,setDeleting]=useState<KnowledgeNote>();
  const [cleanupError,setCleanupError]=useState(false);
  const deletionIds=useMemo(()=>new Set(library.deletedNoteIds),[library.deletedNoteIds]);
  const seenDeletions=useRef(new Set<string>());
  useLayoutEffect(()=>{
    for(const id of deletionIds) if(!seenDeletions.current.has(id)){
      seenDeletions.current.add(id);
      pruneNoteMaps(id);
      const pending=noteDraftFiles(id);
      if(pending.length) void deleteKnowledgeNote(id,pending).catch(()=>setCleanupError(true));
      discardNoteDraft(id);
    }
    if(deletionIds.has(firstSheet.id)) setFirstSheet(blankNote());
  },[deletionIds,firstSheet.id]);
  const cleanup=useCallback(()=>{setCleanupError(false);void purgeDeletedNoteFiles().catch(()=>setCleanupError(true));},[]);
  const cleanupKey=JSON.stringify(library.orphanedNoteFiles??[]);
  useEffect(()=>{if(cleanupKey!=='[]') cleanup();},[cleanupKey,cleanup]);
  const today = useHomeClock(projects);
  const {receipts, tasksByNote} = useMemo(() => projectNoteActivity(projects,library.notes,today.getTime()),[projects,library.notes,today]);
  const seenDraft = useRef<NoteDraft | undefined>(undefined);
  useLayoutEffect(() => {
    if (!initialDraft || seenDraft.current === initialDraft) return;
    seenDraft.current = initialDraft;
    const note = blankNote();
    // Seeding a draft publishes to the directory. Do it before mounting the editor.
    noteDraftSession(note, false, initialDraft.text);
    move({destination,view:'notes',selected:note.id});
    setStaged({ note, draft: initialDraft });
  }, [initialDraft,destination]);
  const saved = useMemo(() => {
    const notes = new Map(library.notes.map(note => [note.id, note]));
    if (latest && !deletionIds.has(latest.id) && !notes.has(latest.id)) notes.set(latest.id, latest);
    return notes;
  },[library.notes, latest, deletionIds]);
  // The desktop editor replaces the directory. Updates to an open saved note
  // don't need to merge every draft, sort the library or format its dates.
  const savedSelection=selected?saved.get(selected):undefined;
  const previewId=selected&&!savedSelection&&!deletionIds.has(selected)?selected:undefined;
  const preview=useSyncExternalStore(watchDiscovery,()=>readDiscovery(previewId));
  useLayoutEffect(()=>previewId?visitDiscovery(previewId,()=>{void stopStudio(previewId).catch(()=>{})}):undefined,[previewId]);
  const opened = savedSelection??preview;
  // Recheck scratch drafts on navigation too. A hidden page can miss draft
  // events while its effects are disconnected.
  const visible = useMemo(() => opened ? [] : [...saved.values(), ...unpublishedNotes(new Set([...saved.keys(),...deletionIds]))]
    .map(note => {
      const draftAt = unsavedEditTime(note.id);
      return { note, draftAt, at: draftAt ?? note.updatedAt };
    })
    .sort((a, b) => b.at.localeCompare(a.at)), [opened,saved,deletionIds,draftRevision,destination,selected,libraryMode]);
  const chosen = opened ?? visible.find(row => row.note.id === selected)?.note ?? (staged && !deletionIds.has(staged.note.id) && selected === staged.note.id ? staged.note : visible[0]?.note) ?? firstSheet;
  const create = () => {
    const note = blankNote();
    move({destination,view:'notes',selected:note.id});
    setStaged({ note });
  };

  const inEditor = !!selected && chosen.id === selected;
  const showDirectory = !inEditor && libraryMode !== 'experience';
  const entries = useMemo(() => {
    if (!showDirectory) return [];
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const rows = [];
    for (const row of visible) {
      if (isProjectWorkingNote(row.note) || isAnalysisNoteId(row.note.id)) continue;
      rows.push({...row,...listDate(row.at,today,yesterday)});
      if (libraryMode === 'start' && rows.length === 6) break;
    }
    return rows;
  }, [showDirectory,visible,libraryMode,today]);
  const outlineCounts = useMemo(() => showDirectory ? pendingOutlineCounts(projects) : undefined, [projects, showDirectory]);
  const badge = useCallback((note:KnowledgeNote) => <ReceiptBadge count={unreadTripCount(note)+unreadReceiptCount(receipts.get(note.id), note.readReceiptIds)+(outlineCounts?.get(note.id)??0)}/>, [receipts,outlineCounts]);
  const showLibrary = () => move({destination,view:libraryMode==='experience'?'experience':'notes',returnId:chosen.id});
  function sourceLink(source: ExperienceSource) {
    if (source.aggregated) return;
    const project = source.projectId && projects.find(s => s.project.id === source.projectId && !s.project.deletedAt);
    if (source.projectId && !project) return;
    if (source.noteId) {
      const original = saved.get(source.noteId);
      if (!original || original.archivedAt || (source.answerId && !original.expansions.some(a => a.id === source.answerId))) return;
      return source.answerId ? '打开原回答' : '打开原笔记';
    }
    if (project && source.taskId && project.tasks[source.taskId] && !project.collaboration?.tasks[source.taskId]?.archived) return '打开原任务';
  }
  function openSource(source: ExperienceSource) {
    if (!sourceLink(source)) return;
    if (source.noteId) openFromLibrary(source.noteId, source);
    else if (source.projectId && source.taskId) onOpenWorkspaceSource({page:'projects',id:source.projectId, taskId:source.taskId});
  }
  const openFromLibrary = useCallback((id: string, source?: ExperienceSource) => {
    move({destination,view:libraryMode==='experience'?'experience':'notes',selected:id,returnId:id,sourceNote:source});
    window.scrollTo(0, 0);
  }, [destination,libraryMode]);
  const unified=!isAnalysisNoteId(chosen.id)&&!isProjectWorkingNote(chosen);
  const chatActivity=useMemo(()=>{
    if(!unified||!inEditor||chosen.studio?.kind==='travel')return;
    return noteChatActivity(chosen,projects,receipts.get(chosen.id)??[]);
  },[unified,inEditor,chosen,projects,receipts]);
  const minute=useVisibleClock(60000,!!chatActivity?.rows.length);
  const activity=useMemo(()=>chatActivity && {...chatActivity,
    appointments:chatActivity.rows.length?taskAppointments(projects,library.notes,minute):undefined},
  [chatActivity,projects,library.notes,minute]);
  const sourceBack=chosen.id===target?backAction:undefined;
  const backControl=sourceBack ? <BackButton {...sourceBack}/> :
    <button type="button" className="qr-note-back" aria-label="返回笔记库" title="返回笔记库" onClick={showLibrary}>
      <Icon name="chevron-left" size={15}/>
    </button>;
  const editor = {
    lastPosition: !sourceNote && chosen.id!==target ? lastPosition : undefined,
    backControl, embedded: unified,
    initialAnswerId: sourceNote?.noteId === chosen.id ? sourceNote.answerId : chosen.id === target ? answerId : undefined,
    answerPassage: sourceNote?.noteId === chosen.id ? answerPassage : undefined,
    library, onOpenWorkspaceSource, projects, linkedTasks: tasksByNote.get(chosen.id),
    receiptAnchors: receipts.get(chosen.id), onOpenReceipt,
    selection: sourceNote?.noteId === chosen.id && !sourceNote.answerId ? sourceNote.selection : chosen.id === target ? selection : undefined,
    targetTodo: chosen.id === target ? todoId : undefined,
    targetLine: chosen.id === target ? lineIndex : undefined,
    quote: chosen.id === target ? quote : undefined,
    note: chosen, isSaved: saved.has(chosen.id),
    initialDraft: staged?.note.id===chosen.id ? staged.draft : undefined, onSaved: setLatest,
  };
  const preferred=!chosen.studio||!saved.has(chosen.id)||!!sourceNote||
    chosen.id===target&&!!(workId||answerId||todoId||lineIndex!==undefined||selection||quote)||!!unsavedEditTime(chosen.id);
  const hasWork=!!(chosen.annotations?.length||chosen.expansions.length||chosen.todos?.length||
    tasksByNote.get(chosen.id)?.length||receipts.get(chosen.id)?.length||chosen.ideaFlow);
  return <>
    {error && <p className="qd-knowledge-message" role="status">{error}</p>}
    {cleanupError && <p role="status" className="qd-knowledge-message">笔记附件尚未清理完。 <button type="button" onClick={cleanup}>重试清理</button></p>}
    {deleting && <DeleteNoteDialog note={deleting} close={()=>setDeleting(undefined)} deleted={()=>{
      if(latest?.id===deleting.id)setLatest(undefined);
      if(staged?.note.id===deleting.id)setStaged(undefined);
      if(selected===deleting.id)showLibrary();
      setDeleting(undefined);
    }}/>}
    {!inEditor ? <LibraryReview openGuide={id=>onOpenWorkspaceSource({page:'projects',id,guide:true})} projects={projects} notes={library.notes} onDesk={onDesk}
      mode={libraryMode} onMode={view=>move({destination,view})} experience={searchSlot => <ExperienceDirectory projects={projects} searchSlot={searchSlot} state={directory} onChange={setDirectory}
        openSource={openSource} linkFor={sourceLink}/>}
      entries={entries} returnId={libraryMode === 'notes' ? returnId : undefined} onOpen={openFromLibrary}
      onDelete={setDeleting} badge={badge}
      onCreate={() => { create(); window.scrollTo(0, 0); }}
    /> : unified ?
      <UnifiedNote editor={editor} discovery={!!preview} backLabel={sourceBack?.label} tripReceipts={receipts.get(chosen.id)} tripSources={chosen.id===target&&tripSources} key={chosen.id} openNote={openFromLibrary} progressId={chosen.id===target?progressId:undefined}
        library={library} note={inStudio(chosen)} back={sourceBack?.onClick??showLibrary}
        formatting={{openDestination:onOpenWorkspaceSource,preferred,hasWork,workId:chosen.id===target?workId:undefined,focusTodo:chosen.id===target?todoId:undefined,activity,openReceipt:onOpenReceipt,flush:()=>flushDraft(noteDraftSession(chosen,saved.has(chosen.id)),true)}}/>
      :
      <div className="qd-knowledge-split qd-notebook qr-library-editor">
        <ProjectWorkingEditor key={chosen.id} {...editor}/>
    </div>}
  </>;
}
