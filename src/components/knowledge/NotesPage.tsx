import {BackButton,type BackAction} from '../ui/BackButton';
import {AnswerSources} from './AnswerSources';
import {EditScheduleTodo} from '../../../ui/workbench/ScheduleTodoComposer';
import {scheduleEntries,type AgendaEntry} from '../../data/agendaSchedule';
import {TaskDispositionDialog} from '../projects/TaskDispositionButton';
import {noteChatActivity} from '../../data/projections/chatTasks';
import {taskAppointments} from '../../data/projections/progressTargets';
import {linkedTasks as taskIndex,canReopenTask,type LinkedTask} from '../../data/projections/taskLinks';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';
import {ProjectChoices} from '../projects/ProjectChoices';
import {OutlineInbox} from '../projects/OutlineReview';
import {pendingOutlineCounts} from '../../data/projectOutlines';
import {ProgressButton} from '../../../ui/workbench/ProjectProgress';
import {AnswerCollection, AnswerBookmark} from './AnswerBookmark';
import {AnswerDelete} from './AnswerDelete';
import questionLimits from '../../../desktop/app/question-limits.json';
import type { ReceiptPassage } from './receiptPassage';
import {SaveReceiptFlight} from './TravelReceiptContent';
import {saveReceiptFlightInBody} from '../../../ui/workbench/NoteBlocks';
import { applyReceiptBodyAction, receiptTodo } from './receiptBodyAction';
import { ReceiptNote,ReceiptFlightLookup } from '../results/receiptMarkdownSections';
import {originalReceiptFlight} from '../../data/noteFlightReferences';
import {pruneNoteMaps} from '../../../ui/workbench/map/noteMapSession';
import { useNoteTextDrop } from './useNoteTextDrop';
import { useNoteRevisionEdit } from './useNoteRevisionEdit';
import { useNoteTabPosition } from './useNoteTabPosition';
import { AnalysisHeaderPortal } from '../../../ui/workbench/AnalysisHeaderPortal';
import { analysisNoteId, isAnalysisNoteId } from '../../../ui/workbench/projectAnalysisNotes';
import { isProjectWorkingNote } from '../../../ui/workbench/projectWorkingNotes';
import {clipMap} from '../../data/maps/tripClipGeography';
import { notePlaces, setNoteItinerary } from '../../data/maps/readingPlace';
import { insertGalleryReference,uploadGalleryPictures } from '../../../ui/workbench/GalleryUpload';
import { hasPictureAI } from '../../data/pictureAI';
import { organizeNotePictures } from '../../data/organizeNotePictures';
import { findIdeaPassage } from '../../../ui/workbench/NoteBlocks';
import {ideaInputContext,ideaRunsForNote} from '../../data/noteIdeaFlow';
import {useNoteIdeaFlow} from './useNoteIdeaFlow';
import {IdeaWires} from './NoteIdeaConnections';
import { NoteReading } from '../../../ui/workbench/NoteReading';
import { ReviewAnswers } from "../../../ui/workbench/ReviewAnswers";
import { previewAnswerSelection } from "../../data/answerAnchor";
import { cleanPreviewAnswer } from "../../../ui/workbench/previewReply";
import { ReviewNoteLead, ReviewNoteWhen } from "../../../ui/workbench/ReviewNoteHeader";
import { ExperienceDirectory, initialDirectory } from '../../../ui/workbench/ExperienceDirectory';
import { AnswerExperienceSelection, type IdeaExcerpt } from './AnswerExperienceSelection';
import { captureExperience, type ExperienceSource } from '../../data/experienceStore';
import { hashText } from '../../data/contentHash';
import { LibraryReview } from "../../../ui/workbench/libraryReview";
import { selectedTodoLine } from '../../../ui/workbench/selectedTodoLine';
import { NoteAnswerCopyButton } from './NoteAnswerCopyButton';
import type { NoteTableSizes } from '../../data/noteTableSizes';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { inboxRows, inboxRowStatus, inboxTaskTitle } from '../../data/projections/agentInboxData';
import { readProductReminderActions } from '../../data/productAttention';
import { NoteWorkspaceAnswer } from './NoteWorkspaceAnswer';
import type { WorkspaceTarget } from '../../data/workspaceQuestion';
import { NoteResultTray } from './NoteResultTray';
import { NoteAnswerBody } from './NoteAnswerBody';
import { AnswerElapsed, NoteAnswerStatus, SavedAnswerStatus } from './NoteAnswerStatus';
import { desktopHost } from '../../integration/desktop';
import {
  updateNote, sharedNoteText, makeSelection, noteDisplayTitle, locateSelection, noteChanges, noteLinks,
  type KnowledgeLibrary, type KnowledgeNote, type NoteExpansion,
} from '../../data/knowledgeNotes';
import { DeleteNoteDialog } from './DeleteNoteDialog';
import { NoteActionReview } from './NoteActionReview';
import { addNoteTodo, collectNoteSelection, collectReceiptSelection, deleteKnowledgeNote, purgeDeletedNoteFiles, mutateKnowledge, readKnowledge, removeNoteTodo, setNoteTodoCompleted } from '../../data/knowledgeStore';
import { noteProgressRows, projectProgressMarks } from './noteProgressRows';
import { noteDueLabel, noteDueEndsDay, noteTodosForBody } from '../../data/noteTodos';
import { noteDispatchFileChoices,noteQuoteLabel } from '../../data/noteDispatchPictures';
import {noteAnswerTaskSource, selectedTaskText} from '../../data/noteTaskSource';
import { NoteTaskDialog, type NoteSendReceipt, type NoteTaskSource } from './NoteTaskDialog';
import type { OutputAttachment } from '../../data/types';
import { Icon } from '../ui/Icon';
import { useNoteAnnotations } from './useNoteAnnotations';
import { useHomeClock } from '../homepage/homeClock';
import { useVisibleClock } from '../ui/useVisibleClock';
import { NoteWriter, plainNoteBody, type WriterHandle } from './NoteWriter';
import { beginNoteEditVisit, blankNote, discardNoteDraft, noteDraftFiles, editDraft, flushDraft, noteDraftSession, syncSavedNote, unpublishedNotes, uploadNoteFiles, type DraftSession } from './noteDraft';
import { NoteDraftConflictError, saveReviewedDraft, unsavedEditTime } from './noteDraft';
import { NoteReceiptMarks, type OpenNoteReceipt } from './NoteReceiptMarks';
import { receiptSelection, projectNoteActivity, unreadReceiptCount, type NoteTaskLink, type ReceiptAnchor } from '../../data/noteReceipts';
import type { Snapshot } from '../../data/types';
import type { NoteSelection } from '../../data/knowledgeNotes';
import { NoteReader } from './NoteReader';
import {useQuestionSwitcher} from './QuestionSwitcher';
import {useWorkspaceRequest} from '../chat/WorkspaceAssistant';
import { activeNoteQuestion, askLiveExcerpt, askNoteQuestion, useNoteQuestions, noteQuestionState, type ActiveNoteQuestion } from './noteQuestion';
import type { QuestionMaterials } from '../../data/knowledgeNotes';
import { NoteFavoriteDialog } from './NoteFavoriteDialog';
import { NoteSelectionPrompt, NoteFollowUp } from './NoteSelectionPrompt';
import type { SelectedPassage } from './noteSelectionRange';
import { NoteThumbnail, acquireNotePicture, isPreviewableNotePicture } from './NoteThumbnail';
import './notes.css';
import './note-answer.css';

export type NoteDraft = { text: string; files: File[] };
const asError = (error: unknown) => error instanceof Error ? error.message : '操作未完成，请重试';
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
const editedAt = (at: string) => new Date(at).toLocaleString('zh-CN');
const fileStamp = (files: OutputAttachment[]) => files.map(file => file.id).join('|');

function useImageUrls(noteId:string, files:OutputAttachment[], sheet: React.RefObject<HTMLElement | null>) {
  const [urls,setUrls] = useState<ReadonlyMap<string,string>>(new Map());
  const signature = fileStamp(files);
  useEffect(()=>{
    const root=sheet.current?.querySelector<HTMLElement>('.qd-writer-content');
    if (!root) return;
    const pictures = new Map(files.filter(isPreviewableNotePicture).map(file=>[file.id,file]));
    const loaded = new Map<string,string>(), handles = new Map<string,ReturnType<typeof acquireNotePicture>>();
    let active = true;
    const observer = new IntersectionObserver(entries=>{
      for(const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const {noteImage,blockImage}=(entry.target as HTMLImageElement).dataset;
        const id=noteImage||blockImage;
        const file=id && pictures.get(id);
        if (!file || handles.has(file.id)) continue;
        // Large static pictures use a bounded preview. Downloads and clipboard still use the original.
        const size = file.size > 2 * 1024 * 1024 && file.type === 'image/jpeg' ? 'enlarged' : undefined;
        const handle = acquireNotePicture(noteId, file, size);
        handles.set(file.id,handle);
        void handle.url.then(url=>{
          if (!active) return;
          loaded.set(file.id,url);
          setUrls(new Map(loaded));
        }).catch(()=>{});
      }
    },{rootMargin:'250px'});
    function observe(node:Element) {
      if (node.matches('img[data-note-image],img[data-block-image]') && !node.closest('[data-note-file]')) observer.observe(node);
      for (const img of node.querySelectorAll('img[data-note-image],img[data-block-image]')) if (!img.closest('[data-note-file]')) observer.observe(img);
    }
    observe(root);
    const mutations=new MutationObserver(records=>{
      for(const record of records) {
        if (record.type==='attributes') observer.observe(record.target as Element);
        else for(const node of record.addedNodes) if(node instanceof Element) observe(node);
      }
    });
    mutations.observe(root,{subtree:true,childList:true,attributeFilter:['data-note-image','data-block-image']});
    setUrls(old=>old.size ? new Map() : old);
    return ()=>{active=false;observer.disconnect();mutations.disconnect();handles.forEach(handle=>handle.release());};
  },[noteId,signature,sheet]);
  return urls;
}

import {InspectorActions,useSidebar} from '../../../ui/workbench/studio/StudioInspector';
import {unreadTripCount} from '../../data/projections/tripUpdates';
import {StudioWorkspace} from '../../../ui/workbench/studio/StudioWorkspace';
import {inStudio} from '../../data/studioStore';

function NoteEditor({ backControl, embedded = false, note, library, onOpenWorkspaceSource, projects, isSaved, initialDraft, onSaved, initialAnswerId, answerPassage, targetTodo, targetLine, quote, selection, receiptAnchors, linkedTasks, onOpenReceipt }: {
  backControl?: React.ReactNode; embedded?: boolean; library:KnowledgeLibrary; onOpenWorkspaceSource:(target:WorkspaceTarget)=>void;
  selection?: NoteSelection; receiptAnchors?: ReceiptAnchor[]; linkedTasks?: NoteTaskLink[]; onOpenReceipt: OpenNoteReceipt;
  note: KnowledgeNote; projects: Snapshot[]; isSaved: boolean; initialDraft?: NoteDraft; initialAnswerId?: string; answerPassage?: {answerId: string; selection: NoteSelection}; targetTodo?: string; targetLine?: number; quote?: string; onSaved?: (note: KnowledgeNote) => void;
}) {
  const session = useMemo(() => noteDraftSession(note, isSaved, initialDraft?.text), [note.id]);
  const prepareQuestion=useWorkspaceRequest();
  useLayoutEffect(()=>{
    session.prepareQuestion=prepareQuestion;
    return ()=>{delete session.prepareQuestion};
  },[session,prepareQuestion]);
  const beganVisit = useRef(false);
  useLayoutEffect(() => {
    if (!beganVisit.current) {
      beginNoteEditVisit(session);
      beganVisit.current = true;
    }
  }, [session]);
  const view = useSyncExternalStore(session.observe, () => session.view);
  const saved = view.saved ?? (isSaved ? note : undefined);
  const requests = useNoteQuestions(session);
  const pendingAnswers = useMemo(()=>requests.flatMap(r=>r.state.status!=='waiting' && r.state.answer?[r.state.answer]:[]),[requests]);
  const stored = isSaved ? note.expansions : saved?.expansions;
  const storedAnswers = useMemo(() => document.documentElement.dataset.workbench === 'desktop' ? stored?.map(item => {
    const answer = cleanPreviewAnswer(item.answer);
    return answer === item.answer ? item : {...item, answer};
  }) : stored, [stored]);
  const expansions = useMemo(() => [...(storedAnswers ?? []),...pendingAnswers.filter(p=>!storedAnswers?.some(item=>item.id===p.id))],[storedAnswers,pendingAnswers]);
  const [passage, setPassage] = useState<SelectedPassage>();
  const [favoritePassage, setFavoritePassage] = useState<Pick<SelectedPassage, 'selection' | 'label'> | ReceiptPassage | {label:string; excerpt:IdeaExcerpt}>();
  const side=useSidebar();
  const [workRequest,showWork]=useState<import('../../../ui/workbench/ReadingDetailContext').WorkTarget | undefined>(()=>
    initialAnswerId&&note.expansions.some(e=>e.id===initialAnswerId)?{id:'answer:'+initialAnswerId,exact:true}:undefined);
  const [drawerPassage,setDrawerPassage] = useState<SelectedPassage>();
  const [ideaRequest,setIdeaRequest]=useState<Pick<ActiveNoteQuestion,'answerId'|'parentAnswerId'|'question'|'quote'>>();
  const [ideaAnswer,setIdeaAnswer]=useState<{id:string} | undefined>(()=>initialAnswerId ? {id:initialAnswerId} : undefined);
  const linkedAnswerSelection = useMemo(() => {
    const answer = initialAnswerId && note.expansions.find(item => item.id === initialAnswerId);
    return answer ? previewAnswerSelection(note.body, answer) : undefined;
  }, [initialAnswerId, note.body, note.expansions]);
  const [followUpTarget,followUp]=useState<NoteExpansion>();
  const [collectionNotice,notice]=useState<{ids:string[];previous:string[]}>();
  const [agendaReceipt,setAgendaReceipt] = useState<{text:string;todoId?:string}>();
  useEffect(()=>{
    if (!agendaReceipt) return;
    const timer = window.setTimeout(()=>setAgendaReceipt(undefined),6500);
    return ()=>window.clearTimeout(timer);
  },[agendaReceipt]);
  const [taskSource, setTaskSource] = useState<NoteTaskSource>();
  const ideaRuns=useMemo(()=>ideaRunsForNote(projects,note.id),[projects,note.id]);
  const [floatingReceipt,setFloatingReceipt] = useState<NoteSendReceipt>();
  const chatSide=embedded&&side&&!side.travel?side:undefined;
  const dispatchReceipt=chatSide?.sent??floatingReceipt;
  const setDispatchReceipt=chatSide?.announce??setFloatingReceipt;
  const [lastTask,setLastTask] = useState<{projectId:string; taskId:string}>();
  const shared=useMemo(()=>taskIndex(projects),[projects]);
  const [workPassage,recallWork]=useState<NoteSelection>();
  const [editingTodo,editTodo]=useState<AgendaEntry>();
  const [disposal,chooseDisposal]=useState<LinkedTask>();
  const [completion,chooseCompletion]=useState<LinkedTask>();
  const taskLinks = useMemo(() => {
    if (!linkedTasks?.length) return [];
    const projectIds = new Set(linkedTasks.map(task => task.projectId));
    const rows = inboxRows(projects.filter(project => projectIds.has(project.project.id)), undefined, readProductReminderActions());
    const byTask = new Map(rows.map(row => [row.key,row]));
    return linkedTasks.flatMap(task => {
      const row = byTask.get(JSON.stringify([task.projectId,task.taskId]));
      const sharedState=shared.forTask(task.projectId,task.taskId);
      const snapshot=projects.find(p=>p.project.id===task.projectId);
      if(sharedState?.archived||snapshot?.collaboration?.tasks[task.taskId]?.archived)return [];
      return [{...task,snapshot, title:row ? inboxTaskTitle(row) : task.title, status:sharedState?.status??(row ? inboxRowStatus(row) : '已关联')}];
    });
  }, [linkedTasks,projects,shared]);
  const discussionProjects = useMemo(() => projects.map(snapshot => snapshot.project)
    .filter(project => project.id && !project.deletedAt), [projects]);
  const linkedProjectIds = new Set([
    ...(linkedTasks ?? []).map(task => task.projectId),
    ...(note.projectQuotes ?? []).map(quote => quote.projectId),
  ]);
  const linkedProjects = discussionProjects.filter(project => linkedProjectIds.has(project.id));
  const savedProjectChoice = useMemo(() => expansions.reduce<string | undefined>((previous, answer) => answer.noteProjectChoice ?? previous, undefined), [expansions]);
  const defaultQuestionProject = savedProjectChoice ?? (linkedProjects.length === 1 ? linkedProjects[0].id : undefined);
  const currentTask = taskLinks.find(task => task.taskId === lastTask?.taskId && task.projectId === lastTask.projectId) ?? taskLinks[0];
  const showProjects = new Set(taskLinks.map(task => task.projectId)).size > 1;

  useEffect(() => {
    if (!floatingReceipt) return;
    const timer = window.setTimeout(() => setFloatingReceipt(undefined), 12000);
    return () => window.clearTimeout(timer);
  }, [floatingReceipt]);
  function taskLink(task: (typeof taskLinks)[number]) {
    return <button className="qd-linked-note-task" type="button" aria-current={task === currentTask ? 'true' : undefined}
      title={'打开任务「'+task.title+'」'} onClick={event => {
        const details = event.currentTarget.closest('details');
        if (details) details.open = false;
        setLastTask(task); onOpenReceipt(task);
      }}>
      <TaskOwnerMark snapshot={task.snapshot} task={task.snapshot?.tasks[task.taskId]} agent={task.snapshot?.tasks[task.taskId]?.owner==='agent'}/>
      <span className="qd-note-task-title">{showProjects && <span className="qd-note-task-project">{task.projectName} · </span>}{task.title}</span>
      <span className="qd-note-task-status">{task.status}</span>
      <Icon name="chevron-right" size={13}/>
    </button>;
  }
  const todos = useMemo(() => shared.todos(note.id,noteTodosForBody(isSaved ? note : saved ?? note, view.body)), [isSaved, note, saved, view.body,shared]);
  const projectMarks = useMemo(()=>projectProgressMarks(note.id,projects),[note.id,projects]);
  const progressRows = useMemo(()=>noteProgressRows(todos,view.body,projectMarks),[todos,view.body,projectMarks]);
  const noteUpdatedAt = (isSaved ? note : saved ?? note).updatedAt;
  const inlineTodos = useMemo(() => todos.filter(todo => !todo.follows).map(todo=>
    todo.dayEnd === undefined && noteDueEndsDay(todo,noteUpdatedAt) ? {...todo,dayEnd:true} : todo), [todos,noteUpdatedAt]);
  const childTarget = targetTodo && todos.find(todo => todo.id === targetTodo && todo.follows);
  const inlineTarget = childTarget ? inlineTodos.find(todo => todo.lineIndex === childTarget.lineIndex)?.id : targetTodo;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [fileNotice, setFileNotice] = useState('');
  const uploadBatch = useRef(0);
  const shell = useRef<HTMLElement>(null);
  const ideaFlow = useNoteIdeaFlow({noteId:note.id,body:view.body,flow:(isSaved?note:saved)?.ideaFlow,host:shell,
    saveDraft:()=>flushDraft(session,true),
    replaceBody:body=>{localBody.current=undefined;editDraft(session,{body});}});
  const revisionEdit=useNoteRevisionEdit(session,shell);
  const showList=useCallback(()=>showWork({id:'list'}),[]);
  useNoteTextDrop(shell,session,revisionEdit.apply,setFileNotice,showList);
  const writer = useRef<WriterHandle | undefined>(undefined);
  const chooseFiles = useRef<HTMLInputElement>(null);
  const chooseImages = useRef<HTMLInputElement>(null);
  const transcript = useRef<HTMLInputElement>(null);
  const initialFiles = useRef(false);
  const pending = useRef(false);
  const previousRevision = useRef(saved?.revision);
  const localBody = useRef<string | undefined>(undefined);
  const [indexedBody, setIndexedBody] = useState(view.body);
  const sourceBody = localBody.current === view.body ? indexedBody : view.body;
  useEffect(() => {
    if (indexedBody === view.body) return;
    if (localBody.current !== view.body) { setIndexedBody(view.body); return; }
    const timer = window.setTimeout(() => setIndexedBody(view.body), 350);
    return () => window.clearTimeout(timer);
  }, [view.body, indexedBody]);
  const refreshIndex = useCallback(() => {
    if (sourceBody !== view.body) flushSync(() => setIndexedBody(view.body));
  }, [sourceBody, view.body]);
  const questionAnchor=requests.at(-1);
  const reviewAnswers = document.documentElement.dataset.workbench === 'desktop';
  const answerAnchors = useMemo(() => reviewAnswers ? [] :
    [...expansions,...requests], [expansions,requests,reviewAnswers]);
  useNoteAnnotations(shell, sourceBody, answerAnchors);
  const currentFiles = saved?.attachments ?? [];
  const readingFiles = useMemo(() => view.incoming.length
    ? [...new Map([...currentFiles,...view.incoming].map(file=>[file.id,file])).values()] : currentFiles, [currentFiles,view.incoming]);
  const loadedImages = useImageUrls(note.id,currentFiles,shell);
  const imageUrls = useMemo(() => new Map([...session.previews, ...loadedImages]), [session, view, loadedImages]);

  useEffect(() => {
    if (isSaved) syncSavedNote(session, note);
  }, [isSaved, note, session]);

  useEffect(() => {
    if (view.saved && view.saved.revision !== previousRevision.current) {
      previousRevision.current = view.saved.revision;
      onSaved?.(view.saved);
    }
  }, [view.saved, onSaved]);

  const insertAnswer = useCallback(async (id:string) => {
    await flushDraft(session,true);
    refreshIndex();
    const original = session.view.body;
    const blockEnds = Array.from(shell.current?.querySelectorAll<HTMLElement>('[data-note-source] > [data-note-block-end]') ?? [],
      el=>Number(el.dataset.noteBlockEnd));
    const stored = await mutateKnowledge(library=>{
      const current = library.notes.find(row=>row.id===session.noteId);
      const answer = current?.expansions.find(row=>row.id===id);
      if (!current || !answer || session.discarded) throw Error('原回答已移除。');
      if (answer.insertedIntoBodyAt) return;
      if (current.body !== original || session.view.body !== original) throw Error('笔记正文刚刚变化，请再试一次。');
      const selection = previewAnswerSelection(original,answer);
      const at = selection && locateSelection(original,selection);
      const end = at !== undefined && selection
        ? blockEnds.find(end=>end>=at+selection.quote.length) ?? original.length : original.length;
      // Keep both adjoining Markdown blocks intact, including existing blank lines.
      const before = original.slice(0,end), after = original.slice(end);
      const body = (before && before.replace(/\n{0,2}$/, '\n\n')) +
        cleanPreviewAnswer(answer.answer).trim() + (after && after.replace(/^\n{0,2}/, '\n\n'));
      const now = new Date().toISOString();
      const next = updateNote(current,{title:current.title,body,editVisit:session.activeVisit},now);
      answer.insertedIntoBodyAt = now;
      delete (answer as NoteExpansion & {previewInBody?:boolean}).previewInBody;
      library.notes[library.notes.indexOf(current)] = next;
    },session.noteId);
    const next=stored.notes.find(row=>row.id===session.noteId);
    if(next) syncSavedNote(session,next);
  },[refreshIndex,session]);

  const migratedAnswers=useRef(new Set<string>());
  useEffect(()=>{
    if (!reviewAnswers || view.dirty || view.saving || !view.saved) return;
    const legacy = view.saved.expansions.find(answer =>
      (answer as NoteExpansion & {previewInBody?:boolean}).previewInBody &&
      !answer.insertedIntoBodyAt && !migratedAnswers.current.has(answer.id));
    if (!legacy) return;
    // Honour a previous explicit “加入正文” action using the real text insertion.
    migratedAnswers.current.add(legacy.id);
    void insertAnswer(legacy.id).catch(()=>{ /* The original answer is still available in Messages. */ });
  },[insertAnswer,reviewAnswers,view.dirty,view.saving,view.saved]);

  const record = useCallback(() => void flushDraft(session, true).catch(() => {}), [session]);
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === 'hidden') record(); };
    window.addEventListener('pagehide', record);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', record);
      document.removeEventListener('visibilitychange', hidden);
      record();
    };
  }, [record]);

  function addFiles(files: File[], range?: Range, imported?: ReadonlyMap<File,OutputAttachment>, layout?: (images: string[]) => string) {
    const additions:{file:File;url:string;id:string}[]=[];
    if (!files.length || !writer.current) return;
    const batch = ++uploadBatch.current;
    setFileNotice('正在导入 ' + files.length + ' 个文件…');
    const upload = uploadNoteFiles(session,files,(file,url,id)=>additions.push({file,url,id}),
      (from,to)=>{writer.current?.replaceFile(from,to);},imported);
    writer.current.insertFiles(additions,range,layout);
    void upload.then(async failed => {
      const saved = await flushDraft(session, true);
      if (!saved) return;
      const newPictures=additions.flatMap(({id})=>{
        const file=saved.attachments.find(row=>row.id===session.uploadedIds.get(id));
        return file && /^image\//i.test(file.type)?[file.id]:[];
      });
      if(hasPictureAI()&&newPictures.length)void organizeNotePictures(saved.id,newPictures).catch(error=>{
        if(uploadBatch.current===batch)setFileNotice('图片已保存。'+(error instanceof Error?error.message:'请在图库重试整理。'));
      });
      if (uploadBatch.current !== batch) return;
      setFileNotice(failed.length ? '已保存 ' + (files.length - failed.length) + ' 个文件。未导入：' + failed.join('、')
        : '已保存 ' + files.length + ' 个文件。');
    }).catch(() => {
      if (uploadBatch.current === batch) setFileNotice('文件保存尚未完成，请查看笔记保存状态。');
    });
  }

  useEffect(() => {
    if (initialFiles.current || !initialDraft?.files.length) return;
    initialFiles.current = true;
    addFiles(initialDraft.files);
  }, [session, initialDraft]);

  const inspectPassage = useCallback((value?:SelectedPassage)=>{
    if (value?.receipt) {
      const receiptId=value.receipt.receiptSource.receiptId;
      const anchor=receiptAnchors?.find(item=>item.receipts.some(row=>row.id===receiptId));
      const selection=anchor && (receiptSelection(anchor,view.body) ?? anchor.selection);
      if(selection) value={...value,selection};
    }
    setPassage(value);
  },[receiptAnchors,view.body]);

  const dismissPassage = useCallback(() => setPassage(undefined), []);
  const editBody = (body: string, tableSizes?: NoteTableSizes) => { localBody.current = body; editDraft(session, { body, tableSizes }); recallWork(undefined);dismissPassage(); setMessage(''); };
  const setWriter = (handle: WriterHandle) => { writer.current = handle; };

  async function action(operation: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try { await operation(); }
    catch (error) {
      const reason = asError(error);
      setMessage(reason);
      return reason;
    }
    finally { pending.current = false; setBusy(false); }
  }

  async function saveExperience(selection: NoteSelection, label: string, answerId?: string, receipt?:ReceiptPassage) {
    const current = await flushDraft(session, true);
    if (!current || session.discarded) throw Error('来源笔记已关闭，请重新选择。');
    const answer = answerId ? current.expansions.find(item => item.id === answerId) : undefined;
    if (answerId && !answer) throw Error('来源回答已变化，请重新选择。');
    if (!receipt && !answer && locateSelection(current.body, selection) === undefined) throw Error('原文位置已变，请重新选择。');
    const projectIds = new Set<string>();
    if (isProjectWorkingNote(current)) projectIds.add(current.specProjectId);
    if (isAnalysisNoteId(current.id)) {
      const match = projects.find(project => analysisNoteId(project.project.id) === current.id);
      if (!match) throw Error('项目已不可用，请返回原项目查看。');
      projectIds.add(match.project.id);
    }
    if (receipt) projectIds.add(receipt.receiptSource.projectId);
    if (answer?.discussionProjectId) projectIds.add(answer.discussionProjectId);
    for (const read of [answer?.workspace, ...(answer?.additionalReads ?? [])]) {
      for (const row of read?.rows ?? []) if (row.target.page === 'projects') projectIds.add(row.target.id);
    }
    if (projectIds.size > 1) throw Error('这段内容关联多个项目，请在对应项目中选取原话。');
    const [projectId] = projectIds;
    const id = hashText(JSON.stringify([current.id, answerId, selection.offset, selection.quote,...(receipt ? [receipt.receiptSource] : [])]));
    const result = await captureExperience({text:label, mode:'selection', source:{
      id, kind:answer || receipt ? 'ai' : 'note', title:noteDisplayTitle(current.title, current.body), noteId:current.id, projectId, answerId,
      quote:label, selection,...(receipt && {taskId:receipt.receiptSource.taskId,receiptSource:receipt.receiptSource})
    }});
    setAgendaReceipt({text:result.changed ? '已记为经验' : '已在经验中'});
    dismissPassage();
    window.getSelection()?.removeAllRanges();
  }

  function finalizedAttachments(value: string) {
    // Uploads change the Markdown references and the offsets of any text that follows.
    return value.replace(/\(attachment:(pending-[0-9a-f-]+)\)/gi, (ref, id: string) =>
      session.uploadedIds.has(id) ? '(attachment:' + session.uploadedIds.get(id) + ')' : ref);
  }

  async function savedLine(index: number) {
    const expected = session.view.body.split('\n')[index];
    const latest = await flushDraft(session, true);
    if (!latest || !expected?.trim() || latest.body.split('\n')[index] !== finalizedAttachments(expected)) {
      throw new Error('原行已变化，请重新选择');
    }
    return latest;
  }
  async function removeTodo(id:string){
    const link=shared.resolve(note.id,id);
    if(link&&!link.done){
      if(link.single)chooseDisposal(link.single);
      else setMessage('这条待办已拆成多项任务，请先在项目中确认要废止的任务。');
      return;
    }
    await removeNoteTodo(note.id,id);
    setAgendaReceipt({text:'已取消待办，原文已保留'});
  }
  const addTodo = (index: number) => void action(async () => {
    const latest = await savedLine(index);
    const original=latest.todos?.find(todo=>!todo.follows&&todo.lineIndex===index);
    const archived=original&&shared.resolve(latest.id,original.id)?.archived?original.id:undefined;
    const todo = await addNoteTodo(latest.id, index, latest.body,archived);
    const {date,time} = noteDueLabel(todo);
    const [year,month,day] = date.split('-').map(Number);
    const prefix = year === new Date().getFullYear() ? '' : year+'年';
    setAgendaReceipt({todoId:todo.id,text:'已加入日程 · '+prefix+month+'月'+day+'日 '+time});
  });
  async function prepareDispatch(selection: NoteSelection, capturedBody: string, {line, passageText}: {line?: string; passageText?: string} = {}) {
    let stored: KnowledgeNote | undefined;
    let localDraft = false;
    try {
      stored = await flushDraft(session, true);
    } catch (error) {
      if (!(error instanceof NoteDraftConflictError) || session.discarded || error.stored.id !== session.noteId) throw error;
      stored = error.stored;
      localDraft = true;
    }
    if (!stored || session.discarded) throw new Error('来源笔记已不存在，请重新选择');
    const body = localDraft ? session.view.body : stored.body;
    const original = finalizedAttachments(capturedBody);
    const quote = finalizedAttachments(selection.quote);
    if (/\(attachment:pending-[0-9a-f-]+\)/i.test(quote)) throw new Error('选段中的附件还未保存，请重新插入后再发');
    const offset = finalizedAttachments(capturedBody.slice(0, selection.offset)).length;
    const at = original === body && body.slice(offset, offset + quote.length) === quote ? offset
      : locateSelection(body, { quote, offset, before: finalizedAttachments(selection.before), after: finalizedAttachments(selection.after) });
    if (at === undefined) throw new Error('原文位置已变，请重新选择');
    const anchor = makeSelection(body, at, at + quote.length);
    const lineIndex = body.slice(0, at).split('\n').length - 1;
    // On a conflicting version, attach a to-do only if its saved line can also be identified.
    let storedAt: number | undefined = at;
    if (body !== stored.body) {
      const match = locateSelection(stored.body, anchor);
      const storedAnchor = match === undefined ? undefined : makeSelection(stored.body, match, match + quote.length);
      storedAt = storedAnchor && locateSelection(body, storedAnchor) === at ? match : undefined;
    }
    const storedLine = storedAt === undefined ? undefined : stored.body.slice(0,storedAt).split('\n').length - 1;
    const todoId = storedLine !== undefined && quote === stored.body.split('\n')[storedLine]
      ? stored.todos?.find(todo => !todo.follows && !todo.association && todo.lineIndex === storedLine)?.id : undefined;
    setDispatchReceipt(undefined);
    // Use the visible draft's item boundaries when concurrent text could not be saved.
    const pictureNote = localDraft ? {...stored,body,todos:undefined,attachments:[
      ...new Map([...stored.attachments,...(session.view.saved?.attachments ?? []),...session.view.incoming].map(file=>[file.id,file])).values(),
    ]} : stored;
    const pictures = noteDispatchFileChoices(pictureNote,anchor);
    setTaskSource({pictures, draftUrls:new Map(pictures.options.flatMap(file=>{
      const url = !stored.attachments.some(saved => saved.id === file.id) && session.previews.get(file.id);
      return url ? [[file.id,url] as const] : [];
    })), noteId: stored.id, noteTitle: localDraft ? noteDisplayTitle(session.view.title,body) : stored.title,
      text: line ?? selectedTaskText(quote, passageText), lineIndex, selection: anchor, selected: line === undefined, localDraft, todoId,
      sourceDueAt:todoId ? inlineTodos.find(todo=>todo.id===todoId)?.dueAt : undefined,
      sourceDayEnd:todoId ? inlineTodos.find(todo=>todo.id===todoId)?.dayEnd : undefined });
    dismissPassage();
  }

  const sendLine = (lineIndex: number, text: string, expected: string) => action(async () => {
    const body = session.view.body, lines = body.split('\n');
    const line = lines[lineIndex];
    if (!line?.trim() || line !== expected) throw new Error('原行已变化，请重新选择');
    const offset = lines.slice(0,lineIndex).reduce((total,value) => total + value.length + 1, 0);
    await prepareDispatch(makeSelection(body,offset,offset + line.length),body,{line:text});
  });

  const sendSelection = () => action(async () => {
    if (!passage) return;
    if (passage.receipt) {
      const saved=await flushDraft(session,true);
      if (!saved) throw Error('来源笔记已关闭。');
      const source=passage.receipt.receiptSource;
      const anchor=receiptAnchors?.find(item=>item.receipts.some(row=>row.id===source.receiptId));
      if (!anchor) throw Error('该回执已变化，请重新选择。');
      const at=locateSelection(saved.body,passage.selection);
      setDispatchReceipt(undefined);
      setTaskSource({noteId:saved.id,noteTitle:saved.title,text:passage.label,selected:true,
        lineIndex:at===undefined ? anchor.lineIndex : saved.body.slice(0,at).split('\n').length-1,
        selection:anchor.selection ?? receiptSelection(anchor,saved.body),receiptSource:source});
      dismissPassage();
    } else await prepareDispatch(passage.selection,view.body,{passageText:passage.label});
  });

  async function collectSelection(targets: Snapshot['project'][]) {
    if (!favoritePassage || !targets.length) throw Error('请选择收藏项目。');
    const latest = await flushDraft(session, true);
    if (!latest) throw Error('来源笔记已关闭，请重新打开。');
    if ('excerpt' in favoritePassage) {
      const source=favoritePassage.excerpt;
      const label=source.markdown || source.selection.quote;
      const answer=source.answerId && latest.expansions.find(item=>item.id===source.answerId);
      const card=source.ideaId && findIdeaPassage(latest.body,source.ideaId);
      if(!source.live && !answer && (!card || locateSelection(card.idea,source.selection)===undefined))throw Error('来源选段已变化，请重新选择。');
      await mutateKnowledge(library=>{
        const saved=library.notes.find(item=>item.id===latest.id && !item.archivedAt);
        if(!saved)throw Error('来源笔记已关闭。');
        if(!source.live && answer && !saved.expansions.some(item=>item.id===answer.id && item.answer===answer.answer))throw Error('来源回答已变化。');
        if(card && findIdeaPassage(saved.body,source.ideaId!)?.markdown!==card.markdown)throw Error('来源想法已变化。');
        for(const project of targets) {
          const cards=source.whole && !source.live && answer ? answer.travelCards : undefined;
          if(saved.records?.some(record=>record.project?.id===project.id && record.body===label && record.answerSnapshot?.id===source.answerId &&
            JSON.stringify(record.answerSnapshot?.cards)===JSON.stringify(cards)))continue;
          (saved.records ??= []).unshift({id:crypto.randomUUID(), title:label.trim().split('\n')[0].replace(/^#+\s*|\*\*/g,'').slice(0,100), body:label,
            ...(source.answerId && {answerSnapshot:{id:source.answerId,cards,live:source.live}}),
            project:{id:project.id,name:project.name},createdAt:new Date().toISOString()});
        }
      },latest.id);
    } else if ('receiptSource' in favoritePassage) {
      const {receiptSource,body,sectionText}=favoritePassage;
      const places=notePlaces(latest.body);
      const map=clipMap(body,receiptSource,sectionText,places.length===1?places[0].label:undefined);
      await collectReceiptSelection(targets,latest.id,receiptSource,body,map);
    } else await collectNoteSelection(targets, latest.id, favoritePassage.selection, favoritePassage.label);
    notice({ids:targets.map(row=>row.id),previous:(latest.records??[]).map(row=>row.id)});
    setAgendaReceipt({text: targets.length === 1 ? '已收藏到「' + targets[0].name + '」' : '已收藏到 ' + targets.length + ' 个项目'});
    setFavoritePassage(undefined);
    window.getSelection()?.removeAllRanges();
    dismissPassage();
  }

  const share = () => void action(async () => {
    const savedNote = await flushDraft(session, true);
    const latest = savedNote && (await readKnowledge()).notes.find(item => item.id === savedNote.id);
    if (savedNote && !latest) throw new Error('笔记已删除。');
    const title = latest?.title ?? view.title;
    const text = sharedNoteText(plainNoteBody(latest?.body ?? view.body), latest?.expansions ?? []);
    const data = { title, text, noteId: latest?.id };
    if (await desktopHost()?.shareKnowledgeNote?.(data)) return;
    if (navigator.share && (!navigator.canShare || navigator.canShare({ title, text }))) {
      try { await navigator.share({ title, text }); return; }
      catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return; }
    }
    await navigator.clipboard.writeText([title, text].filter(Boolean).join('\n\n'));
    setMessage('已复制笔记');
  });

  function openSource(target:WorkspaceTarget) {
    if(target.page==='notes'){
      const original=target.id===note.id?{...note,body:session.view.body}:library.notes.find(n=>n.id===target.id);
      if(!original){setMessage('这篇原笔记已删除');return;}
      if(target.selection && locateSelection(original.body,target.selection)===undefined){
        setMessage('这段原文已修改，暂时无法定位');return;
      }
    }
    onOpenWorkspaceSource(target);
  }

  function ask(question: string, materials:QuestionMaterials) {
    const selected = drawerPassage ?? passage;
    if (!selected || !question.trim()) return;
    askNoteQuestion(session, selected.selection, selected.pictures ? selected.selection.quote : selected.label, question, selected.receipt ? {...materials,receiptSource:selected.receipt.receiptSource} : materials);
    showQuestion();
    setDrawerPassage(undefined);
    dismissPassage();
  }

  function selectedCard(source:IdeaExcerpt,body=session.view.body) {
    const card=source.ideaId && findIdeaPassage(body,source.ideaId);
    if(!card || locateSelection(card.idea,source.selection)===undefined)throw Error('想法已变化，请重新选择。');
    return {card, anchor:makeSelection(body,card.offset,card.offset+card.markdown.length)};
  }

  function askExcerpt(source:IdeaExcerpt,question:string,materials:QuestionMaterials) {
    if(source.answerId) {
      const parent=stored?.find(item=>item.id===source.answerId);
      const quote=source.selection.quote;
      if(!parent) {
        const request=activeNoteQuestion(session,source.answerId);
        if(!source.live || !request)return;
        const query=question+'\n\n选自正在生成的回答：\n'+quote;
        if(query.length>questionLimits.questionChars){setMessage('所选内容和问题过长，请缩短后重试。');return;}
        askLiveExcerpt(session,request,quote,query,materials);
        if(ideaRequest||ideaAnswer||document.querySelector('.qr-answer-panel[open]'))showQuestion();
        else{
          const next=activeNoteQuestion(session);
          if(next)showWork({id:'answer:'+next.answerId});
        }
        return;
      }
      const followup=parent.receiptSource
        ? question+'\n\n所选回答：\n'+quote
        : question;
      if(followup.length>questionLimits.questionChars) {setMessage('所选内容和问题过长，请缩短后重试。');return;}
      askNoteQuestion(session,parent.selection,quote,followup,
        materials,parent,undefined,undefined,undefined,quote);
      if (ideaRequest || ideaAnswer || document.querySelector('.qr-answer-panel[open]')) showQuestion(parent.id);
      else showWork({id:'answer:'+parent.id});
    } else if(source.ideaId) {
      try {
        const {anchor}=selectedCard(source);
        askNoteQuestion(session,anchor,source.selection.quote,question,
          {...materials,discussionProjectId:materials.discussionProjectId ?? (materials.noteProjectChoice === undefined ? defaultQuestionProject : undefined)},
          undefined,{blockId:source.ideaId},undefined,ideaFlow.inputs(source.ideaId));
        const request=activeNoteQuestion(session);
        if(request)showWork({id:'answer:'+request.answerId});
      } catch(cause) {setMessage(asError(cause));}
    }
  }

  function showQuestion(parentAnswerId?:string) {
    const request = activeNoteQuestion(session);
    if (request) {
      setIdeaAnswer(undefined);
      setIdeaRequest({answerId:request.answerId,question:request.question,quote:request.quote,parentAnswerId:parentAnswerId ?? request.parentAnswerId});
    }
  }

  const importTranscript = (file?: File) => void action(async () => {
    if (!file) return;
    if (file.size > 200000) throw new Error('转写文件过长，请分段导入');
    const text = await file.text();
    if (session.view.body.length + text.length > 49_000) throw new Error('笔记正文过长，请分段导入');
    writer.current?.insertText('\n' + text);
  });

  const todoTarget = useMemo(() => passage && !passage.receipt && !passage.pictures && document.documentElement.dataset.workbench === 'desktop'
    ? selectedTodoLine(passage, view.body) : undefined, [passage, view.body]);
  const existingTodo = inlineTodos.find(item => item.lineIndex === todoTarget?.lineIndex);
  const selectedReceipt=passage?.receipt;
  const receiptOwner=receiptAnchors?.find(anchor=>selectedReceipt && anchor.receipts.some(row=>row.id===selectedReceipt.receiptSource.receiptId));
  const existingReceiptTodo=selectedReceipt && receiptTodo({...note,body:view.body,todos:inlineTodos},selectedReceipt.receiptSource);
  const todoAction = selectedReceipt && passage && receiptOwner && document.documentElement.dataset.workbench==='desktop' ? {
    line:receiptOwner.lineIndex+1,text:selectedReceipt.label,exists:!!existingReceiptTodo,
    toggle:()=>void action(async ()=>{
      if(existingReceiptTodo) return removeTodo(existingReceiptTodo.id);
      else await applyReceiptBodyAction(session,selectedReceipt.receiptSource,passage.selection,'todo');
      setAgendaReceipt({text:'已加入日程'});
    }),
  } : todoTarget && {
    line: todoTarget.lineIndex + 1, text: todoTarget.text, exists: !!existingTodo,
    toggle: () => {
      if (session.view.body !== view.body) { setMessage('原行已变化，请重新选择'); return; }
      if (!existingTodo) { addTodo(todoTarget.lineIndex); return; }
      void action(async () => {
        await savedLine(todoTarget.lineIndex);
        await removeTodo(existingTodo.id);
      });
    },
  };
  const readingNote = saved && (!isSaved || saved.revision > note.revision) ? saved : note;
  const changes = useMemo(() => noteChanges(readingNote), [readingNote]);
  const issue = message || view.error;
  const liveAnswerStatus = (answerId:string) => <NoteAnswerStatus session={session} answerId={answerId} imageUrls={imageUrls} noteId={note.id} files={currentFiles}/>;
  const readingLayout=document.documentElement.dataset.workbench === 'desktop';
  useNoteTabPosition(shell,readingLayout);
  const noteHeader=(<header className="qd-note-edit-head qd-detail-titlebar" onBlur={event=>{
      const next=event.relatedTarget;
      if(readingLayout && next instanceof Node && !event.currentTarget.contains(next) && !shell.current?.contains(next))record();
    }}>
        <div className="qd-note-header-start">
        {readingLayout && <ReviewNoteLead backControl={backControl} compact={embedded} note={isSaved ? note : saved ?? note} prepareCover={async () => {
          const stored = await flushDraft(session, true);
          return !stored && !isSaved && !session.discarded ? note : undefined;
        }}/>}
        <div className="qd-note-title-field">
          <input aria-label="笔记标题" className="qd-note-title" value={view.title === '未命名' ? '' : view.title}
            maxLength={100} placeholder={readingLayout && view.body.trim() ? noteDisplayTitle(view.title,view.body) : "笔记标题"} onChange={event => editDraft(session, { title: event.target.value })} />
          <div className="qd-note-meta-row"><small className="qd-note-save-state"
            title={issue || (view.dirty && !view.saving && !agendaReceipt?.text ? '停止输入 30 秒后自动保存' : undefined)}
            data-state={issue?"error":view.saving||view.dirty?"pending":"saved"} role="status">
            {issue || (!readingLayout&&agendaReceipt?.text) || (view.saving ? '正在保存…' : view.dirty ? (readingLayout ? '编辑中' : '正在编辑，停顿 30 秒后保存') : saved ? (document.documentElement.dataset.workbench === 'desktop' ? '已保存' : '已保存 · ' + editedAt(saved.updatedAt)) : '新笔记')}
          </small>
          </div>
          {!readingLayout && currentTask && <div className="qd-note-task-links" role="group" aria-label="关联任务">
            {taskLink(currentTask)}
            {taskLinks.length > 1 && <details className="qd-note-other-tasks" onKeyDown={event => {
              if (event.key !== 'Escape' || !event.currentTarget.open) return;
              event.preventDefault(); event.stopPropagation();
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }}>
              <summary>另 {taskLinks.length - 1} 项</summary>
              <ul aria-label="其他关联任务">{taskLinks.filter(task => task !== currentTask).map(task =>
                <li key={JSON.stringify([task.projectId,task.taskId])}>{taskLink(task)}</li>)}</ul>
            </details>}
          </div>}
          {view.conflict && <details className="qn-save-conflict"><summary>核对保存冲突</summary>
            <p>已保存的版本 · {editedAt(view.conflict.updatedAt)}</p><strong>{view.conflict.title}</strong><pre>{view.conflict.body}</pre>
            <p>当前草稿</p><strong>{view.title}</strong><pre>{view.body}</pre>
            <button className="qd-btn" disabled={busy || view.saving} type="button" onClick={()=>{
              const reviewed=view.conflict;
              if (reviewed) void action(()=>saveReviewedDraft(session,reviewed));
            }}>用当前草稿更新已核对版本</button></details>}
        </div>
        </div>
        {readingLayout && <ReviewNoteWhen compact={embedded} note={readingNote} at={saved?.updatedAt ?? note.createdAt} prepare={()=>flushDraft(session,true)}/>}
        <div className="qd-note-header-end">
        {readingLayout && !embedded && <ProgressButton projects={projects} notes={library.notes} origin={{kind:'note',noteId:note.id}} prepare={()=>flushDraft(session,true)}/>}
        <NoteReader tableSizes={view.tableSizes} noteId={note.id} title={view.title} body={view.body}
          files={currentFiles} library={library} incoming={view.incoming} imageUrls={imageUrls} expansions={expansions} />
        <button type="button" className="qd-note-share" aria-label="分享笔记" title="分享笔记"
          disabled={busy || (!view.title.trim() && !view.body.trim() && !saved?.attachments.length && !view.incoming.length)} onClick={share}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 8H5v13h14V8h-4M12 14V2m-4 4 4-4 4 4"/>
          </svg>
        </button>
        {embedded&&<InspectorActions selection={passage&&!passage.pictures&&!passage.receipt?passage.selection:undefined}/>}
        </div>
      </header>);
  const [drafting,setDrafting]=useState<ActiveNoteQuestion>();
  const {launcher,navigation,active}=useQuestionSwitcher(requests,expansions,ideaRequest?.answerId,tab=>{
    setDrawerPassage(undefined);
    followUp(undefined);
    dismissPassage();
    setIdeaAnswer(undefined);
    if(readingLayout&&!ideaRequest&&tab){
      showWork({id:'answer:'+(tab.parentAnswerId??tab.answerId)});
    }else setIdeaRequest(tab);
  });
  const parallel=active ?? (drafting?.answerId===ideaRequest?.answerId ? drafting : undefined);
  useEffect(()=>{if(drafting && drafting.answerId!==ideaRequest?.answerId)setDrafting(undefined);},[ideaRequest,drafting]);
  const editSchedule=(id:string)=>void action(async()=>{
        const current=await flushDraft(session,true);
        if(!current)throw Error('请先保存笔记。');
        const entry=scheduleEntries([current],projects).find(row=>'noteId' in row&&row.noteId===current.id&&row.todoId===id);
        if(!entry||entry.cancelled)throw Error('待办已变化，请重新选择。');
        setAgendaReceipt(undefined);editTodo(entry);
      });
  const completeSchedule=(id:string,completed:boolean)=>{
        const link=shared.resolve(note.id,id);
        if(!link){void action(()=>setNoteTodoCompleted(note.id,id,completed));return;}
        if(!link.single){setMessage('已拆成多项任务 · '+link.status+'，请从关联任务中逐项处理。');return;}
        const {snapshot,task}=link.single;
        if(link.single.artifactId||!completed&&!canReopenTask(snapshot,task)){
          const source=taskLinks.find(row=>row.projectId===snapshot.project.id&&row.taskId===task.id);
          if(source)onOpenReceipt(source);
          else setMessage('请在任务详情中核对成果。');
          return;
        }
        chooseCompletion(link.single);
      };
  const editingView = <section ref={shell} className="qd-note-edit" aria-label="笔记编辑器" data-idea-note={note.id}
    onBlur={event => {
      if (!event.relatedTarget || !(event.relatedTarget instanceof Node) || shell.current?.contains(event.relatedTarget) || (readingLayout && event.relatedTarget instanceof Element && event.relatedTarget.closest('.qr-reading-page-head,.qn-work-ask'))) return;
      record();
    }}>
    <OutlineInbox projects={projects} noteId={note.id}/>
    {reviewAnswers && !drawerPassage && !followUpTarget && !ideaAnswer && launcher}
    <AnswerExperienceSelection noteId={note.id} answers={expansions} requests={requests} target={answerPassage}
      busy={busy} projects={discussionProjects} onAsk={askExcerpt}
      onSave={source=>void action(()=>saveExperience(source.answerId?source.selection:selectedCard(source).anchor,source.selection.quote,source.answerId))}
      onCollect={source=>setFavoritePassage({label:source.selection.quote,excerpt:source})}
      onSend={source=>action(async()=>{
        const saved=await flushDraft(session,true);
        if(!saved)throw Error('来源笔记已关闭。');
        const answer=source.answerId && saved.expansions.find(item=>item.id===source.answerId);
        if(answer)setTaskSource(noteAnswerTaskSource(saved,answer,source.selection.quote));
        else {
          const {card,anchor}=selectedCard(source,saved.body);
          const inputs=ideaFlow.inputs(source.ideaId!);
          const text=[source.selection.quote,ideaInputContext(inputs)].filter(Boolean).join('\n\n');
          setTaskSource({noteId:note.id,noteTitle:saved.title,text,selected:true,
            lineIndex:saved.body.slice(0,card.offset).split('\n').length-1,selection:anchor,ideaRun:{cardId:source.ideaId!,inputs}});
        }
      })}/>
    {fileNotice && <p className="qd-writer-brush-hint" role="status">{fileNotice}</p>}
    {readingLayout&&agendaReceipt&&<div role="status" className="qd-writer-brush-hint qd-note-calendar-receipt">{agendaReceipt.text}
      {agendaReceipt.todoId&&<button type="button" onClick={()=>editSchedule(agendaReceipt.todoId!)}>关联项目或任务</button>}</div>}
    {editingTodo&&<EditScheduleTodo entry={editingTodo} close={()=>editTodo(undefined)}/>}
    {disposal&&<TaskDispositionDialog snapshot={disposal.snapshot} taskId={disposal.task.id}
      action="discard" onClose={()=>chooseDisposal(undefined)}/>}
    {completion&&<TaskDispositionDialog snapshot={completion.snapshot} taskId={completion.task.id}
      action={completion.done?'reopen':'complete'} onClose={()=>chooseCompletion(undefined)}/>}
    <NoteWriter unifiedToolbar={embedded} revisionHistory={revisionEdit.active ? revisionEdit : undefined} insertedAnswers={expansions} ideaActions={{
      busy,
      sending:(id,text)=>requests.some(r=>r.ideaId===id && r.state.status!=='failed' && r.question.trim()===text),
      ask:({id,question})=>{
        if (session.discarded) return '笔记已关闭，请重新打开再提问。';
        const body=session.view.body;
        const passage=findIdeaPassage(body,id);
        if (!passage?.idea.trim()) return '未找到这条想法，请重新打开笔记。';
        const {offset,markdown,idea}=passage;
        setDrawerPassage(undefined);
        followUp(undefined);
        dismissPassage();
        const prompt=question.trim() ? question : idea;
        if (prompt.length>questionLimits.quoteChars || idea.length>questionLimits.quoteChars) return '想法内容或问题过长，请分段发送。';
        const inputs=ideaFlow.inputs(id);
        if(ideaInputContext(inputs).length>12000)return '引用内容过长，请断开部分引用后重试。';
        askNoteQuestion(session,makeSelection(body,offset,offset+markdown.length),idea.slice(0,questionLimits.quoteChars),prompt,{discussionProjectId: defaultQuestionProject || undefined},undefined,{blockId:id},undefined,inputs);
        const request=activeNoteQuestion(session);
        if(request)showWork({id:'answer:'+request.answerId});
      },
      dispatch:id=>void action(async()=>{
        const saved=await flushDraft(session,true);
        const passage=saved && findIdeaPassage(saved.body,id);
        if(!saved || !passage?.idea.trim())throw Error('请输入任务要求。');
        const inputs=ideaFlow.inputs(id);
        const text=[passage.idea,ideaInputContext(inputs)].filter(Boolean).join('\n\n');
        setTaskSource({noteId:note.id,noteTitle:saved.title,text,selected:true,
          lineIndex:saved.body.slice(0,passage.offset).split('\n').length-1,
          selection:makeSelection(saved.body,passage.offset,passage.offset+passage.markdown.length),ideaRun:{cardId:id,inputs}});
      }),
      renderFlow:ideaFlow.renderCard,
      renderStatus:id=><IdeaSendStatus session={session} ideaId={id}/>,
      renderAnswers:id=>{
        const replies=expansions.filter(answer=>answer.sourceIdeaId===id && !answer.insertedIntoBodyAt);
        return !readingLayout && replies.length ? <div data-note-result-tray="" contentEditable={false}>
          {replies.map(answer=><NoteResultTray key={answer.id} noteId={note.id} answer={answer} files={currentFiles} library={library} imageUrls={imageUrls}
            open={()=>{setDrawerPassage(undefined);followUp(undefined);dismissPassage();setIdeaRequest(undefined);setIdeaAnswer({id:answer.id});}}/>)}
        </div> : null;
      },
    }} projects={projects} uploadBlockImage={files=>uploadGalleryPictures(session,files)} progressRows={progressRows} focusOnMount={!isSaved} text={view.body} indexedText={sourceBody} refreshIndex={refreshIndex} disabled={busy} imageUrls={imageUrls} draftFiles={addFiles}
      noteId={note.id} uploadedIds={session.uploadedIds} files={currentFiles} incoming={view.incoming}
      todos={inlineTodos} targetTodo={inlineTarget} targetLine={targetLine} targetQuote={quote} targetSelection={workPassage ?? selection ?? linkedAnswerSelection} onAddTodo={addTodo} onSendLine={sendLine} onSendCard={(selected,body)=>action(()=>prepareDispatch(selected,body))}
      onEditTodo={editSchedule} onRemoveTodo={id => void action(() => removeTodo(id))} onCompleteTodo={completeSchedule}
      tableSizes={view.tableSizes} onEdit={editBody} onCardSaved={()=>flushDraft(session,true)} onSelection={inspectPassage} editor={setWriter} onChoosePicture={() => chooseImages.current?.click()}
      onAttach={() => chooseFiles.current?.click()} onTranscript={() => transcript.current?.click()}>
      {!readingLayout && (isAnalysisNoteId(note.id) ? <AnalysisHeaderPortal>{noteHeader}</AnalysisHeaderPortal> : noteHeader)}
    </NoteWriter>
    {!!ideaFlow.connections.length && <IdeaWires root={shell} connections={ideaFlow.connections}/>}
    {ideaFlow.panel}
    {(readingLayout || !!receiptAnchors?.length || !!expansions.length || !!note.removedFollowUps?.length || view.body.includes('quandeck')) && <NoteReceiptMarks projects={projects} sheet={shell} body={sourceBody} indexed={sourceBody===view.body} noteId={note.id} anchors={receiptAnchors} read={note.readReceiptIds} onOpen={onOpenReceipt}
      answers={expansions} library={library} imageUrls={imageUrls} revisionEdit={revisionEdit}
      ideaRuns={ideaRuns}
      onOpenAnswer={id=>{setDrawerPassage(undefined);followUp(undefined);dismissPassage();setIdeaRequest(undefined);setIdeaAnswer({id});}}/>}
    {revisionEdit.active && (!readingLayout || !revisionEdit.commentId) && <div className="qn-revision-feedback" role="status">
      <span>{revisionEdit.issue || (revisionEdit.insertion ? (revisionEdit.undone ? '已撤销插入' : '已插入所选文字') : (revisionEdit.undone ? '已恢复原选段' : '已替换原选段'))}</span>
      <button type="button" onClick={()=>void revisionEdit.toggle()}>{revisionEdit.insertion ? (revisionEdit.undone ? '重做插入' : '撤销插入') : (revisionEdit.undone ? '重做替换' : '撤销替换')}</button>
      <button data-qd-dismiss type="button" aria-label="关闭替换提示" onClick={revisionEdit.close}><Icon name="close" size={13}/></button>
    </div>}
    <input type="file" multiple hidden ref={chooseFiles} aria-label="选择附件"
      onChange={event => { addFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''; }} />
    <input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/heic,image/heif,.heic,.heif" multiple hidden ref={chooseImages} aria-label="选择图片"
      onChange={event => { addFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''; }} />
    <input type="file" accept=".txt,.md,text/plain,text/markdown" hidden ref={transcript} aria-label="选择转写文件"
      onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; importTranscript(file); }} />
    {!reviewAnswers && followUpTarget && <NoteFollowUp answer={followUpTarget} projects={discussionProjects} onDismiss={()=>followUp(undefined)} onAsk={(question,materials,onSaved)=>{
      askNoteQuestion(session,followUpTarget.selection,followUpTarget.selection.quote,question,materials,followUpTarget,undefined,onSaved);
      followUp(undefined);
    }}/>}
    {taskSource && <NoteTaskDialog source={taskSource} onOpenTask={onOpenReceipt} onClose={() => setTaskSource(undefined)}
      onDispatched={receipt => {
        taskSource.fromWork?.onSaved();
        setTaskSource(undefined);setLastTask(receipt);
        if(chatSide)chatSide.dispatched(receipt);
        else {setFloatingReceipt(receipt);if(readingLayout)showList();}
      }} />}
    {!chatSide && dispatchReceipt && <div className="qd-note-send-receipt qd-floating-receipt" role="status">
      <span data-acknowledged={dispatchReceipt.acknowledged || undefined}>{dispatchReceipt.message}{dispatchReceipt.acknowledged && <span className="qd-note-ack" role="img" aria-label="已收到受理回执" title="已收到受理回执"><Icon name="check" size={12}/></span>}</span>
      <button type="button" onClick={() => onOpenReceipt(dispatchReceipt)}>{dispatchReceipt.openGroup?'查看子项目':'打开任务继续反馈'}</button>
      <button data-qd-dismiss type="button" aria-label="关闭发送回执" onClick={()=>setDispatchReceipt(undefined)}><Icon name="close" size={14}/></button>
    </div>}
    {collectionNotice&&!favoritePassage&&!dispatchReceipt&&<div className="qchoice-notices">{projects.filter(row=>!row.project.deletedAt&&collectionNotice.ids.includes(row.project.id))
      .map(snapshot=><ProjectChoices key={snapshot.project.id} snapshot={snapshot} library={library}
        receipt={{noteId:note.id,previous:collectionNotice.previous,close:()=>notice({...collectionNotice,ids:collectionNotice.ids.filter(id=>id!==snapshot.project.id)})}}/>)}</div>}
    {favoritePassage && <NoteFavoriteDialog noteId={note.id} excerpt={favoritePassage.label} library={library} projects={projects}
      onClose={()=>setFavoritePassage(undefined)} onSave={collectSelection}/>}
    {passage && !drawerPassage && !favoritePassage && <NoteSelectionPrompt openBlocks={writer.current?.openBlocks && ((range,trigger,label)=>{
      writer.current?.openBlocks?.(range,trigger,label,selectedReceipt ? kind=>void action(async ()=>{
        await applyReceiptBodyAction(session,selectedReceipt.receiptSource,passage.selection,kind);
        dismissPassage();
      }) : undefined);
    })} onDiscuss={embedded&&side&&!passage.pictures&&!passage.receipt?()=>{
      side.cite({kind:'passage',selection:passage.selection});dismissPassage();
    }:undefined} onAnnotate={readingLayout&&!passage.pictures&&!passage.receipt?()=>{
      showWork({id:'annotation',selection:passage.selection});dismissPassage();
    }:undefined} onPreviewOpen={reviewAnswers ? () => {
      if(readingLayout&&!passage.receipt&&!passage.pictures)showWork({id:'new',selection:passage.selection,label:passage.label});
      else setDrawerPassage(passage);
      dismissPassage();
    } : undefined} key={JSON.stringify([passage.selection.offset,passage.selection.quote])} passage={passage}
      projects={discussionProjects} defaultProjectId={passage.receipt?.receiptSource.projectId ?? defaultQuestionProject} busy={busy} error={message}
      onSaveExperience={passage.pictures ? undefined : () => void action(() => saveExperience(passage.selection, passage.label,undefined,passage.receipt))}
      onCollect={()=>{setFavoritePassage(passage.receipt ?? {selection:passage.selection,label:passage.label});dismissPassage();}} todoAction={todoAction} onSend={sendSelection} onDismiss={dismissPassage} onAsk={ask}/>}
    {(reviewAnswers || expansions.length>0 || questionAnchor) && <div className="qd-note-expansions" aria-label="选段补充">
      {!reviewAnswers && requests.map(questionAnchor=><section key={questionAnchor.id} className="qd-note-expansion" data-answer-id={questionAnchor.id}>
        <header className="qd-answer-heading"><Icon name="bulb" size={16}/><strong>{questionAnchor.question}</strong></header>
        {liveAnswerStatus(questionAnchor.answerId)}
      </section>)}
      {reviewAnswers ? <ReviewAnswers noteId={note.id} navigation={navigation}
        parallelComposer={parallel && <NoteFollowUp key={parallel.answerId} independent previewComposer busy={busy} answer={parallel}
          onDraft={hasText=>setDrafting(hasText ? parallel : undefined)}
          projects={discussionProjects} onDismiss={()=>{}} onAsk={(question,materials)=>{
            parallel.askAnother(question,materials);
            showQuestion();
          }}/>} pendingAnswerId={pendingAnswers.find(p=>p.id===ideaRequest?.answerId)?.id} onInsert={insertAnswer} openRequest={ideaRequest} openAnswer={ideaAnswer}
        renderQuote={quote=>!quote || !/!\[[^\]\n]*\]\(attachment:[\w-]+\)/u.test(quote) ? plainNoteBody(quote) :
          <NoteAnswerBody text={quote} noteId={note.id} files={currentFiles} imageUrls={imageUrls} full/>}
        renderFollowUp={answer=><NoteFollowUp key={answer.id} previewComposer busy={busy} answer={answer}
          projects={discussionProjects} onDismiss={()=>{}} onAsk={(question,materials,onSaved)=>{
            askNoteQuestion(session,answer.selection,answer.selection.quote,question,materials,answer,undefined,onSaved);
            showQuestion(answer.id);
          }}/>} items={expansions} body={view.body}
        composer={followUpTarget ? (<NoteFollowUp previewComposer answer={followUpTarget} projects={discussionProjects} onDismiss={()=>followUp(undefined)} onAsk={(question,materials,onSaved)=>{
      askNoteQuestion(session,followUpTarget.selection,followUpTarget.selection.quote,question,materials,followUpTarget,undefined,onSaved);
      showQuestion(followUpTarget.id);
      followUp(undefined);
    }}/>) : drawerPassage ? (<NoteSelectionPrompt previewComposer key={JSON.stringify([drawerPassage.selection.offset,drawerPassage.selection.quote])} passage={drawerPassage}
      projects={discussionProjects} defaultProjectId={drawerPassage.receipt?.receiptSource.projectId ?? defaultQuestionProject} busy={busy} error={message}
      todoAction={todoAction} onSend={sendSelection} onDismiss={dismissPassage} onAsk={ask}/>) : undefined}
        sourceSelection={followUpTarget ? undefined : drawerPassage?.selection}
        composerTitle={followUpTarget ? '追问这个回答' : '就这段提问'} composerQuote={followUpTarget?.question ?? drawerPassage?.label ?? ''}
        onDismissComposer={() => {setDrawerPassage(undefined);followUp(undefined);setIdeaRequest(undefined);setIdeaAnswer(undefined);}}
        requestStatus={ideaRequest && liveAnswerStatus(ideaRequest.answerId)}
        renderAnswer={item => (<>
          {pendingAnswers.some(p=>item.id===p.id) ? liveAnswerStatus(item.id) : <SavedAnswerStatus connection={item.agentConnectionId} durationMs={item.generationDurationMs}/>}
          <Expansion full noteId={note.id} files={currentFiles} library={library} onOpenSource={openSource}
            item={item} onFollowUp={()=>followUp(item)} body={view.body} imageUrls={imageUrls} busy={busy} pendingSave={pendingAnswers.some(p=>item.id===p.id)}
            onRemove={()=>{setIdeaRequest(undefined);setIdeaAnswer(undefined);}}/>
        </>)}
      /> : <>{expansions.map(item =>
      <Expansion noteId={note.id} files={currentFiles} library={library} onOpenSource={openSource} key={item.id} item={item} onFollowUp={()=>followUp(item)} body={view.body} imageUrls={imageUrls} busy={busy} pendingSave={pendingAnswers.some(p=>item.id===p.id)}
        onRemove={()=>{}} />)}</>}
    </div>}
    {document.documentElement.dataset.workbench !== 'desktop' && !!changes.length && <ChangeLog changes={changes} />}
  </section>;
  const saveReadingDraft=useCallback(()=>flushDraft(session,true),[session]);
  const layout=readingLayout ? <NoteReading embedded={embedded} work={{
      answers:storedAnswers??[],revisionEdit,ideaRuns,
      selection:passage&&!passage.receipt&&!passage.pictures?passage.selection:undefined,
      onOpenAnswer:id=>{setDrawerPassage(undefined);followUp(undefined);dismissPassage();setIdeaRequest(undefined);setIdeaAnswer({id});},
      renderIdeaSidebar:(selected,open,grouped,only,inTask)=>ideaFlow.renderSidebar(selected,open,id=>{
        if(inTask)return null;
        const run=ideaRuns.filter(item=>item.cardId===id).at(-1);
        return run && <div className="qn-idea-actions"><button type="button" onClick={()=>onOpenReceipt(run)}>查看任务</button></div>;
      },grouped,only),
      conversation:{
        start:(select,source,label)=>{
          const body=session.view.body;
          const first=body.split('\n').find(line=>line.trim()&&!/^\s*(?:```|!\[|\|)/u.test(line));
          if(!first&&!source)return <p className="qn-work-reference">请在正文中选中要讨论的内容。</p>;
          const start=first?body.indexOf(first):0;
          if(source&&locateSelection(body,source)===undefined)return <p role="alert">原文已变化，请重新选择。</p>;
          if(source&&(label??source.quote).length>questionLimits.quoteChars)return <p role="alert">请将选段缩短到 {questionLimits.quoteChars} 字以内。</p>;
          const selection=source??makeSelection(body,start,start+Math.min(first?.length??0,questionLimits.quoteChars));
          const quote=label??selection.quote;
          const sourceKey=source?':'+hashText(JSON.stringify([source.offset,quote])):'';
          return <><p className="qn-work-reference" title={quote}>引用 · {noteQuoteLabel(quote)}</p>
            <NoteFollowUp independent previewComposer selectedQuote={source?quote:undefined} key={sourceKey} chatKey={note.id+':new'+sourceKey} busy={busy} answer={{question:selection.quote,discussionProjectId:defaultQuestionProject}}
              projects={discussionProjects} onDismiss={()=>{}} onAsk={(question,materials,onSaved)=>{
                askNoteQuestion(session,selection,quote,question,materials,undefined,undefined,onSaved);
                const request=activeNoteQuestion(session);
                if(request)select('answer:'+request.answerId);
              }}/></>;
        },
        renderAnswer:(answer,current)=><SavedAnswerContent item={answer} noteId={note.id} files={currentFiles} library={library}
          imageUrls={imageUrls} onOpenSource={openSource} disabled={busy||!current} full richCards/>,
        compose:answer=><NoteFollowUp previewComposer chatKey={note.id+':'+answer.id} busy={busy} answer={answer} projects={discussionProjects}
          onDismiss={()=>{}} onAsk={(question,materials,onSaved)=>{
            askNoteQuestion(session,answer.selection,answer.selection.quote,question,materials,answer,undefined,onSaved);
          }}/>,
        pending:requests.flatMap(r=>{
          if(storedAnswers?.some(answer=>answer.id===r.answerId))return [];
          const result=r.state.status!=='waiting'&&r.state.answer;
          const stoppable=r.state.status!=='saving'&&!result;
          return [{answerId:r.answerId,parentAnswerId:r.parentAnswerId,question:r.question,status:<>
            {liveAnswerStatus(r.answerId)}
            {result&&<NoteAnswerBody full text={result.answer} noteId={note.id} files={currentFiles} imageUrls={imageUrls}/>}
            {stoppable&&<button type="button" className="qd-link" onClick={r.stop}>
              {r.state.status==='failed'?'移除失败的问题':'停止本次回答'}
            </button>}
          </>}];
        }),
      },
      dispatched:dispatchReceipt,todos:inlineTodos,onOpen:onOpenReceipt,
      // A saved answer can open from an effect. The writer resolves this
      // range after render, so update the source index in the same batch.
      onRecall:source=>{
        if(source&&sourceBody!==view.body)setIndexedBody(view.body);
        recallWork(source&&{...source});
      },prepare:saveReadingDraft,
      onNew:source=>void action(async()=>{
        const saved=await flushDraft(session,true);
        const start=saved&&source.selection&&locateSelection(saved.body,source.selection);
        if(!saved||start===undefined)throw Error('来源笔记有变化，请重新选择。');
        setTaskSource({...source,noteTitle:saved.title,lineIndex:saved.body.slice(0,start).split('\n').length-1});
      }),
      renderDiscussion:(selection,question,open)=>{
        const label=noteQuoteLabel(selection.quote);
        if(!label||label.length>questionLimits.quoteChars)return <p role="alert">请在正文选择不超过 {questionLimits.quoteChars} 字的一段文字。</p>;
        const key=note.id+':guide:'+selection.offset+':'+hashText(selection.quote+question);
        return <NoteFollowUp key={key} independent previewComposer chatKey={key} initialQuestion={question}
          busy={busy} answer={{question:label,discussionProjectId:defaultQuestionProject}} projects={discussionProjects}
          onDismiss={()=>{}} onAsk={(query,materials,onSaved)=>{
            if(locateSelection(session.view.body,selection)===undefined){setMessage('原文位置已变，请重新选择。');return;}
            setMessage('');dismissPassage();followUp(undefined);
            askNoteQuestion(session,selection,label,query,materials,undefined,undefined,onSaved);
            const request=activeNoteQuestion(session);
            if(request)open('answer:'+request.answerId);
          }}/>;
      },
      onWrite:labels=>writer.current?.appendWorkBlock(labels),onDispatch:source=>void action(()=>prepareDispatch(source,view.body)),
      linked:id=>!!shared.resolve(note.id,id),onEdit:editSchedule,onComplete:completeSchedule,
    }} workRequest={workRequest} discussionProjectId={defaultQuestionProject || undefined} onInsertAnswer={insertAnswer} onUploadPictures={files=>uploadGalleryPictures(session,files)} onCitePicture={async(file,info)=>{
    localBody.current=undefined;
    await insertGalleryReference(session,file,info);
  }} stageRouteCard={(key,card)=>editDraft(session,{routeCards:{...session.view.routeCards,[key]:card}})}
    header={noteHeader} note={view.routeCards ? {...readingNote,routeCards:{...readingNote.routeCards,...view.routeCards}} : readingNote} body={view.body} indexed={sourceBody===view.body}
    title={view.title} setTitle={v=>editDraft(session,{title:v})} changes={changes} progress={progressRows} projectMarks={projectMarks} anchors={receiptAnchors}
    files={readingFiles} urls={imageUrls} projects={projects} onSavePlace={async (previous,route)=>{
      const body = setNoteItinerary(session.view.body,previous,route);
      if (body !== session.view.body) {
        // This change originates in the header. Hydrate the editor from the new Markdown immediately.
        localBody.current = undefined;
        editDraft(session,{body});
        dismissPassage();
      }
      if (!await flushDraft(session,true)) throw Error('笔记已关闭，请重新打开后配置地点。');
    }} commitPlace={saveReadingDraft} onOpenReceipt={onOpenReceipt}>{editingView}</NoteReading> : editingView;
  const saveReceiptFlight=useCallback(async (key:string,fields:Record<string,string>)=>{
    const body=saveReceiptFlightInBody(session.view.body,key,fields);
    if(body!==session.view.body){localBody.current=undefined;editDraft(session,{body});}
    return !!await flushDraft(session,true);
  },[session]);
  const lookupReceiptFlight=useCallback((id:string)=>originalReceiptFlight(id,note,receiptAnchors),[note,receiptAnchors]);
  return <AnswerCollection.Provider value={source=>setFavoritePassage({label:source.selection.quote,excerpt:source})}>
    <ReceiptNote.Provider value={note}><SaveReceiptFlight.Provider value={saveReceiptFlight}>
    <ReceiptFlightLookup.Provider value={lookupReceiptFlight}>{layout}</ReceiptFlightLookup.Provider>
  </SaveReceiptFlight.Provider></ReceiptNote.Provider></AnswerCollection.Provider>;
}

function IdeaSendStatus({session,ideaId}:{session:DraftSession;ideaId:string}) {
  const active=useNoteQuestions(session).filter(r=>r.ideaId===ideaId).at(-1);
  const state=useSyncExternalStore(session.observe,()=>noteQuestionState(session,active?.answerId));
  if (state?.status==='answered' && state.sourceIdeaId===ideaId)
    return <p className="qnb-send-status" role="status"><Icon name="check-circle" size={14}/>回答已保存</p>;
  if (!state || !active) return null;
  if (state.status==='failed') return <div className="qnb-send-status" role="alert">
    {state.message}<button type="button" className="qd-link" onClick={state.retry}>{state.answer?'重试保存':'重新发送'}</button>
  </div>;
  if (state.status==='answered') return null;
  const label=state.status==='saving'?'正在保存回答…':state.stage==='reconnecting'?'正在重新连接…':
    state.stage==='responding' || state.text?'正在生成回答…':state.stage==='accepted'?'Agent 已接收，等待回答…':'正在发送想法…';
  return <p className="qnb-send-status" role="status"><span className="qnb-sending" aria-hidden="true"/>{label}
    {state.status==='waiting' && <AnswerElapsed since={state.since} compact/>}</p>;
}

function ChangeLog({ changes }: { changes: ReturnType<typeof noteChanges> }) {
  const [open, setOpen] = useState(false);
  return <details className="qd-note-history" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>改动记录</summary>
    {open && <div className="qd-note-change-scroll"><table aria-label="笔记改动记录">
      <thead><tr><th scope="col">时间</th><th scope="col">位置</th><th scope="col">操作</th><th scope="col">改动前</th><th scope="col">改动后</th></tr></thead>
      <tbody>{changes.slice().reverse().map(({ at, field, before, after }, index) => <tr key={at + ':' + index}>
        <td><time dateTime={at}>{editedAt(at)}</time></td><td>{field}</td><td>{!before ? '增加' : !after ? '删除' : '修改'}</td>
        <td>{before ? plainNoteBody(before) : '—'}</td><td>{after ? plainNoteBody(after) : '—'}</td>
      </tr>)}</tbody>
    </table></div>}
  </details>;
}

function SavedAnswerContent({item,noteId,files,library,imageUrls,onOpenSource,disabled,full,richCards}:{
  item:NoteExpansion;noteId:string;files:OutputAttachment[];library:KnowledgeLibrary;imageUrls:ReadonlyMap<string,string>;
  onOpenSource:(target:WorkspaceTarget)=>void;disabled:boolean;full:boolean;richCards?:boolean;
}){
  const answer=<NoteAnswerBody full={full} richCards={richCards} text={item.answer} imageUrls={imageUrls}
    noteId={noteId} files={files} expansion={item} library={library}/>;
  const reads=[...(item.workspace?[item.workspace]:[]),...(item.additionalReads??[])];
  return <>
    {reads.map((read,i)=><NoteWorkspaceAnswer key={i} result={read} library={library} onOpen={onOpenSource}/>)}
    {item.actionPlan&&<NoteActionReview item={item} noteId={noteId} disabled={disabled}/>}
    {item.workspace?.area==='notes'&&!item.workspace.noteList&&item.workspace.rule?.startsWith('检查了')?
      <details><summary>查看 Agent 解读</summary>{answer}</details>:answer}
  </>;
}

function Expansion({ item, noteId, files, library, onOpenSource, body, imageUrls, busy, pendingSave, onRemove, onFollowUp, full = false }: {
  full?: boolean;
  noteId:string; files:OutputAttachment[]; library:KnowledgeLibrary; onOpenSource:(target:WorkspaceTarget)=>void;
  onFollowUp: () => void;
  item: NoteExpansion; body: string; imageUrls: ReadonlyMap<string, string>; busy: boolean; pendingSave: boolean; onRemove: () => void;
}) {
  const disabled = busy || pendingSave;
  const at = locateSelection(body, item.selection);
  const inlineQuery = item.workspace && at !== undefined && plainNoteBody(item.selection.quote).trim() === item.question.trim();
  return <section className="qd-note-expansion" data-answer-id={document.documentElement.dataset.workbench === 'desktop' ? undefined : item.id} data-inline-query={inlineQuery || undefined}>
    {document.documentElement.dataset.workbench !== 'desktop' && <header className="qd-answer-heading"><Icon name="bulb" size={17}/><strong>{item.question}</strong>
      {!pendingSave && <AnswerDelete noteId={noteId} answer={item} onDeleted={onRemove}/>}</header>}
    <SavedAnswerContent item={item} noteId={noteId} files={files} library={library} imageUrls={imageUrls}
      onOpenSource={onOpenSource} disabled={disabled} full={full}/>
    <footer className={document.documentElement.dataset.workbench === 'desktop' ? "qr-answer-tools" : "qd-answer-actions"}>{!pendingSave && <NoteAnswerCopyButton answer={item.answer} noteId={noteId} files={files}/>}
      <AnswerBookmark answerId={item.id} text={item.answer} live={pendingSave}/>
      <button type="button" className="qd-link" disabled={disabled} onClick={onFollowUp} aria-label="追问" title="追问">
        {document.documentElement.dataset.workbench === 'desktop' ? <Icon name="reply" size={14}/> : '追问'}</button>{!pendingSave && document.documentElement.dataset.workbench==='desktop' && <AnswerDelete noteId={noteId} answer={item} onDeleted={onRemove}/>}
      {item.discussionProjectName && <small> · {item.discussionProjectName}</small>}{item.conversationMode === 'replayed' && <small> · 已带入此前问答</small>}</footer>
    {!!item.sources?.length && <AnswerSources sources={item.sources}/>}
    {!!item.unreadSources?.length && <details className="qd-web-evidence is-unread"><summary>未核实 · {item.unreadSources.length} 条</summary>
      <ul>{item.unreadSources.map((source,index) => <li key={index}>
        {source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.label} ↗</a> : <strong>{source.label}</strong>}
        <p>{source.reason}</p>
      </li>)}</ul>
    </details>}
  </section>;
}

function ReceiptBadge({count}:{count:number}) {
  return count > 0 ? <span className="qnr-badge" aria-label={count+'条未读回执'}>{count>99?'99+':count}</span> : null;
}

export function NotesWorkspace({ backAction, tripSources,onDesk,noteIndex, library, onOpenWorkspaceSource, target, progressId, answerId, todoId, lineIndex, quote, selection, initialDraft, error, projects, onOpenReceipt }: { backAction?: BackAction; tripSources?:boolean; onDesk?:(view:'projects'|'schedule')=>void; noteIndex?:boolean|'experience'; onOpenWorkspaceSource:(target:WorkspaceTarget)=>void; selection?: NoteSelection; projects: Snapshot[]; onOpenReceipt: OpenNoteReceipt; library: KnowledgeLibrary; target?: string | null; progressId?:string; answerId?: string; todoId?: string; lineIndex?: number; quote?: string; initialDraft?: NoteDraft; error?: string }) {
  const [selected, setSelected] = useState<string | undefined>(target ?? undefined);
  const [libraryMode, setLibraryMode] = useState<'notes'|'experience'>(noteIndex==='experience'?'experience':'notes');
  useLayoutEffect(()=>{if(noteIndex==='experience')setLibraryMode('experience')},[noteIndex]);
  const [directory, setDirectory] = useState(initialDirectory);
  const [sourceNote, setSourceNote] = useState<ExperienceSource>();
  const answerPassage = useMemo(() => sourceNote?.answerId && sourceNote.selection ? {answerId:sourceNote.answerId, selection:sourceNote.selection} : undefined, [sourceNote]);
  const [staged, setStaged] = useState<{ note: KnowledgeNote; draft?: NoteDraft }>();
  const [latest, setLatest] = useState<KnowledgeNote>();
  const [firstSheet,setFirstSheet] = useState(blankNote);
  const [,refreshDraftList]=useState(0);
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
  const [filter, setFilter] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const filterField = useRef<HTMLInputElement>(null);
  const today = useHomeClock(projects);
  const {receipts, tasksByNote} = useMemo(() => projectNoteActivity(projects,library.notes,today.getTime()),[projects,library.notes,today]);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const seenDraft = useRef<NoteDraft | undefined>(undefined);
  useLayoutEffect(() => {
    if (!initialDraft || seenDraft.current === initialDraft) return;
    seenDraft.current = initialDraft;
    const note = blankNote();
    setSelected(note.id);
    setStaged({ note, draft: initialDraft });
  }, [initialDraft]);
  const saved = useMemo(() => {
    const notes = new Map(library.notes.map(note => [note.id, note]));
    if (latest && !deletionIds.has(latest.id) && !notes.has(latest.id)) notes.set(latest.id, latest);
    return notes;
  },[library.notes, latest, deletionIds]);
  const reviewLayout = document.documentElement.dataset.workbench === 'desktop';
  // The desktop editor replaces the directory. Updates to an open saved note
  // don't need to merge every draft, sort the library or format its dates.
  const opened = reviewLayout && selected ? saved.get(selected) : undefined;
  const visible = opened ? [] : [...saved.values(), ...unpublishedNotes(new Set([...saved.keys(),...deletionIds]))]
    .map(note => {
      const draftAt = unsavedEditTime(note.id);
      return { note, draftAt, at: draftAt ?? note.updatedAt };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
  const chosen = opened ?? visible.find(row => row.note.id === selected)?.note ?? (staged && !deletionIds.has(staged.note.id) && selected === staged.note.id ? staged.note : visible[0]?.note) ?? firstSheet;
  const create = () => {
    setLibraryMode('notes');
    setSourceNote(undefined);
    setFilter('');
    const note = blankNote();
    setSelected(note.id);
    setStaged({ note });
  };

  const query = filter.trim().toLocaleLowerCase();
  const allEntries = visible.filter(({note})=>!isProjectWorkingNote(note) && !isAnalysisNoteId(note.id))
    .map(row=>({...row,...listDate(row.at,today,yesterday)}));
  const entries = !query ? allEntries : allEntries.filter(({note}) => note.title.toLocaleLowerCase().includes(query) ||
    note.body.toLocaleLowerCase().includes(query));
  const returnId = useRef<string | undefined>(undefined);
  const inEditor = !!selected && chosen.id === selected;
  const showDirectory = reviewLayout && !inEditor && libraryMode === 'notes';
  const outlineCounts = useMemo(() => showDirectory ? pendingOutlineCounts(projects) : undefined, [projects, showDirectory]);
  const showLibrary = useCallback((event?: Event) => {
    if (event instanceof CustomEvent && typeof event.detail === 'string') returnId.current = event.detail;
    else {returnId.current=undefined;setLibraryMode(event instanceof CustomEvent&&event.detail?.mode==='experience'?'experience':'notes')}
    setSelected(undefined);
    setFilter('');
    setSearchOpen(false);
  }, []);
  useEffect(() => {
    if (!reviewLayout) return;
    window.addEventListener('quandeck:workbench-open-library', showLibrary);
    return () => window.removeEventListener('quandeck:workbench-open-library', showLibrary);
  }, [reviewLayout, showLibrary]);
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
  function openFromLibrary(id: string, source?: ExperienceSource) {
    setSourceNote(source);
    returnId.current = id;
    setSelected(id);
    setFilter('');
    setSearchOpen(false);
    window.scrollTo(0, 0);
  }
  const unified=reviewLayout&&!isAnalysisNoteId(chosen.id)&&!isProjectWorkingNote(chosen);
  const chatActivity=useMemo(()=>{
    if(!unified||!inEditor||chosen.studio?.kind==='travel')return;
    return noteChatActivity(chosen,projects,receipts.get(chosen.id)??[]);
  },[unified,inEditor,chosen,projects,receipts]);
  const minute=useVisibleClock(60000,!!chatActivity?.rows.length);
  const activity=useMemo(()=>chatActivity && {...chatActivity,
    appointments:chatActivity.rows.length?taskAppointments(projects,library.notes,minute):undefined},
  [chatActivity,projects,library.notes,minute]);
  const sourceBack=chosen.id===target?backAction:undefined;
  const noteEditor=<NoteEditor backControl={sourceBack && <BackButton {...sourceBack}/>} embedded={unified} initialAnswerId={sourceNote?.noteId === chosen.id ? sourceNote.answerId : chosen.id === target ? answerId : undefined} answerPassage={sourceNote?.noteId === chosen.id ? answerPassage : undefined} library={library} onOpenWorkspaceSource={onOpenWorkspaceSource} projects={projects} key={chosen.id} linkedTasks={tasksByNote.get(chosen.id)} receiptAnchors={receipts.get(chosen.id)} onOpenReceipt={onOpenReceipt} selection={sourceNote?.noteId === chosen.id && !sourceNote.answerId ? sourceNote.selection : chosen.id === target ? selection : undefined} targetTodo={chosen.id === target ? todoId : undefined} targetLine={chosen.id === target ? lineIndex : undefined} quote={chosen.id === target ? quote : undefined} note={chosen} isSaved={saved.has(chosen.id)}
    initialDraft={staged?.note.id===chosen.id?staged.draft:undefined} onSaved={setLatest}/>;
  const preferred=!chosen.studio||!saved.has(chosen.id)||!!sourceNote||
    chosen.id===target&&!!(answerId||todoId||lineIndex!==undefined||selection||quote)||!!unsavedEditTime(chosen.id);
  const hasWork=!!(chosen.annotations?.length||chosen.expansions.length||chosen.todos?.length||
    tasksByNote.get(chosen.id)?.length||receipts.get(chosen.id)?.length||chosen.ideaFlow);
  return <>
    {error && <p className="qd-knowledge-message" role="status">{error}</p>}
    {cleanupError && <p role="status" className="qd-knowledge-message">笔记附件尚未清理完。 <button type="button" onClick={cleanup}>重试清理</button></p>}
    {deleting && <DeleteNoteDialog note={deleting} close={()=>setDeleting(undefined)} deleted={()=>{
      if(latest?.id===deleting.id)setLatest(undefined);
      if(staged?.note.id===deleting.id)setStaged(undefined);
      if(selected===deleting.id)setSelected(undefined);
      setDeleting(undefined);
    }}/>}
    {reviewLayout && !inEditor ? <LibraryReview indexRequested={!!noteIndex} projects={projects} notes={library.notes} onDesk={onDesk}
      mode={libraryMode} onMode={setLibraryMode} experience={searchSlot => <ExperienceDirectory projects={projects} searchSlot={searchSlot} state={directory} onChange={setDirectory}
        openSource={openSource} linkFor={sourceLink}/>}
      entries={allEntries} returnId={libraryMode === 'notes' ? returnId.current : undefined} onOpen={openFromLibrary}
      onDelete={setDeleting}
      badge={note => <ReceiptBadge count={unreadTripCount(note)+unreadReceiptCount(receipts.get(note.id), note.readReceiptIds)+(outlineCounts?.get(note.id)??0)}/>}
      onCreate={() => { returnId.current = undefined; create(); window.scrollTo(0, 0); }}
    /> : unified ?
      <StudioWorkspace backLabel={sourceBack?.label} tripReceipts={receipts.get(chosen.id)} tripSources={chosen.id===target&&tripSources} key={chosen.id} openNote={openFromLibrary} progressId={chosen.id===target?progressId:undefined}
        openTask={(id,taskId)=>onOpenWorkspaceSource({page:'projects',id,taskId})} library={library} note={inStudio(chosen)} back={sourceBack?.onClick??(()=>showLibrary(new CustomEvent('return',{detail:chosen.id})))}
        formatting={{openDestination:onOpenWorkspaceSource,pane:noteEditor,preferred,hasWork,activity,openReceipt:onOpenReceipt,flush:()=>flushDraft(noteDraftSession(chosen,saved.has(chosen.id)),true)}}/> :
      <div className={'qd-knowledge-split qd-notebook' + (reviewLayout ? ' qr-library-editor' : '')}>
      {reviewLayout ? null : <aside className="qd-knowledge-list" aria-label="笔记列表">
        <header className="qd-notes-list-actions">
          <button className="qd-btn primary" type="button" onClick={create}><Icon name="plus" size={16}/>新建</button>
          <button type="button" className="qd-icon-btn" aria-expanded={searchOpen} aria-label="搜索笔记" title="搜索笔记"
            onClick={() => {
              setSearchOpen(!searchOpen);
              if (searchOpen) setFilter('');
              else requestAnimationFrame(() => filterField.current?.focus());
            }}><Icon name="search" size={19}/></button>
        </header>
        {searchOpen && <input ref={filterField} className="qd-note-filter" type="search" aria-label="筛选笔记" placeholder="搜索标题或正文"
          value={filter} onChange={event => setFilter(event.target.value)} onKeyDown={event => {
            if (event.key === 'Escape') { setSearchOpen(false); setFilter(''); }
          }} />}
        {entries.length ? <ul>{entries.map(({note: item, group, label, draftAt, at}, index) => <li key={item.id}>
          {(index === 0 || group !== entries[index - 1].group) && <h3 className="qd-note-group">{group}</h3>}
          <div className="qd-note-list-row">
          <button type="button" aria-current={chosen.id === item.id ? 'true' : undefined} onClick={() => setSelected(item.id)}>
            <NoteThumbnail note={item} icon={noteLinks(item.body).length ? 'link' : 'pencil'}/>
            <strong className="qnr-note-name"><span>{item.title}</span><ReceiptBadge count={unreadTripCount(item)+unreadReceiptCount(receipts.get(item.id),item.readReceiptIds)}/></strong>
            <small>{draftAt && "草稿 · "}<time dateTime={at}>{label}</time></small>
          </button>
          <button type="button" className="qd-note-delete" aria-label="删除笔记" title="删除笔记"
            onClick={()=>setDeleting(item)}><Icon name="trash" size={16}/></button>
          </div>
        </li>)}</ul> : <p className="qd-knowledge-list-empty">{query ? '没有匹配的笔记' : '写下第一篇笔记，就会出现在这里。'}</p>}
      </aside>}
      {noteEditor}
    </div>}
  </>;
}

export { NoteEditor as ProjectWorkingEditor };
