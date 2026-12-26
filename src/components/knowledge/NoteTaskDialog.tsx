import {verifyPreparedSource} from '../../data/notePreparation';
import {outlineFailure} from '../projects/outlineRecovery';
import {useOutlineReview,useTaskAgents} from '../projects/OutlineReview';
import {ProgressTrail} from '../../../ui/workbench/ProgressTrail';
import {coverFile,sharedMaterial} from './sharedLinks';
import { MethodSuggestions } from '../../../ui/workbench/MethodSuggestions';
import { deliverCanvasMaterials } from '../../data/canvasTaskMaterials';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useProjectFolder } from '../settings/ProjectFolderSettings';
import { NoteDispatchDirectory } from './NoteDispatchDirectory';
import { NoteResultContinuation, useNoteContinuation } from './NoteResultContinuation';
import { dispatchSourceKey, type NoteSourceRef } from '../../data/noteTaskSource';
import { DeferredNoteImage } from './NoteThumbnail';
import { asksToOrganize, projectIntent, projectDestination, type NoteOrganization } from '../../data/subprojects';
import { noteQuoteLabel, copyNoteDispatchFiles, isNoteImage, type DispatchPictureChoices } from '../../data/noteDispatchPictures';
import { MAX_TASK_ATTACHMENTS, inlineNoteImages } from '../../data/taskAttachments';
import { normalFileLimit, saveOutputFile } from '../../data/outputFiles';
import type { OutputAttachment } from '../../data/types';
import { clearProjectDraft, projectDraftInput, storeProjectDraft, type ProjectIntake, type SavedProjectDraft } from '../../data/projectIntake';
import { ProjectConflictActions, ProjectIntakeFields } from '../projects/ProjectIntakeFields';
import { AgentLogo } from '../ui/AgentLogo';
import { projectProfile } from '../../data/projectUnderstanding';
import { noteRequirement } from '../../data/noteRequirement';
import { noteLogicGroups, findNoteLogicGroups } from '../../data/noteDispatchLogic';
import { useKnowledgeLibrary } from './useKnowledgeLibrary';
import { readKnowledge } from '../../data/knowledgeStore';
import { hashText } from '../../data/contentHash';
import { projectMaterialContext, visibleTaskMaterials } from '../../data/taskMaterialContext';
import { createMaterialRecall } from '../../data/materialRecall';
import { MaterialList } from '../projects/TaskMaterials';
import {useFormQuestion} from '../chat/useFormQuestion';
import {toolContext} from '../../state/workspaceChat';
import {newParallelPlan,parallelPlanIssue,ParallelPlanEditor} from '../projects/ParallelPlanEditor';
import {suggestedPlan} from '../../data/taskRouting';
import type {ParallelPlan} from '../../data/parallelTask';
import { sendNoteDispatch } from '../../data/sendNoteDispatch';
import {ExistingTasks,useExistingTasks} from '../projects/TaskEntry';
import {destinationGroup} from '../../data/noteTaskIdentity';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import '../work/task-handoff.css';
import './note-send.css';

export interface NoteTaskSource extends NoteSourceRef {
  preparation?:{revision:number;scope:string;goal:string;project?:string;sub?:string;agentId?:string;parallel?:boolean};
  noteTitle: string;
  text: string;
  selected?: boolean;
  localDraft?: boolean;
  pictures?: DispatchPictureChoices;
  draftUrls?: ReadonlyMap<string,string>;
  continueFrom?: {projectId:string; artifactId:string};
  fromWork?: {projectId:string;pins:import('../../data/projections/noteWork').WorkReferencePin[];plan?:string;onSaved:()=>void};
  sourceDueAt?:string;
  sourceDayEnd?:boolean;
}

interface SendPreference { projectId:string; agentId:string; methodId?:string; methodIds?:string[]; customTags?:string[]; customSource?:string }
function readPreference(key:string): SendPreference | undefined {
  try {
    const record = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (record && ['projectId','agentId'].every(field => typeof record[field] === 'string') &&
        [record.methodIds, record.customTags].every(value => value === undefined || (Array.isArray(value) && value.every(item=>typeof item==='string')))) return record;
  } catch { /* Storage can be unavailable in private browsing. */ }
}

export interface NoteSendReceipt { projectId:string; taskId:string; message:string; acknowledged?:boolean; openGroup?:boolean; linked?:boolean }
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
  const intent=source.prepared||source.fromWork||source.continueFrom||source.answerRef||source.receiptSource?undefined:projectIntent(source.text);
  const [chooseDestination,askDestination]=useState(!!source.prepared&&!source.preparation?.project&&projects.length>1);
  const [projectId, setProjectId] = useState(() =>
    chooseDestination ? '' : source.preparation?.project ?? source.fromWork?.projectId ?? source.continueFrom?.projectId ?? source.answerRef?.projectId ?? source.receiptSource?.projectId ?? projectDestination(intent,projects) ?? [preferred?.projectId, lastDestination?.projectId].find(id => projects.some(row => row.project.id === id)) ?? projects[0]?.project.id ?? '');
  const [intake,setIntake] = useState<ProjectIntake>(()=>({
    name:intent?.name??source.noteTitle.trim().slice(0,80), goal:brief.goal.slice(0,2500), context:'', owner:'', deadline:'', files:[],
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
  const share=useMemo(()=>source.prepared?undefined:sharedMaterial(source.text),[source.text,source.prepared]);
  const [cover,setCover]=useState(()=>coverFile(share?.image));
  const [extraFiles,setExtraFiles] = useState<File[]>([]);
  const [textOnly,setTextOnly] = useState(false);
  const selectedNoteFiles = source.pictures?.options.filter(file=>noteFileIds.includes(file.id)) ?? [];
  const savedNoteFiles = useRef<{projectId:string;selection:string;files:OutputAttachment[]} | undefined>(undefined);
  const previousProject = useRef(projectId);
  const [creationConflict,setCreationConflict] = useState<{id:string;name:string}>();
  const [createdProject,setCreatedProject] = useState<{id:string;name:string}>();
  const completedDraft = useRef(false);
  const creating = !projectId && !chooseDestination;
  const [agentChoice, setAgentChoice] = useState<string|undefined>(source.preparation?.agentId);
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
  const targetProfile = target && projectProfile(target);
  const [scheduleLater,setScheduleLater]=useState(false);
  const [scheduleDate,setScheduleDate]=useState('');
  const [scheduleTime,setScheduleTime]=useState('');
  const [duration,setDuration]=useState('');
  const chosenDate=scheduleDate || target?.date || snap.date || new Date().toLocaleDateString('en-CA');
  const continuation = useNoteContinuation(target,library.notes,source.noteId,projects,
    source.fromWork?source.fromWork.plan??'':source.continueFrom ? '' : share ? '请分析这条分享，提炼主要观点和证据，说明哪些信息需要核实。' : source.text,
    source.continueFrom?.artifactId,source.fromWork?.pins);
  const assignment = continuation.requirement === source.text ? '' : continuation.requirement;
  const instruction=[source.preparation?.goal.trim(),assignment.trim()].filter(Boolean).join('\n');
  useEffect(() => { if (continuation.enabled) void refreshProjects().catch(() => {}); }, [continuation.enabled, refreshProjects]);
  const continuing = !!projectId && continuation.enabled;
  const materialContext = creating ? [goal,background].filter(Boolean).join('\n') : target && projectMaterialContext(target);
  const findMaterial = useMemo(() => optionsOpen ? createMaterialRecall(library.notes) : undefined, [library.notes,optionsOpen]);
  const materialMatches = useMemo(() => findMaterial ? visibleTaskMaterials(findMaterial,{
    text:source.text, context:materialContext, projectId:projectId || undefined, projectName:target?.project.name ?? name.trim(),
    ...(source.todoId && {exclude:{noteId:source.noteId,todoId:source.todoId}}),
  }) : [], [findMaterial,source.text,source.noteId,source.todoId,projectId,target?.project.name,name,materialContext]);
  const {runtime,host,available,defaultId}=useTaskAgents(target);
  const outline=useOutlineReview();
  const remembered = [preferred, lastDestination].find(pref => pref?.projectId === projectId && available.has(pref.agentId));
  const [mode,setMode]=useState<'assign'|'manual'|'plan'>();
  const [scopeName,setScopeName]=useState(()=>target?.projectPlanning?.subprojects?.find(g=>g.id===source.preparation?.sub)?.name??'');
  const [newScope,setNewScope]=useState(false);
  const planning=!continuing && (mode==='plan' || (mode===undefined && (asksToOrganize(assignment) ||
    (!assignment.trim() && !!intent))));
  const manual=!continuing && mode==='manual';
  const groups=target?.projectPlanning?.subprojects??[];
  const preparedNote=source.preparation&&library.notes.find(n=>n.id===source.noteId&&!n.archivedAt);
  const existing=useExistingTasks(preparedNote&&!planning&&!continuing&&!sent?target:undefined,
    source.preparation?.goal??'',target?destinationGroup(target,scopeName):null,preparedNote);
  const [draftPlan,setDraftPlan]=useState<ParallelPlan|undefined>(()=>{
    if(!source.preparation?.parallel||available.size<2||!runtime.runParallelTask)return;
    const first=agentChoice||defaultId;
    return suggestedPlan(available,first,instruction)??newParallelPlan(available,first);
  });
  const canPlan=(available.size>1 || !!draftPlan) && !manual && !planning && !continuing && !scheduleLater && !!runtime.runParallelTask;
  const parallel=canPlan ? draftPlan : undefined;
  const automatic=canPlan && !parallel && agentChoice===undefined;
  const agentId = manual ? '' : parallel?.coordinatorId ?? agentChoice ?? (automatic?defaultId:remembered?.agentId) ?? defaultId;
  const lookup=useFormQuestion(JSON.stringify([draftKey,projectId,agentId]));
  const [notice,show]=useState('');
  const excerpt=noteQuoteLabel(source.text);
  const summary=source.preparation?.goal.trim().slice(0,100)||share?.title || (excerpt!==source.text.trim()?excerpt.split('\n')[0].slice(0,100):brief.title);
  const splitInstruction=assignment.trim() || '只拆分本次选段，先理解目标，缺少必要背景请先问我。请建议分工，由我确认。';
  const agentLabel = available.get(agentId) || agentId;
  const missingAgent = !available.size;
  const [directory, setDirectory] = useState('');
  const connectedDirectory = target?.runtimeConnections?.[agentId]?.projectPath;
  const projectFolder = useProjectFolder(target?.project.id);
  const assignedDirectory = projectFolder?.location?.automatic ? projectFolder.location.directory :
    projectFolder?.issue ? undefined : target?.project.workspacePath || connectedDirectory;
  const canSelectDirectory = !!agentId && !!host?.chooseDirectory;
  const folderScope = useRef('');
  folderScope.current = JSON.stringify([projectId,agentId]);
  const effectiveDirectory = directory || assignedDirectory || '';
  const taskSourceDirectory = projectId && directory && (directory !== assignedDirectory || (!!connectedDirectory && directory !== connectedDirectory)) ? directory : undefined;
  function sendBlockReason() {
    if (chooseDestination) return '请选择这次任务的目标项目。';
    if (projectId && !target && createdProject?.id !== projectId) return '原项目已不可用，请选择目标项目。';
    if (creating && (!name.trim() || !goal.trim())) return '请填写项目名称和项目目标。';
    if (planning && (!agentId || !host?.planNoteSubprojects)) return '拆分需要连接 Agent。也可以直接记为个人待办。';

    if (!planning && !continuing && newScope && !scopeName.trim()) return '请填写子项目名称。';
    if (continuing && continuation.issue) return continuation.issue;
    if (continuing && !agentId && !continuation.workOnly) return '请选择接收成果的 Agent。';
    if (!planning && scheduleLater && (!chosenDate || !scheduleTime || duration && (!Number.isInteger(Number(duration)) || Number(duration)<1 || Number(duration)>1440))) return '请选择开始时间，预计分钟可留空。';
    if (parallel) {
      const problem=parallelPlanIssue(parallel,available);
      if(problem)return problem;
    }
    if (agentId && !available.has(agentId)) return 'Agent 连接已变化，请重新选择。';
    return !planning && methodState === 'loading' ? '正在读取执行思路…' : '';
  }
  const blockReason = sendBlockReason();
  const changeProject = (id:string) => {
    askDestination(false);
    setDraftPlan(undefined);
    if (!id && completedDraft.current) {
      requestId.current = crypto.randomUUID();
      projectDraft.current = undefined;
      completedDraft.current = false;
    }
    setProjectId(id);
    setScopeName('');
    setNewScope(false);
    continuation.reset();
    setDirectory(!id ? projectDraft.current?.workspacePath ?? '' : '');
    setCreationConflict(undefined);
    setAgentChoice(undefined);
    setError('');
    if(id) previousProject.current=id;
  };
  const selected = planning ? [] : methodIds.flatMap(id => methods.filter(group => group.id === id));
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
    if(source.prepared){
      setMethodIds([]);
    } else if (preferred) {
      const ids = preferred.methodIds ?? (preferred.methodId ? [preferred.methodId] : []);
      setMethodIds(ids.filter(id => groups.some(group=>group.id===id)));
      if (preferred.customSource === sourceKey) setCustomTags(preferred.customTags ?? []);
    } else {
      const related = groups.find(group=>group.noteIds.includes(source.noteId));
      setMethodIds(related ? [related.id] : []);
    }
    setMethodState('ready');
  }, [library, libraryReady, libraryError, preferred, sourceKey, source.noteId, source.prepared]);

  function draftForCreation(saved?: SavedProjectDraft): SavedProjectDraft {
    if (!saved) return {...intake,id:requestId.current,tasks:[],supplement:''};
    // Retain the full form's plan and apply edits made in the shortcut after returning.
    const edits = Object.fromEntries(Array.from(intakeEdits.current, key=>[key,intake[key]]));
    const changed = Array.from(intakeEdits.current).some(key=>key !== 'owner' && intake[key] !== saved[key]);
    return {...saved,...edits,...(changed && {analysis:undefined,needsUpdate:false,omitted:[]})};
  }

  function selectCreated(id:string,projectName:string) {
    setCreatedProject({id,name:projectName});
    if(!automatic)setAgentChoice(agentId);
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
    if (pending.current || (sent && !retry) || existing.length) return;
    if (!agentId && !saveOnly && !manual) { setError('请先选择可执行任务的 Agent。'); return; }
    setBusy(true);
    pending.current = true;
    setError('');
    setCreationConflict(undefined);
    try {
      if (blockReason) throw Error(blockReason);
      show('');
      const read=agentId&&!source.prepared&&!parallel&&!retry&&!saveOnly&&!continuing&&assignment.trim()&&lookup.ask(assignment,{
        projectId:projectId||undefined,noteId:source.noteId,agentConnectionId:target?.runtimeConnections?.[agentId]?.connectionId
      },source.text,true);
      if(read){
        const answer=await read;
        show(answer.text);continuation.setRequirement('');return;
      }
      lookup.clear();
      if (!continuing && source.pictures?.needsChoice && !selectedNoteFiles.some(isNoteImage) && !extraFiles.some(isNoteImage) && !textOnly) throw Error('请选择配图，或勾选「不附配图」。');
      if (selectedNoteFiles.length + extraFiles.length + Number(!!cover) > MAX_TASK_ATTACHMENTS) throw Error('每个任务最多添加 20 个附件');
      const { noteId, lineIndex, todoId, selection, answerRef } = source;
      if (source.localDraft || answerRef || source.prepared) {
        const latest = await readKnowledge();
        const note = latest.notes.find(note => note.id === noteId);
        if (latest.deletedNoteIds?.includes(noteId) || !note)
          throw Error('来源笔记已删除，请关闭后重新选择');
        if(source.prepared){
          if(!source.preparation)throw Error('请重新核对任务草稿。');
          verifyPreparedSource(note,source.preparation.revision,source.text,source.preparation.scope,source.preparation.goal);
        }
        if (answerRef) {
          const answer = note.expansions.find(item => item.id === answerRef.id);
          if (!answer || hashText(answer.answer) !== answerRef.answerHash || answer.selection.quote !== selection?.quote ||
              answer.discussionProjectId !== answerRef.projectId)
            throw Error('这条 AI 回答已变更或移除，请关闭后重新选择。');
        }
      }
      const noteSource = {noteId,lineIndex,todoId,selection,...source.prepared&&{prepared:true as const},...(source.ideaRun && {ideaRun:source.ideaRun}),...(answerRef && {answerRef}),...(source.receiptSource && {receiptSource:source.receiptSource})};
      const request=source.fromWork?continuation.requirement.trim():source.text;
      const key = dispatchSourceKey(noteSource,request,source.selected ? 'selection' : 'line');
      let id = projectId;
      if (!id) {
        const input = await projectDraftInput(draftForCreation(projectDraft.current),directory);
        if(input.setup)input.setup.origin={noteId,title:source.noteTitle,text:selection?.quote||source.text,
          line:lineIndex,offset:selection?.offset,bodyHash:selection?.originalBodyHash,todoId,answerId:answerRef?.id};
        // Preserve the original selection with the task. It is not yet a confirmed project-wide goal.
        const created = await api.createProject(input.description?.trim() === brief.goal.slice(0,2500).trim()
          ? {...input,goalSource:'selection'} : input);
        if (created.conflictingProject) setCreationConflict(created.conflictingProject);
        if (!created.ok || !created.projectId) throw Error(created.message || '未创建项目');
        id = created.projectId;
        selectCreated(id,input.name);
        if (projectDraft.current) await clearProjectDraft(draftKey).catch(()=>{});
      }
      const includedTags = planning ? [] : [...new Set([...customTags, tagQuery.trim()].filter(Boolean))];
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
      const independent = !!agentId && (!!source.prepared || !!source.selected) && !planning;
      const feedback = !continuing && !planning && !independent ? assignment.trim() : '';
      if (feedback.length > 1000) throw Error('请将这条 AI 消息缩短到 1000 字以内。');
      const instructions = [...new Set([...chosen.flatMap(group=>group.instructions??[]), ...materialHint, ...(share ? [share.reference] : []), ...includedTags, ...(feedback ? [feedback] : [])])];
      const fixed = continuing ? await continuation.freeze(() => api.listProjects()) : undefined;
      const gallery=library.notes.find(row=>row.id===noteId)?.pictureGallery;
      const noteFileKey = JSON.stringify(selectedNoteFiles.map(file=>[file.id,gallery?.pictures[file.id]?.revision]));
      if (!savedNoteFiles.current || savedNoteFiles.current.projectId!==id || savedNoteFiles.current.selection!==noteFileKey) {
        const copies = await copyNoteDispatchFiles(id,noteId,selectedNoteFiles,source.draftUrls,gallery);
        savedNoteFiles.current = {projectId:id,selection:noteFileKey,files:copies};
      }
      const uploaded: OutputAttachment[] = [];
      for (const file of [...(cover?[cover]:[]),...extraFiles]) uploaded.push(await saveOutputFile(id,file,true,true));
      const noteFiles = [...new Map([...savedNoteFiles.current.files,...uploaded].map(file=>[file.id,file])).values()];
      const attachments = [...new Map([...noteFiles,...canvasFiles,...(fixed?.files ?? [])].map(file=>[file.id,file])).values()];
      const inlineIds = inlineNoteImages(noteFiles).map(file=>file.id);
      const ordinaryFileIds = noteFiles.filter(file=>!inlineIds.includes(file.id)).map(file=>file.id);
      const analyzeOnArrival = !!agentId && !!host?.retryNoteTaskAnalysis && !continuing && !independent && !planning && scheduleLater;
      let organization:NoteOrganization|undefined;
      if (!continuing && (planning || manual || scopeName.trim())) {
        const original=target ?? (await api.listProjects()).find(snapshot=>snapshot.project.id===id);
        if (!original) throw Error('请重新打开项目。');
        const expectedRevision=original.projectPlanning?.revision??0;
        if (planning) {
          if(!host?.planNoteSubprojects)throw Error('请在桌面端连接 Agent 再拆分。');
          await outline.propose(original,{text:source.text,agentId,instruction:splitInstruction,attachments,
            origin:{key,title:source.noteTitle,noteSource,logic,customTags:instructions,noteImageIds:inlineIds}});
          onClose();
          return;
        } else organization={expectedRevision,...(scopeName.trim() && {name:scopeName.trim()}),...(manual && {personal:true,...(feedback && {personalGoal:feedback})})};
      }
      const requirement = fixed?.origin.requirement || instruction || includedTags.join('\n');
      const origin = {key,analyzeOnArrival,organization,...source.preparation&&{preparedGoal:source.preparation.goal},...(independent && {assignment:{requirement}}),title:source.noteTitle,noteSource,logic,customTags:instructions,
        ...(source.todoId && source.sourceDueAt && {sourceDueAt:source.sourceDueAt,sourceDayEnd:source.sourceDayEnd}),
        ...(scheduleLater && {schedule:{date:chosenDate,start:scheduleTime,...(duration && {minutes:Number(duration)})}}),
        ...(fixed && {continuation:fixed.origin}), ...(canvasFiles.length && {canvasFileIds:[...new Set(canvasFiles.map(file=>file.id))]}),
        ...(fixed && ordinaryFileIds.length && {noteFileIds:ordinaryFileIds}),
        ...((fixed || canvasFiles.length || inlineIds.length < noteFiles.filter(isNoteImage).length) && {noteImageIds:inlineIds})};
      const reference=agentId&&!source.prepared&&!planning&&!retry&&!saveOnly&&assignment.trim()
        ?await toolContext(api,assignment,'',6000,id,source.noteId):'';
      const result = agentId && !planning ? await sendNoteDispatch(runtime,{projectId:id,text:request,retry,attachments,reference,parallel,...(taskSourceDirectory && {sourceDirectory:taskSourceDirectory}),...(!automatic && !parallel && agentChoice && {mode:'single' as const}),origin:{...origin,...(instruction && !continuing && {instruction}),dispatch:{agentId,logic,customTags:instructions}}}) :
        await api.createTaskWithAttachments(request,attachments,id,origin);
      if (!result.taskId) throw Error(result.message || '未创建任务，请重试');
      if (source.prepared&&result.dispatchMode==='joined'){
        setSent({projectId:id,taskId:result.taskId,title:'已有这项任务',message:result.message||'请在原任务中继续。'});
        void refreshProjects().catch(()=>{});
        return;
      }
      if (result.ok && agentId) {
        try {
          localStorage.setItem(lastDestinationKey,JSON.stringify({projectId:id,agentId}));
          if (methodState === 'ready') localStorage.setItem(preferenceKey,JSON.stringify({projectId:id,agentId,methodIds,customTags:includedTags,customSource:sourceKey} satisfies SendPreference));
        } catch { /* Sending works without remembering a destination. */ }
      } else if (result.ok && !agentId) { try { localStorage.removeItem(preferenceKey); } catch { /* optional local preference */ } }
      const message = result.message || '请打开任务查看当前进展。';
      if (result.ok && (analyzeOnArrival || result.dispatchMode !== 'conflict')) {
        let acknowledgement = agentId ? '任务已保存，等待执行回执。' : '仅保存任务，尚未派发。';
        if (agentId && (result.deferred || result.dispatchMode === 'split' || result.dispatchMode === 'joined' || result.dispatchMode === 'existing')) acknowledgement = message;
        if (analyzeOnArrival) acknowledgement = scheduleLater ? '已安排任务，正在准备项目分析。' : '任务已保存，可在项目管理中查看分析。';
        if (manual) acknowledgement='已加入项目，由我完成。';
        let acknowledged = false;
        if (agentId && !analyzeOnArrival && !result.deferred && 'sessionId' in result && typeof result.sessionId === 'string') {
          const projects = await api.listProjects().catch(() => []);
          const session = projects.find(project=>project.project.id===id)?.sessions[result.sessionId];
          acknowledged = session?.taskId===result.taskId && session.dispatchPhase==='acknowledged';
          if(acknowledged&&!['existing','joined','split'].includes(result.dispatchMode??''))
            acknowledgement=(available.get(session!.agentId)||session!.agentId)+' 已受理，结果会回到这条笔记。';
        }
        if (parallel || 'groupId' in result && result.groupId) acknowledgement=message;
        if (onDispatched) onDispatched({projectId:id,taskId:result.taskId,message:acknowledgement,acknowledged,linked:result.dispatchMode==='existing'||result.dispatchMode==='joined',openGroup:manual && !!scopeName.trim()});
        else { toast(acknowledgement); onClose(); }
      } else {
        setSent({projectId:id,taskId:result.taskId,title:result.ok ? '需要确认分工' : '派发需要处理',
          retryable:'retryable' in result && result.retryable === true,message});
      }
      void refreshProjects().catch(() => toast('任务记录刷新失败，请重新打开项目管理查看。','error'));
    } catch (cause) { dialog.current?.showModal(); setError(planning?outlineFailure(cause):cause instanceof Error ? cause.message : '未收到保存结果，请重试'); }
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
      <span title={file.name}>{isNoteImage(file) && /^(?:image|[a-f\d-]{16,})\./iu.test(file.name) ? '原图 '+(primaryFiles.indexOf(file)+1) : file.name}</span>
    </label>;
  }

  const directoryField = agentId && (canSelectDirectory || effectiveDirectory) && <NoteDispatchDirectory
          folder={effectiveDirectory || projectFolder?.issue || ''} custom={!!directory} canChoose={canSelectDirectory} creating={creating}
          busy={busy} reset={()=>{setDirectory('');}} choose={async()=>{
            const scope=folderScope.current;
            try { const folder=await host?.chooseDirectory(); if (folder && scope===folderScope.current) { setDirectory(folder); setError(''); } }
            catch { if (scope===folderScope.current) setError('文件夹未能打开，请重试'); }
          }}/>;

  const destinationAction = !source.fromWork && (projects.length>0 || (!creating && !target)) && <button type="button" className="qd-destination-toggle" disabled={busy} onClick={()=>{
    if (creating) changeProject(projects.find(row=>row.project.id===previousProject.current)?.project.id ?? projects[0].project.id);
    else changeProject('');
  }}><Icon name={creating?'chevron-left':'plus'} size={13}/>{creating?'选择已有项目':'新建项目'}</button>;

  const chooseSingle=()=>{
    setDraftPlan(undefined);setError('');
    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLElement>('[data-parallel-entry]')?.focus());
  };
  const routing=<>
        <div className="qd-note-send-route" data-existing={!!existing.length||undefined}>
          {creating ? <div className="qd-handoff-field">
            <div className="qd-destination-heading"><label htmlFor="qd-intake-name">新项目名称</label>{destinationAction}</div>
            <input id="qd-intake-name" required autoFocus maxLength={80} value={intake.name} disabled={busy} onChange={e=>updateIntake('name',e.target.value)}/>
          </div> : <div className="qd-handoff-field">
            <div className="qd-destination-heading">
              <label htmlFor="qd-note-destination">目标项目</label>{destinationAction}
            </div>
            <select id="qd-note-destination" value={projectId} disabled={busy||!!source.fromWork} onChange={e=>changeProject(e.target.value)} required>
              {!target && <option value={projectId} disabled={createdProject?.id !== projectId}>{chooseDestination?'请选择目标项目':createdProject?.id === projectId ? createdProject.name : '原项目不可用，请选择项目'}</option>}
              {projects.map(row=><option key={row.project.id} value={row.project.id}>{row.project.name}</option>)}
            </select>
          </div>}
          {!parallel && !existing.length && <label className="qd-handoff-field">{planning?'规划助手':'交给谁'}<span className="qd-note-recipient">
            {manual && <span><Icon name="user" size={17}/></span>}{automatic && <span><Icon name="merge" size={17}/></span>}{!automatic && available.has(agentId) && <AgentLogo size={22} agent={target?.agents.find(agent=>agent.id===agentId) ?? {id:agentId,name:agentLabel,color:"#64748b"}}/>}
            <select data-parallel-entry aria-label={planning?'规划助手':'交给谁'} value={manual?'@me':automatic?'@auto':agentId} disabled={busy} onChange={e => {
              if(e.target.value==='@adjust'){
                const goal=instruction||(!source.answerRef&&!source.receiptSource&&!source.ideaRun&&source.selected?source.text:'');
                const first=agentId||defaultId;
                setDraftPlan(suggestedPlan(available,first,goal)??newParallelPlan(available,first));setError('');
                requestAnimationFrame(()=>dialog.current?.querySelector<HTMLElement>('.qd-parallel-edit .qf-agent')?.focus());
                return;
              }
              const personal=e.target.value==='@me';
              if(!planning&&!continuing)setMode(personal?'manual':'assign');
              if(personal)setScheduleLater(false);
              setAgentChoice(personal||e.target.value==='@auto'?undefined:e.target.value);
            }}>
            {available.size>1&&!planning&&!continuing&&!scheduleLater&&runtime.runParallelTask&&<option value="@auto">自动安排</option>}
            {canPlan&&<option value="@adjust">并行分工 · 汇总为一份结果</option>}
            {!planning&&!continuing&&<option value="@me">我 · 个人待办</option>}
            {Array.from(available,([id,label]) => <option key={id} value={id}>{label}</option>)}<option value="">{missingAgent ? '暂无可用 Agent' : '仅保存任务，稍后派发'}</option>
          </select></span></label>}
        </div>
        {!planning && !continuing && <div className="qd-note-scope">
          {newScope ? <><input disabled={busy} aria-label="新子项目名称" maxLength={80} autoFocus placeholder="子项目名称" value={scopeName} onChange={e=>setScopeName(e.target.value)}/>
            <button type="button" disabled={busy} onClick={()=>{setNewScope(false);setScopeName('');}}>不添加</button></>
            : <>{groups.length>0 && <select disabled={busy} aria-label="所属子项目" value={scopeName} onChange={e=>setScopeName(e.target.value)}>
              <option value="">直接放入项目</option>{groups.map(g=><option key={g.id} value={g.name}>{g.name}</option>)}
            </select>}
            <button type="button" disabled={busy} onClick={()=>{setScopeName('');setNewScope(true);}}><Icon name="plus" size={14}/>新建子项目</button></>}
        </div>}
        {!continuing && !existing.length && <label className="qd-handoff-field qd-note-agent-message">
          <textarea rows={parallel?1:3} aria-label={manual?'我的任务':'给 AI 的消息'} maxLength={planning || (agentId && source.selected) ? 8000 : 1000} disabled={busy} value={assignment}
            onChange={event=>{show('');continuation.setRequirement(event.target.value)}}
            placeholder={planning?'想分成哪几项？哪些由你做，哪些交给 Agent？':manual?'写下要做的事，留空则使用选段':parallel?'补充共同要求（可选）':source.prepared?'补充要求（可选）':'想让 Agent 做什么？'}/>
        </label>}
  </>;
  const compact=!planning&&!continuing&&!sent&&!parallel && available.size>=1 && !creating;
  const quote=<div className="qd-handoff-source"><small>{parallel&&!sent
        ? <><Icon name="folder" size={14}/>{creating?name.trim()||'新项目':target?.project.name||'选择项目'}</>
        : <><Icon name="bookmark" size={13}/>{source.noteTitle || '未命名笔记'}</>}</small>
        {!sent && summary !== source.text.trim() ? <details className="qd-note-send-quote" data-prepared={source.prepared||undefined} open={source.prepared&&!parallel&&!compact||undefined}>
          <summary aria-label={source.answerRef||source.prepared ? '查看任务内容' : '查看选段全文'}><strong>{summary}</strong>
            {source.prepared&&<span className="qd-quote-count">材料 {source.text.length.toLocaleString()} 字</span>}<Icon name="chevron-down" size={15}/></summary><p>{source.prepared?source.text:excerpt}</p>
        </details> : <strong>{summary}</strong>}
      </div>;
  return createPortal(<dialog ref={dialog} data-single={compact||undefined} data-parallel={parallel && !sent?'edit':undefined} data-mode={planning?'plan':manual?'todo':'assign'} className={'qd-handoff-dialog qd-note-send'+(continuing ? ' is-continuation' : !sent&&!parallel?' qd-dispatch':'' )} aria-labelledby="note-task-title"
    onCancel={event => { event.preventDefault(); if (!busy) {if(parallel&&!sent)chooseSingle();else onClose();} }}>
    {!continuing&&!sent&&!parallel&&!compact&&<aside className="qd-dispatch-intro">
      <button data-qd-dismiss type="button" className="qd-icon-btn" disabled={busy} aria-label="关闭" onClick={onClose}><Icon name="close" size={18}/></button>
      {quote}
      <ProgressTrail done={planning?2:manual?1:0} total={3}/>
    </aside>}
    <form onSubmit={event => void send(event)} aria-busy={busy}>
      <header>
        {parallel&&!sent&&<button type="button" className="qd-parallel-dismiss" disabled={busy} aria-label={agentChoice===undefined?"恢复自动安排":"返回任务"} onClick={chooseSingle}>
          <Icon name="chevron-left" size={19}/></button>}
        <h2 id="note-task-title">{sent?.title || (parallel?'并行分工':'发送到项目')}</h2>
        <button data-qd-dismiss type="button" className="qd-icon-btn qd-mobile-close" disabled={busy} aria-label="关闭" onClick={onClose}><Icon name="close" size={18}/></button></header>
      <div className="qd-note-send-scroll">
      {(continuing||sent||parallel||compact)&&quote}
      {sent ? <p role="status" className="qd-handoff-boundary">{sent.message}</p> : <>
        {!continuing && !parallel && !existing.length && <div className="qd-delivery-choices" role="group" aria-label="任务安排">
          {(['assign','plan'] as const).map(choice=><button type="button" key={choice} disabled={busy}
              aria-label={choice==='plan'?'拆子项目':'派发任务'} aria-pressed={(choice==='plan')===planning}
              onClick={()=>{setMode(choice);setDraftPlan(undefined);setError('');setScheduleLater(false);if(!agentChoice)setAgentChoice(undefined);}}>
            <span><Icon name={choice==='assign'?'plane':'folder'} size={18}/></span>
            <strong>{choice==='assign'?'派发任务':'拆子项目'}</strong>
            {!compact && <small>{choice==='assign'?'安排一件事':'先看方案，再确认'}</small>}
          </button>)}
        </div>}
        {(!parallel||!!existing.length) && routing}
        {existing.length?<ExistingTasks rows={existing} busy={busy} hint="已有相同目标。请在原任务里补充材料，或改选项目。"
          open={taskId=>{onOpenTask({projectId,taskId});onClose()}}/>:<>
        {planning && <small className="qd-method-hint">只拆本次内容。可以追问、改分工，确认后才加入项目。</small>}
        {parallel && <>
          <ParallelPlanEditor agents={available} plan={parallel} change={setDraftPlan} busy={busy}/>
          <details className="qf-routing qf-routing-summary" open={creating||!projectId||undefined}>
            <summary><Icon name="sliders" size={14}/>任务要求{assignment.trim()?' · 已补充':''}<Icon name="chevron-down" size={13}/></summary>
            {routing}
          </details>
        </>}
        {!source.prepared && !parallel && !creating && !planning && !manual && <NoteResultContinuation model={continuation} busy={busy}/>}
        {cover && share?.image && <div className="qd-note-share-image">
          <img src={share.image} alt="分享封面"/><span>{share.platform} · 随任务发送封面</span>
          <button type="button" disabled={busy} aria-label="移除分享封面" onClick={()=>setCover(undefined)}><Icon name="close" size={15}/></button>
        </div>}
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
        {missingAgent && !planning && !manual && <p className="qd-method-hint">当前没有可执行任务的 Agent。可在「设置 → Agent 管理」连接。</p>}
        {planning?<div className="qd-plan-files">
          {creating&&<ProjectIntakeFields compact hideName value={intake} update={updateIntake} onError={setError} disabled={busy}/>}
          <label className="qd-handoff-field">补充资料（可选）<input aria-label="添加任务文件" type="file" multiple disabled={busy}
            onChange={e=>{setExtraFiles(Array.from(e.target.files??[]));setError('');}}/></label>
        </div>:<details className="qd-note-send-options" open={optionsOpen} onToggle={event=>setOptionsOpen(event.currentTarget.open)}>
          <summary>{parallel?<><Icon name="plus" size={14}/>更多设置<Icon name="chevron-down" size={13}/></>:creating?'项目资料与更多设置':source.prepared?manual?'附件与更多设置':'执行时间、附件与更多设置':'思路与设置'}{selected.length+customTags.length>0 && <small>{selected.length+customTags.length} 个思路</small>}</summary>
          {creating && <div className="qd-note-project-intake">
            <ProjectIntakeFields compact hideName value={intake} update={updateIntake} onError={setError} disabled={busy}/>
          </div>}
          {!manual && !parallel && <label className="qd-handoff-field">执行时间<select value={scheduleLater?'scheduled':'now'} disabled={busy}
            onChange={event=>setScheduleLater(event.target.value==='scheduled')}><option value="now">立即执行</option><option value="scheduled">指定开始时间</option></select></label>}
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
          {!creating && targetProfile && (targetProfile.goal || targetProfile.background) && <details className="qd-project-intake"><summary>当前项目目标与背景</summary>
            {targetProfile.goal && <p>{targetProfile.goal}</p>}{targetProfile.background && <p>{targetProfile.background}</p>}
          </details>}
          <MaterialList matches={materialMatches} projectId={projectId}
            backgroundDraft={creating ? {text:background,setText:setBackground,busy} : undefined}/>
          <details className="qd-requirement"><summary>查看验收与交付</summary>
            <dl>{additionalCriteria.length>0 && <><dt>验收标准</dt><dd>{additionalCriteria.join('\n')}</dd></>}<dt>交付物</dt><dd>{brief.deliverable}</dd></dl>
          </details>
          <label className="qd-handoff-field">添加文件<input aria-label="添加任务文件" type="file" multiple disabled={busy}
            onChange={e=>{ setExtraFiles(Array.from(e.target.files ?? [])); setError(''); }}/></label>
          {directoryField}
        </details>}
      </>}</>}
      {error && <p role="alert" className="qd-handoff-error">{error}</p>}
      {creationConflict && <ProjectConflictActions disabled={busy} onUse={()=>void usePreviouslyCreated()} onNew={()=>{
        retainDraft({...draftForCreation(projectDraft.current),id:crypto.randomUUID(),workspacePath:directory});
      }}/>}
      {!sent && !busy && !existing.length && (blockReason||notice) && <p id="qd-note-send-reason" role="status" className="qd-method-hint">{blockReason||notice}</p>}
      </div>
      <footer><button type="button" className="qd-btn ghost" onClick={onClose} disabled={busy}>{source.prepared?'上一步':sent ? '继续写笔记' : '取消'}</button>
        {sent?.retryable && <button type="button" className="qd-btn mode" disabled={busy} onClick={e=>void send(e,true)}>{busy?'正在重试…':'重试派发原任务'}</button>}
        {sent ? <button type="button" className="qd-btn primary" disabled={busy} onClick={() => void viewTask()}>查看任务</button>
          : existing.length?null:<button className="qd-btn primary" type={agentId ? "submit" : "button"} onClick={agentId ? undefined : e=>void send(e,false,true)}
              aria-describedby={!busy && blockReason ? 'qd-note-send-reason' : undefined} disabled={busy || !!blockReason}>
            {!busy&&<Icon name={planning?'folder':manual?'check':'plane'} size={16}/>}{busy ? (planning?'正在拆分…':manual?'正在保存…':'正在发送…') : planning ? '生成拆分草案' : manual ? '加入个人待办' : parallel ? (creating?'创建并派发 ':'并行派发 ')+parallel.assignments.length+' 份' : creating ? (agentId ? '创建并发送' : '仅保存任务') : automatic ? '发送任务' : agentId ? '发给 ' + agentLabel : '仅保存任务'}</button>}</footer>
    </form>
  </dialog>, document.body);
}
