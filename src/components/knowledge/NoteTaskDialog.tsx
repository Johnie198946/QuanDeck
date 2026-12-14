import { MethodSuggestions } from '../../../ui/workbench/MethodSuggestions';
import { deliverCanvasMaterials } from '../../data/canvasTaskMaterials';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { NoteDispatchDirectory } from './NoteDispatchDirectory';
import { NoteResultContinuation, useNoteContinuation } from './NoteResultContinuation';
import { dispatchSourceKey, type NoteSourceRef } from '../../data/noteTaskSource';
import { DeferredNoteImage } from './NoteThumbnail';
import { copyNoteDispatchFiles, isNoteImage, type DispatchPictureChoices } from '../../data/noteDispatchPictures';
import { MAX_TASK_ATTACHMENTS, inlineNoteImages } from '../../data/taskAttachments';
import { normalFileLimit, saveOutputFile } from '../../data/outputFiles';
import type { OutputAttachment } from '../../data/types';
import { clearProjectDraft, projectDraftInput, storeProjectDraft, type ProjectIntake, type SavedProjectDraft } from '../../data/projectIntake';
import { ProjectConflictActions, ProjectIntakeFields } from '../projects/ProjectIntakeFields';
import { AgentLogo } from '../ui/AgentLogo';
import { projectBackground } from '../../data/projectUnderstanding';
import { noteRequirement } from '../../data/noteRequirement';
import { noteLogicGroups, findNoteLogicGroups } from '../../data/noteDispatchLogic';
import { useKnowledgeLibrary } from './useKnowledgeLibrary';
import { readKnowledge } from '../../data/knowledgeStore';
import { hashText } from '../../data/contentHash';
import { projectMaterialContext, visibleTaskMaterials } from '../../data/taskMaterialContext';
import { createMaterialRecall } from '../../data/materialRecall';
import { MaterialList } from '../projects/TaskMaterials';
import { sendNoteDispatch } from '../../data/sendNoteDispatch';
import type { RuntimeCommands } from '../../data/runtimeContracts';
import { desktopHost } from '../../integration/desktop';
import { canAttemptAgentDispatch } from '../../integration/agentProfiles';
import { testForConfig, useConfiguredAgents } from '../../integration/configuredAgents';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import '../work/task-handoff.css';
import './note-send.css';

export interface NoteTaskSource extends NoteSourceRef {
  noteTitle: string;
  text: string;
  selected?: boolean;
  localDraft?: boolean;
  pictures?: DispatchPictureChoices;
  draftUrls?: ReadonlyMap<string,string>;
  continueFrom?: {projectId:string; artifactId:string};
  sourceDueAt?:string;
}

interface SendPreference { projectId:string; agentId:string; methodId?:string; methodIds?:string[]; customTags?:string[]; customSource?:string }
function readPreference(key:string): SendPreference | undefined {
  try {
    const record = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (record && ['projectId','agentId'].every(field => typeof record[field] === 'string') &&
        [record.methodIds, record.customTags].every(value => value === undefined || (Array.isArray(value) && value.every(item=>typeof item==='string')))) return record;
  } catch { /* Storage can be unavailable in private browsing. */ }
}

export interface NoteSendReceipt { projectId:string; taskId:string; message:string; acknowledged?:boolean }
const lastDestinationKey = 'quandeck.note-dispatch.last-destination.v1';

export function NoteTaskDialog({ source, onDispatched, onOpenTask, onClose }: { source: NoteTaskSource; onDispatched?: (receipt:NoteSendReceipt) => void; onOpenTask: (task: { projectId:string; taskId:string }) => void; onClose: () => void }) {
  const { api, snap, projectSnapshots, refreshProjects, toast } = useWorkdeck();
  const projects = useMemo(() => [snap,...projectSnapshots.filter(row => row.project.id !== snap.project.id)]
    .filter(row => row.project.id && !row.project.deletedAt),[snap,projectSnapshots]);
  const brief = useMemo(() => noteRequirement(source.text, !!source.answerRef), [source.text,source.answerRef]);
  const additionalCriteria = brief.criteria.filter(value=>!source.text.split(/\r?\n/u).some(line=>line.trim().replace(/^[-*•]\s+/u,'')===value.trim().replace(/^[-*•]\s+/u,'')));
  const preferenceKey = 'quandeck.note-dispatch.destination.v1.' + source.noteId;
  const [preferred] = useState(() => readPreference(preferenceKey));
  const [lastDestination] = useState(() => readPreference(lastDestinationKey));
  const [projectId, setProjectId] = useState(() =>
    source.continueFrom?.projectId ?? source.answerRef?.projectId ?? source.receiptSource?.projectId ?? [preferred?.projectId, lastDestination?.projectId].find(id => projects.some(row => row.project.id === id)) ?? projects[0]?.project.id ?? '');
  const [intake,setIntake] = useState<ProjectIntake>(()=>({
    name:source.noteTitle.trim().slice(0,80), goal:brief.goal.slice(0,2500), context:'', owner:'', deadline:'', files:[],
  }));
  const {name,goal,context:background} = intake;
  const intakeEdits = useRef(new Set<keyof ProjectIntake>());
  const updateIntake = <K extends keyof ProjectIntake>(key:K,value:ProjectIntake[K]) => {
    intakeEdits.current.add(key);
    setIntake(current=>({...current,[key]:value}));
  };
  const setBackground = (value:string) => updateIntake('context',value);
  const [optionsOpen,setOptionsOpen] = useState(false);
  const projectDraft = useRef<SavedProjectDraft | undefined>(undefined);
  const requestId = useRef<string>('');
  if (!requestId.current) requestId.current = crypto.randomUUID();
  const [noteFileIds,setNoteFileIds] = useState(() => source.pictures?.suggested.map(file=>file.id) ?? []);
  const [extraFiles,setExtraFiles] = useState<File[]>([]);
  const [textOnly,setTextOnly] = useState(false);
  const selectedNoteFiles = source.pictures?.options.filter(file=>noteFileIds.includes(file.id)) ?? [];
  const savedNoteFiles = useRef<{projectId:string;selection:string;files:OutputAttachment[]} | undefined>(undefined);
  const previousProject = useRef(projectId);
  const [creationConflict,setCreationConflict] = useState<{id:string;name:string}>();
  const [createdProject,setCreatedProject] = useState<{id:string;name:string}>();
  const completedDraft = useRef(false);
  const creating = !projectId;
  const [agentChoice, setAgentChoice] = useState<string>();
  const [methods,setMethods] = useState<ReturnType<typeof noteLogicGroups>>([]);
  const [methodIds,setMethodIds] = useState<string[]>([]);
  const [customTags,setCustomTags] = useState<string[]>([]);
  const [tagQuery,setTagQuery] = useState('');
  const [editingTags,setEditingTags] = useState(false);
  const sourceKey = dispatchSourceKey(source,source.text,source.selected ? 'selection' : 'line');
  const draftKey = 'note-dispatch:' + sourceKey;
  const [methodState,setMethodState] = useState<'loading'|'ready'|'error'>('loading');
  const {library, ready:libraryReady, error:libraryError} = useKnowledgeLibrary();
  const [sent, setSent] = useState<{ projectId: string; taskId: string; message: string; title:string; retryable?:boolean }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const target = projects.find(row => row.project.id === projectId);
  const [scheduleLater,setScheduleLater]=useState(false);
  const [scheduleDate,setScheduleDate]=useState('');
  const [scheduleTime,setScheduleTime]=useState('');
  const [duration,setDuration]=useState('');
  const chosenDate=scheduleDate || target?.date || snap.date || new Date().toLocaleDateString('en-CA');
  const continuation = useNoteContinuation(target,library.notes,source.noteId,projects,source.continueFrom ? '' : source.text,source.continueFrom?.artifactId);
  const assignment = continuation.requirement === source.text ? '' : continuation.requirement;
  useEffect(() => { if (continuation.enabled) void refreshProjects().catch(() => {}); }, [continuation.enabled, refreshProjects]);
  const continuing = !!projectId && continuation.enabled;
  const materialContext = creating ? [goal,background].filter(Boolean).join('\n') : target && projectMaterialContext(target);
  const findMaterial = useMemo(() => optionsOpen ? createMaterialRecall(library.notes) : undefined, [library.notes,optionsOpen]);
  const materialMatches = useMemo(() => findMaterial ? visibleTaskMaterials(findMaterial,{
    text:source.text, context:materialContext, projectId:projectId || undefined, projectName:target?.project.name ?? name.trim(),
    ...(source.todoId && {exclude:{noteId:source.noteId,todoId:source.todoId}}),
  }) : [], [findMaterial,source.text,source.noteId,source.todoId,projectId,target?.project.name,name,materialContext]);
  const {configured,reusableProfiles,tested} = useConfiguredAgents(target?.agents ?? []);
  const runtime = api as typeof api & Partial<RuntimeCommands>;
  const canRun = api.mode === 'live' && typeof runtime.dispatchProjectTask === 'function';
  const host = desktopHost();
  const available = new Map<string,string>();
  if (canRun) {
    for (const profile of configured) {
      const id = profile.agentId || profile.tool;
      const binding = target?.runtimeConnections?.[id];
      if ((profile.scope === 'application' || binding?.connectionId === profile.connectionId || (host && reusableProfiles.includes(profile))) &&
          canAttemptAgentDispatch(profile,binding,testForConfig(profile,tested))) available.set(id,profile.displayName || target?.agents.find(a => a.id === id)?.name || id);
    }
    for (const agent of target?.agents ?? []) {
      const binding = target?.runtimeConnections?.[agent.id];
      if (binding && canAttemptAgentDispatch(undefined,binding)) {
        available.set(agent.id,agent.name);
      }
    }
  }
  const defaultId = target && available.has(target.defaultAgent) ? target.defaultAgent : available.keys().next().value ?? '';
  const remembered = [preferred, lastDestination].find(pref => pref?.projectId === projectId && available.has(pref.agentId));
  const agentId = agentChoice ?? remembered?.agentId ?? defaultId;
  const agentLabel = available.get(agentId) || agentId;
  const missingAgent = !available.size;
  const [directory, setDirectory] = useState('');
  const connectedDirectory = target?.runtimeConnections?.[agentId]?.projectPath;
  const assignedDirectory = target?.project.workspacePath || connectedDirectory;
  const canSelectDirectory = !!agentId && !!host?.chooseDirectory;
  const folderScope = useRef('');
  folderScope.current = JSON.stringify([projectId,agentId]);
  const effectiveDirectory = directory || assignedDirectory || '';
  const taskSourceDirectory = projectId && directory && (directory !== assignedDirectory || (!!connectedDirectory && directory !== connectedDirectory)) ? directory : undefined;
  function sendBlockReason() {
    if (projectId && !target && createdProject?.id !== projectId) return '原项目已不可用，请选择目标项目。';
    if (creating && (!name.trim() || !goal.trim())) return '请填写项目名称和项目目标。';
    if (continuing && continuation.issue) return continuation.issue;
    if (continuing && !agentId) return '请选择接收成果的 Agent。';
    if (scheduleLater && (!chosenDate || !scheduleTime || duration && (!Number.isInteger(Number(duration)) || Number(duration)<1 || Number(duration)>1440))) return '请选择开始时间，预计分钟可留空。';
    if (agentId && !available.has(agentId)) return 'Agent 连接已变化，请重新选择。';
    return methodState === 'loading' ? '正在读取执行思路…' : '';
  }
  const blockReason = sendBlockReason();
  const changeProject = (id:string) => {
    if (!id && completedDraft.current) {
      requestId.current = crypto.randomUUID();
      projectDraft.current = undefined;
      completedDraft.current = false;
    }
    setProjectId(id);
    continuation.reset();
    setDirectory(!id ? projectDraft.current?.workspacePath ?? '' : '');
    setCreationConflict(undefined);
    setAgentChoice(undefined);
    setError('');
    if(id) previousProject.current=id;
  };
  const selected = methodIds.flatMap(id => methods.filter(group => group.id === id));
  const logic = selected.flatMap(group => group.steps);
  const matches = findNoteLogicGroups(methods.filter(group => !methodIds.includes(group.id)),tagQuery);
  const addMethod = (id:string) => {
    setMethodIds(current=>current.includes(id) ? current : [...current,id]);
    setTagQuery('');
    setEditingTags(false);
  };
  const addCustom = () => {
    const tag = tagQuery.trim();
    if (!tag) return;
    setCustomTags(current=>current.includes(tag) ? current : [...current,tag]);
    setTagQuery('');
    setEditingTags(false);
  };
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, [source.noteId]);
  const restoredFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!libraryReady || restoredFor.current === sourceKey) return;
    restoredFor.current = sourceKey;
    if (libraryError) { setMethodState('error'); return; }
    const groups = noteLogicGroups(library);
    setMethods(groups);
    if (preferred) {
      const ids = preferred.methodIds ?? (preferred.methodId ? [preferred.methodId] : []);
      setMethodIds(ids.filter(id => groups.some(group=>group.id===id)));
      if (preferred.customSource === sourceKey) setCustomTags(preferred.customTags ?? []);
    } else {
      const related = groups.find(group=>group.noteIds.includes(source.noteId));
      setMethodIds(related ? [related.id] : []);
    }
    setMethodState('ready');
  }, [library, libraryReady, libraryError, preferred, sourceKey, source.noteId]);

  function draftForCreation(saved?: SavedProjectDraft): SavedProjectDraft {
    if (!saved) return {...intake,id:requestId.current,tasks:[],supplement:''};
    // Retain the full form's plan and apply edits made in the shortcut after returning.
    const edits = Object.fromEntries(Array.from(intakeEdits.current, key=>[key,intake[key]]));
    const changed = Array.from(intakeEdits.current).some(key=>key !== 'owner' && intake[key] !== saved[key]);
    return {...saved,...edits,...(changed && {analysis:undefined,needsUpdate:false,omitted:[]})};
  }

  function selectCreated(id:string,projectName:string) {
    setCreatedProject({id,name:projectName});
    setAgentChoice(agentId);
    completedDraft.current = true;
    previousProject.current = id;
    setProjectId(id);
  }

  function retainDraft(draft: SavedProjectDraft) {
    requestId.current=draft.id;
    projectDraft.current=draft;
    completedDraft.current=false;
    setCreationConflict(undefined);
    setError('');
  }

  async function usePreviouslyCreated() {
    if (!creationConflict || pending.current) return;
    pending.current=true; setBusy(true);
    const draft = {...draftForCreation(projectDraft.current),id:crypto.randomUUID(),workspacePath:directory};
    try {
      await storeProjectDraft(draftKey,draft);
      selectCreated(creationConflict.id,creationConflict.name);
      retainDraft(draft);
      setDirectory('');
    } catch { setError('本次填写未能保存为草稿，请重试。'); }
    finally { pending.current=false;setBusy(false); }
  }

  async function send(event: Pick<FormEvent,'preventDefault'>, retry=false, saveOnly=false) {
    event.preventDefault();
    if (pending.current || (sent && !retry)) return;
    if (!agentId && !saveOnly) { setError('请先选择可执行任务的 Agent。'); return; }
    setBusy(true);
    pending.current = true;
    setError('');
    setCreationConflict(undefined);
    try {
      if (blockReason) throw Error(blockReason);
      if (!continuing && source.pictures?.needsChoice && !selectedNoteFiles.some(isNoteImage) && !extraFiles.some(isNoteImage) && !textOnly) throw Error('请选择配图，或勾选「不附配图」。');
      if (selectedNoteFiles.length + extraFiles.length > MAX_TASK_ATTACHMENTS) throw Error('每个任务最多添加 20 个附件');
      const { noteId, lineIndex, todoId, selection, answerRef } = source;
      if (source.localDraft || answerRef) {
        const latest = await readKnowledge();
        const note = latest.notes.find(note => note.id === noteId);
        if (latest.deletedNoteIds?.includes(noteId) || !note)
          throw Error('来源笔记已删除，请关闭后重新选择');
        if (answerRef) {
          const answer = note.expansions.find(item => item.id === answerRef.id);
          if (!answer || hashText(answer.answer) !== answerRef.answerHash || answer.selection.quote !== selection?.quote ||
              answer.discussionProjectId !== answerRef.projectId)
            throw Error('这条 AI 回答已变更或移除，请关闭后重新选择。');
        }
      }
      const noteSource = {noteId,lineIndex,todoId,selection,...(source.ideaRun && {ideaRun:source.ideaRun}),...(answerRef && {answerRef}),...(source.receiptSource && {receiptSource:source.receiptSource})};
      const key = dispatchSourceKey(noteSource,source.text,source.selected ? 'selection' : 'line');
      let id = projectId;
      if (!id) {
        const input = await projectDraftInput(draftForCreation(projectDraft.current),directory);
        const created = await api.createProject(input);
        if (created.conflictingProject) setCreationConflict(created.conflictingProject);
        if (!created.ok || !created.projectId) throw Error(created.message || '未创建项目');
        id = created.projectId;
        selectCreated(id,input.name);
        if (projectDraft.current) await clearProjectDraft(draftKey).catch(()=>{});
      }
      const includedTags = [...new Set([...customTags, tagQuery.trim()].filter(Boolean))];
      const latestLibrary = selected.length ? await readKnowledge() : undefined;
      const latestGroups = latestLibrary ? noteLogicGroups(latestLibrary) : [];
      const chosen = selected.map(group => {
        const current = latestGroups.find(item => item.id === group.id);
        if (!current) throw Error('所选执行思路已变化，请重新打开后选择');
        return current;
      });
      const logic = [...new Map(chosen.flatMap(group => group.steps).map(step => [step.id,step])).values()];
      const scopes = chosen.flatMap(group => group.canvasScope ? [group.canvasScope] : []);
      const canvasFiles = latestLibrary ? await deliverCanvasMaterials(id,latestLibrary,scopes) : [];
      const materialHint = canvasFiles.length ? ['读取附件「画布输入.json」及其关联的原文件。依照连线的方向，从来源节点取出指定信息交给目标节点。引用资料包含原文和已有结果，核对来源与时间。'] : [];
      const independent = !!agentId && !!source.selected;
      const feedback = !continuing && !independent ? assignment.trim() : '';
      if (feedback.length > 1000) throw Error('请将这条 AI 消息缩短到 1000 字以内。');
      const instructions = [...new Set([...chosen.flatMap(group=>group.instructions??[]), ...materialHint, ...includedTags, ...(feedback ? [feedback] : [])])];
      const fixed = continuing ? await continuation.freeze(() => api.listProjects()) : undefined;
      const gallery=library.notes.find(row=>row.id===noteId)?.pictureGallery;
      const noteFileKey = JSON.stringify(selectedNoteFiles.map(file=>[file.id,gallery?.pictures[file.id]?.revision]));
      if (!savedNoteFiles.current || savedNoteFiles.current.projectId!==id || savedNoteFiles.current.selection!==noteFileKey) {
        const copies = await copyNoteDispatchFiles(id,noteId,selectedNoteFiles,source.draftUrls,gallery);
        savedNoteFiles.current = {projectId:id,selection:noteFileKey,files:copies};
      }
      const uploaded: OutputAttachment[] = [];
      for (const file of extraFiles) uploaded.push(await saveOutputFile(id,file,true,true));
      const noteFiles = [...new Map([...savedNoteFiles.current.files,...uploaded].map(file=>[file.id,file])).values()];
      const attachments = [...new Map([...noteFiles,...canvasFiles,...(fixed?.files ?? [])].map(file=>[file.id,file])).values()];
      const inlineIds = inlineNoteImages(noteFiles).map(file=>file.id);
      const ordinaryFileIds = noteFiles.filter(file=>!inlineIds.includes(file.id)).map(file=>file.id);
      const analyzeOnArrival = !!host?.retryNoteTaskAnalysis && !continuing && !independent;
      const requirement = fixed?.origin.requirement || assignment.trim() || includedTags.join('\n');
      const origin = {key,analyzeOnArrival,...(independent && {assignment:{requirement}}),title:source.noteTitle,noteSource,logic,customTags:instructions,
        ...(source.todoId && source.sourceDueAt && {sourceDueAt:source.sourceDueAt}),
        ...(scheduleLater && {schedule:{date:chosenDate,start:scheduleTime,...(duration && {minutes:Number(duration)})}}),
        ...(fixed && {continuation:fixed.origin}), ...(canvasFiles.length && {canvasFileIds:[...new Set(canvasFiles.map(file=>file.id))]}),
        ...(fixed && ordinaryFileIds.length && {noteFileIds:ordinaryFileIds}),
        ...((fixed || canvasFiles.length || inlineIds.length < noteFiles.filter(isNoteImage).length) && {noteImageIds:inlineIds})};
      const result = agentId ? await sendNoteDispatch(runtime,{projectId:id,text:source.text,retry,attachments,...(taskSourceDirectory && {sourceDirectory:taskSourceDirectory}),origin:{...origin,dispatch:{agentId,logic,customTags:instructions}}}) :
        await api.createTaskWithAttachments(source.text,attachments,id,origin);
      if (!result.taskId) throw Error(result.message || '未创建任务，请重试');
      if (result.ok && agentId) {
        try {
          localStorage.setItem(lastDestinationKey,JSON.stringify({projectId:id,agentId}));
          if (methodState === 'ready') localStorage.setItem(preferenceKey,JSON.stringify({projectId:id,agentId,methodIds,customTags:includedTags,customSource:sourceKey} satisfies SendPreference));
        } catch { /* Sending works without remembering a destination. */ }
      } else if (result.ok && !agentId) { try { localStorage.removeItem(preferenceKey); } catch { /* optional local preference */ } }
      const message = result.message || '请打开任务查看当前进展。';
      if (result.ok && (analyzeOnArrival || result.dispatchMode !== 'conflict')) {
        let acknowledgement = agentId ? agentLabel + ' 已受理，结果会回到这条笔记。' : '仅保存任务，尚未派发。';
        if (agentId && (result.deferred || result.dispatchMode === 'split' || result.dispatchMode === 'joined' || result.dispatchMode === 'existing')) acknowledgement = message;
        if (analyzeOnArrival) acknowledgement = scheduleLater ? '已安排任务，正在准备项目分析。' : '任务已保存，项目分析会出现在帮你管。';
        let acknowledged = false;
        if (agentId && !analyzeOnArrival && !result.deferred && 'sessionId' in result && typeof result.sessionId === 'string') {
          const projects = await api.listProjects().catch(() => []);
          const session = projects.find(project=>project.project.id===id)?.sessions[result.sessionId];
          acknowledged = session?.taskId===result.taskId && session.dispatchPhase==='acknowledged';
        }
        if (onDispatched) onDispatched({projectId:id,taskId:result.taskId,message:acknowledgement,acknowledged});
        else { toast(acknowledgement); onClose(); }
      } else {
        setSent({projectId:id,taskId:result.taskId,title:result.ok ? '需要确认分工' : '派发需要处理',
          retryable:'retryable' in result && result.retryable === true,message});
      }
      void refreshProjects().catch(() => toast('任务记录刷新失败，请重新打开帮你管查看。','error'));
    } catch (cause) { dialog.current?.showModal(); setError(cause instanceof Error ? cause.message : '未收到保存结果，请重试'); }
    finally { pending.current = false; setBusy(false); }
  }

  function viewTask() {
    if (!sent) return;
    onOpenTask({projectId:sent.projectId,taskId:sent.taskId});
    onClose();
  }

  const suggestedIds = new Set(source.pictures?.suggested.map(file=>file.id));
  const primaryFiles = source.pictures?.options.filter(file=>isNoteImage(file) || suggestedIds.has(file.id)) ?? [];
  const otherFiles = source.pictures?.options.filter(file=>!isNoteImage(file) && !suggestedIds.has(file.id)) ?? [];
  function fileOption(file: OutputAttachment) {
    const preview = source.draftUrls?.get(file.id);
    return <label key={file.id}>
      <input type="checkbox" checked={noteFileIds.includes(file.id)} disabled={busy} onChange={event=>{
        setNoteFileIds(event.target.checked ? [...noteFileIds,file.id] : noteFileIds.filter(id=>id!==file.id));
        if (isNoteImage(file)) setTextOnly(false);
        setError('');
      }}/>
      {isNoteImage(file) && file.size <= normalFileLimit && (preview ? <img src={preview} alt=""/> : <DeferredNoteImage noteId={source.noteId} file={file} alt=""/>)}
      <span>{file.name}</span>
    </label>;
  }

  const directoryField = agentId && (canSelectDirectory || effectiveDirectory) && <NoteDispatchDirectory
          folder={effectiveDirectory} custom={!!directory} canChoose={canSelectDirectory} creating={creating}
          busy={busy} reset={()=>{setDirectory('');}} choose={async()=>{
            const scope=folderScope.current;
            try { const folder=await host?.chooseDirectory(); if (folder && scope===folderScope.current) { setDirectory(folder); setError(''); } }
            catch { if (scope===folderScope.current) setError('文件夹未能打开，请重试'); }
          }}/>;

  const destinationAction = (projects.length>0 || (!creating && !target)) && <button type="button" className="qd-destination-toggle" disabled={busy} onClick={()=>{
    if (creating) changeProject(projects.find(row=>row.project.id===previousProject.current)?.project.id ?? projects[0].project.id);
    else changeProject('');
  }}><Icon name={creating?'chevron-left':'plus'} size={13}/>{creating?'选择已有项目':'新建项目'}</button>;

  return createPortal(<dialog ref={dialog} className={'qd-handoff-dialog qd-note-send'+(continuing ? ' is-continuation' : '')} aria-labelledby="note-task-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form onSubmit={event => void send(event)} aria-busy={busy}>
      <header><h2 id="note-task-title">{sent?.title || '发送到帮你管'}</h2>
        <button data-qd-dismiss type="button" className="qd-icon-btn" disabled={busy} aria-label="关闭" onClick={onClose}><Icon name="close" size={18}/></button></header>
      <div className="qd-handoff-source"><small>{source.noteTitle || '未命名笔记'}{source.localDraft && ' · 本机草稿'}</small><strong>{brief.title}</strong>
        {!sent && brief.title !== source.text.trim() && <details className="qd-note-send-quote"><summary>{source.answerRef ? '查看任务内容' : '查看选段全文'}</summary><p>{source.text}</p></details>}
      </div>
      {sent ? <p role="status" className="qd-handoff-boundary">{sent.message}</p> : <>
        {creating && <div className="qd-note-project-intake">
          <ProjectIntakeFields compact value={intake} update={updateIntake} onError={setError} disabled={busy} nameLabel="新项目名称" destinationAction={destinationAction}/>
        </div>}
        <div className={'qd-note-send-route'+(creating?' is-new':'')}>
          {!creating && <div className="qd-handoff-field">
            <div className="qd-destination-heading">
              <label htmlFor="qd-note-destination">目标项目</label>{destinationAction}
            </div>
            <select id="qd-note-destination" value={projectId} disabled={busy} onChange={e=>changeProject(e.target.value)} required>
              {!target && <option value={projectId} disabled={createdProject?.id !== projectId}>{createdProject?.id === projectId ? createdProject.name : '原项目不可用，请选择项目'}</option>}
              {projects.map(row=><option key={row.project.id} value={row.project.id}>{row.project.name}</option>)}
            </select>
          </div>}
          <label className="qd-handoff-field">交给谁<span className="qd-note-recipient">
            {available.has(agentId) && <AgentLogo size={22} agent={target?.agents.find(agent=>agent.id===agentId) ?? {id:agentId,name:agentLabel,color:"#64748b"}}/>}
            <select value={agentId} disabled={busy} onChange={e => setAgentChoice(e.target.value)}>
            {Array.from(available,([id,label]) => <option key={id} value={id}>{label}</option>)}<option value="">{missingAgent ? '暂无可用 Agent' : '仅保存任务，稍后派发'}</option>
          </select></span></label>
        </div>
        {!continuing && <label className="qd-handoff-field qd-note-agent-message">给 AI 的消息
          <textarea rows={3} maxLength={agentId && source.selected ? 8000 : 1000} disabled={busy} value={assignment}
            onChange={event=>continuation.setRequirement(event.target.value)} placeholder="告诉 AI 要做什么、怎么做，或指出需要修改的地方…"/>
        </label>}
        {!creating && <NoteResultContinuation model={continuation} busy={busy}/>}
        {source.pictures && (source.pictures.options.length > 0 || source.pictures.needsChoice) &&
          <fieldset className="qd-send-pictures"><legend>{source.pictures.options.some(file=>!isNoteImage(file)) ? '随任务发送的原文附件' : '随任务发送的原文图片'}</legend>
            {!continuing && source.pictures.needsChoice && <small>{source.pictures.options.some(isNoteImage) ? '选段提到了图片，请选出对应的原图。' : '没有找到选段引用的原图。可以返回笔记粘贴图片。'}</small>}
            {primaryFiles.length>0 && <div className="qd-send-file-options">{primaryFiles.map(fileOption)}</div>}
            {otherFiles.length>0 && <details className="qd-send-other-files">
              <summary>其他笔记附件 <small>{otherFiles.length}</small></summary>
              <div className="qd-send-file-options">{otherFiles.map(fileOption)}</div>
            </details>}
            {!continuing && source.pictures.needsChoice && <label><input type="checkbox" checked={textOnly} disabled={busy} onChange={event=>{
              setTextOnly(event.target.checked);setNoteFileIds(selectedNoteFiles.filter(file=>!isNoteImage(file)).map(file=>file.id));setError('');
            }}/>不附配图</label>}
          </fieldset>}
        {missingAgent && <p className="qd-method-hint">当前没有可执行任务的 Agent。可在「设置 → Agent 管理」连接。</p>}
        <details className="qd-note-send-options" open={optionsOpen} onToggle={event=>setOptionsOpen(event.currentTarget.open)}>
          <summary>思路与设置{selected.length+customTags.length>0 && <small>{selected.length+customTags.length} 个思路</small>}</summary>
          <label className="qd-handoff-field">执行时间<select value={scheduleLater?'scheduled':'now'} disabled={busy}
            onChange={event=>setScheduleLater(event.target.value==='scheduled')}><option value="now">{host?.retryNoteTaskAnalysis && !continuing ? '分析后手动开始' : '立即执行'}</option><option value="scheduled">指定开始时间</option></select></label>
          {scheduleLater && <div className="qd-note-schedule-fields">
            <label className="qd-handoff-field">开始日期<input type="date" value={chosenDate} disabled={busy} required onChange={event=>setScheduleDate(event.target.value)}/></label>
            <label className="qd-handoff-field">开始时间<input type="time" value={scheduleTime} disabled={busy} required onChange={event=>setScheduleTime(event.target.value)}/></label>
            <label className="qd-handoff-field">预计分钟（可选）<input type="number" min={1} max={1440} value={duration} disabled={busy} onChange={event=>setDuration(event.target.value)}/></label>
          </div>}
          <div className="qd-handoff-field" onBlur={e=>{if (!e.currentTarget.contains(e.relatedTarget)) setEditingTags(false);}}>
            <label htmlFor="qd-method-search">执行思路</label>
            {(selected.length>0 || customTags.length>0) && <div className="qd-method-tags">
              {selected.map(group=><button type="button" key={group.id} disabled={busy} aria-label={'移除思路 '+group.title}
                onClick={()=>setMethodIds(methodIds.filter(id=>id!==group.id))}>{group.title}<Icon name="close" size={12}/></button>)}
              {customTags.map(tag=><button type="button" className="qd-custom-tag" key={tag} disabled={busy} aria-label={'移除补充 '+tag}
                onClick={()=>setCustomTags(customTags.filter(label=>label!==tag))}>{tag}<Icon name="close" size={12}/></button>)}
            </div>}

            {document.documentElement.dataset.workbench === 'desktop' ? <MethodSuggestions busy={busy} matches={matches} query={tagQuery}
              onQuery={setTagQuery} editing={editingTags} setEditing={setEditingTags}
              addMethod={addMethod} addCustom={addCustom}/> : <>            <input id="qd-method-search" placeholder="搜索帮你想的思路，或写下补充并按回车" maxLength={1000} disabled={busy}
              autoComplete="off" value={tagQuery} onFocus={()=>setEditingTags(true)}
              onChange={e=>{setTagQuery(e.target.value);setEditingTags(true);}}
              onKeyDown={e=>{
                if (e.nativeEvent.isComposing) return;
                if (e.key==='Enter') {e.preventDefault();const exact=matches.find(group=>group.title===tagQuery.trim());if(exact) addMethod(exact.id); else addCustom();}
                if (e.key==='Escape' && editingTags) {e.stopPropagation();e.preventDefault();setTagQuery('');setEditingTags(false);}
              }}/>
            {editingTags && (matches.length>0 || tagQuery.trim()) && <div className="qd-method-options">
              {matches.map(group=><button type="button" key={group.id} onClick={()=>addMethod(group.id)}>{group.title}</button>)}
              {tagQuery.trim() && <button type="button" onClick={addCustom}>添加补充「{tagQuery.trim()}」</button>}
            </div>}</>}
          </div>
          {selected.some(group=>group.canvasScope) && <small className="qd-method-hint">所选画布中的数据、关联笔记、原文件和方法结果将随任务发送。</small>}
          {logic.length>0 && <details className="qd-method-preview"><summary>随任务发送的 {logic.length} 条连线</summary><ol>
            {logic.map(step => <li key={step.id}><strong>{step.fromTitle} → {step.toTitle}</strong><span>{step.label} · {step.detail}</span></li>)}</ol></details>}
          {methodState === 'error' && <small className="qd-method-hint">帮你想的思路暂时无法读取，仍可手写补充。</small>}
          {!creating && target && (target.project.description || projectBackground(target)) && <details className="qd-project-intake"><summary>当前项目目标与背景</summary>
            {target.project.description && <p>{target.project.description}</p>}{projectBackground(target) && <p>{projectBackground(target)}</p>}
          </details>}
          <MaterialList matches={materialMatches} projectId={projectId}
            backgroundDraft={creating ? {text:background,setText:setBackground,busy} : undefined}/>
          <details className="qd-requirement"><summary>查看验收与交付</summary>
            <dl>{additionalCriteria.length>0 && <><dt>验收标准</dt><dd>{additionalCriteria.join('\n')}</dd></>}<dt>交付物</dt><dd>{brief.deliverable}</dd></dl>
          </details>
          <label className="qd-handoff-field">添加文件<input aria-label="添加任务文件" type="file" multiple disabled={busy}
            onChange={e=>{ setExtraFiles(Array.from(e.target.files ?? [])); setError(''); }}/></label>
          {directoryField}
        </details>
      </>}
      {error && <p role="alert" className="qd-handoff-error">{error}</p>}
      {creationConflict && <ProjectConflictActions disabled={busy} onUse={()=>void usePreviouslyCreated()} onNew={()=>{
        retainDraft({...draftForCreation(projectDraft.current),id:crypto.randomUUID(),workspacePath:directory});
      }}/>}
      {!sent && !busy && blockReason && <p id="qd-note-send-reason" role="status" className="qd-method-hint">{blockReason}</p>}
      <footer><button type="button" className="qd-btn ghost" onClick={onClose} disabled={busy}>{sent ? '继续写笔记' : '取消'}</button>
        {sent?.retryable && <button type="button" className="qd-btn mode" disabled={busy} onClick={e=>void send(e,true)}>{busy?'正在重试…':'重试派发原任务'}</button>}
        {sent ? <button type="button" className="qd-btn primary" disabled={busy} onClick={() => void viewTask()}>查看任务</button>
          : <button className={agentId ? "qd-btn primary" : "qd-btn ghost"} type={agentId ? "submit" : "button"} onClick={agentId ? undefined : e=>void send(e,false,true)}
              aria-describedby={!busy && blockReason ? 'qd-note-send-reason' : undefined} disabled={busy || !!blockReason}>
            {busy ? '正在发送…' : creating ? (agentId ? '创建并发送' : '仅保存任务') : agentId ? '发给 ' + agentLabel : '仅保存任务'}</button>}</footer>
    </form>
  </dialog>, document.body);
}
