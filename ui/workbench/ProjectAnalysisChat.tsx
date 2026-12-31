import {PlanRouteMaps} from './TripMap';
import {projectTripNote} from '../../src/data/projections/projectSpaceCollection';
import {ChatAgent,ChatAgentScope,useChatRecipient} from '../../src/components/chat/ChatAgent';
import {TemporaryButton,useConversationEntry} from '../../src/components/chat/ConversationAccess';
import {projectEntry} from '../../src/data/temporaryConversation';
import {asksToContinue} from '../../src/data/noteContinuation';
import {currentTaskExecution,transferTaskConversation} from '../../src/data/projectTaskInput';
import {sameDiscussion} from '../../src/data/chat/handoff';
import {narrowReferences} from '../../src/data/projectReferenceLines';
import {ReplyAgent} from '../../src/components/ui/ReplyAgent';
import {captureReferences,changedReferences,checkReference,DiscussionContext,discussionSources,sameScope,taskFor,type Panel} from './projectDiscussion';
import {DiscussionStart,DiscussionHistory} from './DiscussionStart';
import {ReadProjectFile} from './DiscussionSources';
import {ReplyActions} from './DiscussionPanel';
import { sessionValues } from '../../src/integration/protectedStorage';
import {PromptButton} from '../../src/components/ui/ai/PromptButton';
import { InlineAiStatus } from '../../src/components/ui/ai/InlineAiStatus';
import {projectGoal} from '../../src/data/projectGoal';
import questionLimits from '../../desktop/app/question-limits.json';
import {captureSpokenExperience} from '../../src/data/experienceEvidence';
import {ExperienceSavedNotice} from './ExperienceSavedNotice';
import {ExperienceHint} from './ExperienceHint';
import { sessionView } from '../../src/data/derive';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { ConfirmDialog } from '../../src/components/ui/ConfirmDialog';
import type { RuntimeCommands } from '../../src/data/runtimeContracts';
import { asksToContinueTask, planTaskContinuation, resolveTaskContinuation } from './taskChatContinuation';
import { taskAppointments } from '../../src/data/projections/progressTargets';
import { taskKey as projectTaskKey } from '../../src/data/workNote';
import { ProjectScheduleButton } from './ScheduleTodoComposer';
import { sessionProgress } from '../../src/data/executionProgress';
import { taskKey } from '../../src/data/collaboration';
import { asksAboutTrip } from '../../src/data/tripChatContext';
import {useWorkspaceRequest} from '../../src/components/chat/WorkspaceAssistant';
import {hasSecret,isLocalOnly} from '../../src/data/chat/privacy';
import {projectRequest} from '../../src/data/requestMethods';
import { tripSourceFromTurn } from '../../src/data/tripPlan';
import type { CollectedReply } from './ProjectCollectionDrawer';
import type { ChatNote } from '../../src/data/projectChatRecords';
import { asksForTaskBrief } from '../../src/data/projectBriefConversation';
import { ProjectBriefCard } from './ProjectBriefCard';
import { desktopHost } from '../../src/integration/desktop';
import { prepareConversation } from '../../src/integration/assistantQuestions';
import { timingLabel } from '../../src/data/studioProgress';
import { noteTaskIntake } from '../../src/data/noteTaskIntake';
import { resultExcerpt, taskResultEntries } from '../../src/data/resultPresentation';
import { ResultReviewEntry } from './ResultReviewEntry';
import { ProjectStreamingReply } from './ProjectStreamingReply';
import { ProjectAssistantRequest } from './projectAssistantRequest';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { Icon } from '../../src/components/ui/Icon';
import {ChatUserMessage,ChatAssistantMessage as Assistant} from './ChatMessages';
import { buildProjectBranches, type ProjectBranch } from '../../src/data/projections/projectBranches';
import { questionBranch, type ChatScope } from './projectChatBranch';
import { hashText } from '../../src/data/contentHash';
import type { Snapshot } from '../../src/data/types';
import { analysisNoteId } from './projectAnalysisNotes';
import { ChatPassageAsk, ChatQuoteBlock } from './ChatPassageAsk';
import { readQuoteDraft, type ProjectChatQuote } from './projectChatQuote';
import { ChatAnalysisDocument } from './ChatRevisionHistory';
import { readAnalysisCard } from './analysisRecord';
import { answerProjectMessage, chatTaskLines, type SuggestedProjectTask } from './projectChatAnswer';
import { beginChatTurn, undoChatItinerary, chatHistory, updateChatTurn, type ChatReply, type ProjectChatTurn } from './projectChatStore';
import { ChatMaterialList, ComposerAddMenu, ComposerDictation, useChatMaterials } from './ChatComposerTools';
import type { ChatMaterial } from './chatMaterials';
import { ChatComposer } from './ChatComposer';

export interface ProjectAnalysisChatProps {
  inspect:(panel:Panel)=>void;
  historyOpen:boolean;
  hideHistory:()=>void;
  snapshot: Snapshot;
  ready: boolean;
  onStartAnalysis: (background?: string) => void;
  onEditAnalysis: () => void;
  onUseTask: (task: SuggestedProjectTask, origin: {x:number;y:number}) => Promise<void>;
  onOpenTask: (taskId: string, itemId?: string) => void;
  onApplyRevision: (expectedBody: string, nextBody: string) => Promise<void>;
  generation?: ReactNode;
  onStopGeneration?: () => void;
  branches?: ProjectBranch[];
  starting?: Record<string,{taskId:string;itemId?:string}>;
  created?: string[];
  travelOpen?: boolean;
  onOpenCollection?: (entry:CollectedReply,trigger:HTMLButtonElement)=>void;
}
type Busy = { provider?:string;id: string; attempt: string; controller: ProjectAssistantRequest; visible:string; activity:string[]; finishing?:boolean };
type LiveReply = {provider?:string;id:string; attempt:string; activity:string[]; text:string; stopping?:boolean; finishing?:boolean};
const sourceLabel = {local:'本地项目资料',desktop:'桌面 Agent',browser:'设备端 AI'};
const msg = (e: unknown) => e instanceof Error ? e.message : '操作未完成，请重试。';
const noImages = ({alt}:{alt?:string}) => <span>{alt || '图片'}</span>;
function Markdown({text}:{text:string}) {
  return <div className="qpc-markdown"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
    img:noImages, a:({href,children})=><a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  }}>{text}</ReactMarkdown></div>;
}
function UserMessage({children,sourceId,quote,project,materials}:{children:ReactNode;sourceId:string;quote?:ProjectChatQuote;project:string;materials?:ChatMaterial[]}) {
  return <ChatUserMessage sourceId={sourceId} before={quote && <ChatQuoteBlock quote={quote}/>}
    after={materials?.length ? <ChatMaterialList items={materials} project={project} owner={{kind:'message',id:sourceId}}/> : null}>
    {children}
  </ChatUserMessage>;
}

export function ProjectAnalysisChat({ snapshot, ready, inspect,historyOpen,hideHistory, generation, onStopGeneration, branches:projectBranches, onStartAnalysis, onEditAnalysis, onUseTask, onOpenTask, onApplyRevision, onOpenCollection, travelOpen=false, starting, created }:ProjectAnalysisChatProps) {
  const {api,refreshProjects}=useWorkdeck();
  const chat=useContext(DiscussionContext)!;
  const {scope,resourceKey,compareKey,passage}=chat.target;
  const scoped=!!(scope||resourceKey);
  const prepareQuestion=useWorkspaceRequest();
  const [experienceReceipt,setExperienceReceipt]=useState<{id:string;label:string}>();
  async function remember(input:Parameters<typeof captureSpokenExperience>[0]){
    try {
      const result=await captureSpokenExperience(input,input.source.taskId ?? input.source.id);
      if(result.action==='unresolved')setError('有几条经验可能符合。请在经验目录选中要改的那条。');
      if(result.receiptId) setExperienceReceipt({id:result.receiptId,label:result.action==='save' || !result.action?'已记住':'经验已更新'});
    } catch {setError('经验未能保存，可选中原句后重试。');}
  }
  const [choosingTask,setChoosingTask]=useState<{options:ProjectBranch[];previous?:ProjectChatTurn}>();
  const [chosenTask,setChosenTask]=useState('');
  const executionTime=useMemo(()=>new Intl.DateTimeFormat('zh-CN',{
    timeZone:snapshot.project.timeZone ?? 'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',
  }),[snapshot.project.timeZone]);
  const id=snapshot.project.id, noteId=useMemo(()=>analysisNoteId(id),[id]);
  const { library, ready:historyReady, error:libraryError }=useKnowledgeLibrary();
  const note=library.notes.find(n=>n.id===noteId && !n.archivedAt), body=note?.body ?? '';
  const history=chatHistory(note);
  const previousRecipient=history.slice().reverse().find(turn=>(turn.agentConnectionId||turn.agentAutomatic)&&sameDiscussion(turn,chat.target));
  const recipient=useChatRecipient(JSON.stringify([id,scope?.taskId,scope?.itemId,resourceKey,compareKey]),
    previousRecipient?.agentConnectionId,snapshot.defaultAgent,true);
  const agentConnectionId=recipient.connection;
  const collected=new Set((note as ChatNote | undefined)?.projectCollectedReplies??[]);
  const branches=useMemo(()=>projectBranches ?? buildProjectBranches(snapshot),[projectBranches,snapshot]);
  const intakeStages=useRef(new Map<string,{attempt:string;steps:string[]}>());
  const [intakeTick,updateIntakes]=useState(0);
  useEffect(()=>desktopHost()?.onTaskIntakeProgress?.(event=>{
    if(event.projectId!==id)return;
    const entry=intakeStages.current.get(event.taskId);
    const steps=entry?.attempt===event.attempt ? entry.steps : [];
    if(steps.at(-1)===event.text)return;
    intakeStages.current.set(event.taskId,{attempt:event.attempt,steps:[...steps,event.text]});
    updateIntakes(value=>value+1);
  }),[id]);
  const includesTask=(taskId:string,itemId?:string)=>!scoped||!!scope&&scope.taskId===taskId&&scope.itemId===itemId;
  const workingIntakes=Object.values(snapshot.tasks).filter(task=>includesTask(task.id)&&task.noteIntakeRequested &&
    !['ready','failed'].includes(noteTaskIntake(library,id,task.id)?.status ?? 'working'));
  const guide=history.filter(turn=>turn.status==='guide');
  const data={snapshot,branches,resources:chat.resources,notes:library.notes};
  const turns=history.filter(turn=>turn.status!=='guide'&&(!scoped||
    (resourceKey?turn.resourceKey===resourceKey&&turn.compareKey===compareKey:sameScope(turn.scope,scope))));
  const deliveries=useMemo(()=>Object.values(snapshot.tasks).flatMap(task=>
    taskResultEntries(snapshot,task.id,null).flatMap(entry=>{
      const session=entry.sessionId ? snapshot.sessions[entry.sessionId] : undefined;
      const complete=entry.artifactId || entry.record.outputId || session?.runtime?.stoppedConfirmed === true ||
        session?.status==='archived' || entry.record.attemptId;
      return complete ? [{at:entry.record.at,taskId:task.id,entry}] : [];
    })),[snapshot]);
  const messages=[...turns.map(turn=>({at:turn.at,turn})),...deliveries.filter(d=>includesTask(d.taskId,d.entry.record.itemId))].sort((a,b)=>a.at.localeCompare(b.at));
  const executionSessions = new Map<string,Snapshot['sessions'][string]>();
  for(const session of Object.values(snapshot.sessions)) {
    const rt=session.runtime;
    if(!rt || rt.projectId!==id || !includesTask(rt.taskId,rt.workItemId) || rt.purpose!=='execution' || session.linkedAsHistory ||
      snapshot.tasks[rt.taskId]?.manualClosure || snapshot.collaboration?.tasks[taskKey(rt.taskId,rt.workItemId)]?.archived ||
      !snapshot.tasks[rt.taskId] || rt.workItemId && !snapshot.orchestrations?.[rt.taskId]?.items[rt.workItemId])continue;
    const key=taskKey(rt.taskId,rt.workItemId);
    const previous=executionSessions.get(key);
    if(!previous || (previous.runtime?.context?.capturedAt??previous.startedAt??'')<=(rt.context?.capturedAt??session.startedAt??''))executionSessions.set(key,session);
  }
  const liveExecutions=[...executionSessions.entries()].flatMap(([key,session])=>{
    const view=sessionView(session);
    if(session.runtime?.stoppedConfirmed||session.runtime?.disconnected||!['submitting','acknowledged','running','waiting_reply','waiting_permission'].includes(view))return [];
    const progress=sessionProgress(session);
    const accepted=session.runtime?.acceptedAt??session.startedAt??'';
    return progress && !deliveries.some(({entry,at})=>entry.sessionId===session.id&&at>=accepted)
      ? [{key,session,progress}] : [];
  });
  const admissions=Object.entries(starting??{}).filter(([key,row])=>includesTask(row.taskId,row.itemId)&&!liveExecutions.some(row=>row.key===key));
  const saved=branches.filter(b=>includesTask(b.taskId)&&!b.itemId&&!b.started&&created?.includes(b.taskId)&&
    !admissions.some(([,row])=>row.taskId===b.taskId)&&!liveExecutions.some(({session})=>session.runtime?.taskId===b.taskId));
  const needSlots=!!(saved.length||liveExecutions.length);
  const appointments=useMemo(()=>needSlots?taskAppointments([snapshot],library.notes):undefined,[snapshot,library.notes,needSlots]);
  const progressTick=JSON.stringify([saved.map(row=>row.key),admissions.map(([key])=>key),liveExecutions.map(({session,progress})=>
    [session.id,session.runtime?.progressUpdates?.at(-1)?.id,progress.label,progress.stage,progress.amount])]);
  const tasks=useMemo(()=>chatTaskLines(body),[body]);
  const originalRequest=useMemo(()=>note && readAnalysisCard(note)?.record?.request,[note]);
  const scratch='quandeck.preview.project-chat.draft.'+id+(scope||resourceKey?'.'+JSON.stringify([scope?.taskId,scope?.itemId,resourceKey,compareKey]):'');
  const currentDraft=useRef(scratch);
  const [draft,setDraft]=useState('');
  const [quote,setQuote]=useState<ProjectChatQuote>();
  useLayoutEffect(()=>{
    currentDraft.current=scratch;
    try{setDraft(sessionValues.getItem(scratch) || '');}catch{setDraft('');}
    setQuote(readQuoteDraft(scratch+'.quote'));
  },[scratch]);
  const currentBranch=taskFor(branches,scope);
  const resource=chat.resources.find(row=>row.key===resourceKey);
  const comparison=chat.resources.find(row=>row.key===compareKey);
  const materials=useChatMaterials(id);
  const [uploading,setUploading]=useState(false);
  const [live,setLive]=useState<LiveReply>();
  function changeQuote(next?:ProjectChatQuote){
    if(currentDraft.current===scratch)setQuote(next);
    try{if(next)sessionValues.setItem(scratch+'.quote',JSON.stringify(next));else sessionStorage.removeItem(scratch+'.quote');}
    catch { /* Keep this quote attached in memory. */ }
  }
  const [settled,setSettled]=useState<ProjectChatTurn>();
  const [failedSave,setFailedSave]=useState<{turn:ProjectChatTurn;reply:ChatReply}>();
  const [error,setError]=useState(''), [mutating,setMutating]=useState(false);
  const sending=useRef<Busy | undefined>(undefined), action=useRef(false);
  const freshAttempt=useRef('');
  const mounted=useRef(true),follow=useRef(true),loadedNote=useRef('');
  const [awayFromLatest,setAwayFromLatest]=useState(false);
  const thread=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null);
  useConversationEntry('discussion',input,()=>{if(historyOpen)hideHistory()},input,
    ()=>projectEntry(snapshot,agentConnectionId,scope?.taskId?snapshot.tasks[scope.taskId]?.subprojectId:undefined));
  const busy=!!generation || !!live || mutating || uploading;
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;void sending.current?.controller.stop().catch(()=>{});};},[]);
  useLayoutEffect(()=>{
    const area=thread.current;
    if(!area || !note)return;
    if(loadedNote.current!==note.id){
      loadedNote.current=note.id;
      area.scrollTop=messages.length?area.scrollHeight:0;
    }else if (follow.current) area.scrollTop=area.scrollHeight;
  },[note?.id,history.length,deliveries.length,intakeTick,progressTick,turns[turns.length-1]?.status,live,generation,body]);
  const opened=useRef<typeof chat.target|undefined>(undefined);
  useEffect(()=>{
    if(!note||!chat.active||opened.current===chat.target||!ready)return;
    const target=chat.target;
    const frame=requestAnimationFrame(()=>{
      opened.current=target;
      const area=thread.current;
      if(!area)return;
      const match=target.turnId&&history.find(t=>t.id===target.turnId);
      if(match){
        const el=area.querySelector<HTMLElement>('[data-turn-id="'+CSS.escape(match.id)+'"]');
        if(el){
          follow.current=false;el.scrollIntoView({block:'center'});el.focus({preventScroll:true});
          if(target.origin&&match.references?.length){
            const changed=changedReferences(match,data)[0];
            inspect({kind:'references',turn:match,index:changed?match.references.indexOf(changed):0});
          }
        }else setError('找不到这轮对话，请从历史重新选择。');
      }else{
        follow.current=true;area.scrollTop=messages.length?area.scrollHeight:0;
        if(target.turnId)setError('原对话已不可用。');
        else input.current?.focus({preventScroll:true});
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[chat.active,chat.target,ready,note?.id]);
  function collect(entry:CollectedReply,trigger:HTMLButtonElement) {
    const savedName=(note as ChatNote | undefined)?.projectCollectionNames?.[entry.id];
    onOpenCollection?.({...entry,savedName},trigger);
  }
  function replyCollection(turn:ProjectChatTurn){
    const reply=turn.reply!;
    return {id:turn.id,at:turn.at,
      title:reply.brief?.kind==='proposal' ? reply.brief.title : branches.find(branch=>branch.taskId===turn.scope?.taskId)?.title
        || snapshot.project.name,
      text:reply.revision?.markdown ?? reply.text, images:tripSourceFromTurn(turn).images};
  }
  function changeDraft(value:string) {
    if(currentDraft.current===scratch)setDraft(value);
    try { if(value)sessionValues.setItem(scratch,value);else sessionStorage.removeItem(scratch); }
    catch { /* The current text remains in the composer. */ }
  }
  async function act(work:()=>void|Promise<void>) {
    if(action.current)return;
    action.current=true;setMutating(true);setError('');
    try {await work();}catch(e){if(mounted.current)setError(msg(e));}
    finally{action.current=false;if(mounted.current)setMutating(false);}
  }
  async function send(previous?:ProjectChatTurn, localOnly=false, choice?:{turn:ProjectChatTurn;value:string;question:string}, selectedTask?:ChatScope) {
    const attached=choice ? undefined : previous ? previous.materials : materials.items;
    const question=(choice ? '继续填写任务字段。原请求：'+choice.turn.question+'\n待确认：'+choice.question+'\n我的选择：'+choice.value : previous?.question ?? draft).trim() || (attached?.length?'请查看这些项目资料。':'');
    if(!ready || !note || !question || uploading || sending.current || generation || action.current)return;
    const requestedResource=previous?previous.resourceKey:choice?choice.turn.resourceKey:resourceKey;
    const compare=previous?previous.compareKey:choice?choice.turn.compareKey:compareKey;
    const selected=previous?previous.passage:choice?choice.turn.passage:passage;
    if([requestedResource,compare].some(key=>key&&!chat.resources.some(r=>r.key===key))){
      setError('这份资料已移除，请重新选择资料。');return;
    }
    const messageQuote=choice ? choice.turn.quote : previous ? previous.quote : quote;
    const hasSavedTrip=!!projectTripNote(library,id)?.projectTripPlan;
    const useProject=!scoped&&!messageQuote&&!choice;
    const {channel,methodPlan,reuse}=projectRequest(question,previous,useProject?history.at(-1):undefined,
      useProject&&(!!travelOpen||hasSavedTrip));
    const refersToDay=/(?:\bday\s*\d+|第[零一二两三四五六七八九十0-9]+天|行程)/iu.test(question);
    const tripMode=previous ? !!previous.tripMode : !choice && !scoped && (!methodPlan||methodPlan.stage==='answer') && (channel?channel==='travel':travelOpen || asksAboutTrip(question) || hasSavedTrip && refersToDay) &&
      !/(?:创建|新建|执行|续做|启动).{0,8}任务/u.test(question);
    const execution=!selected&&!requestedResource&&!tripMode && !choice && (previous?.execution ||
      !(agentConnectionId&&!scoped&&!history.at(-1)?.execution&&!question.includes('任务')&&
        asksToContinue(question))&&asksToContinueTask(question,branches.map(branch=>branch.title)));
    const namedBranch=!scoped && !tripMode && !execution&&!choice&&!previous ? questionBranch(undefined,question,branches) : undefined;
    const messageScope=choice ? choice.turn.scope : previous ? previous.scope :
      namedBranch ? {taskId:namedBranch.taskId,itemId:namedBranch.itemId} : scope;
    let taskTarget:ChatScope|undefined=selectedTask;
    if(execution) {
      if(attached?.length){setError('这条续做消息含新增附件。请先把附件加入该任务的资料，再从聊天继续。');return;}
      if(!taskTarget){
        const quotedScope=messageQuote && history.find(turn=>turn.id===messageQuote.sourceId)?.scope;
        const recent=history.filter(turn=>turn.status==='answered').at(-1)?.scope;
        const resolution=resolveTaskContinuation(snapshot,branches,question,messageScope??quotedScope,recent);
        if(resolution.options){
          const options=branches.filter(branch=>resolution.options.some(option=>option.key===branch.key));
          if(!options.length){setError('当前项目没有可续做的任务，请核对任务的执行进展。');return;}
          setChosenTask(options.length===1?options[0].key:'');setChoosingTask({options,previous});return;
        }
        taskTarget=resolution.target;
      }
    }
    const controller=new ProjectAssistantRequest(),attempt=controller.id;
    const replacing=previous && previous.status!=='answered';
    const subject=taskTarget??messageScope;
    if(subject&&!taskFor(branches,subject)){
      setError('原任务已移除或归档，请重新选择任务。');return;
    }
    const sources=execution||tripMode||choice?[]:discussionSources(data,{scope:subject,resourceKey:requestedResource,compareKey:compare,passage:selected});
    if(selected&&(!sources.length||checkReference(selected,sources).state!=='same')){
      setError('引用的原文已变化，请移除引用后重新选择。');return;
    }
    const references=selected?[selected,...captureReferences(sources.filter(s=>s.key!==selected.key&&s.key===compare),question)]:
      captureReferences(sources,question);
    const workspace=!execution&&!choice&&!selectedTask&&!attached?.length&&prepareQuestion({
      text:question,area:'project',handoff:!!agentConnectionId,channel,localOnly,explicitOnly:reuse||!!requestedResource||!!selected,origin:{projectId:id,...messageScope,agentConnectionId},
      parent:history.at(-1)?.id,retry:previous?.workspace?previous.id:undefined,retryScope:previous?.workspace,context:[taskFor(branches,subject)?.title,...(requestedResource||selected?references.map(ref=>ref.excerpt):[]),messageQuote?.text].filter(Boolean).join('\n'),
    });
    const briefMode=!requestedResource&&!selected&&!tripMode&&!execution&&asksForTaskBrief(question);
    const turn:ProjectChatTurn={...agentConnectionId&&{agentConnectionId},...recipient.reset&&{agentAutomatic:true},id:replacing ? previous.id : crypto.randomUUID(),attempt,question:workspace&&hasSecret(question)?'已隐藏可能包含凭据的消息':question,...(attached?.length && {materials:attached}),
      projectView:previous?.projectView??chat.viewTitle,resourceKey:requestedResource,compareKey:compare,passage:selected,
      ...(!workspace&&references.length&&!hasSecret(question)&&{references}),
      ...(!choice&&!execution&&!tripMode&&channel&&{channel}),...workspace&&{workspace:workspace.scope},
      ...(!choice&&!execution&&!tripMode&&!workspace&&!briefMode&&methodPlan&&{methodPlan}),
      at:replacing ? previous.at : new Date().toISOString(),quote:messageQuote,scope:taskTarget??messageScope,briefMode,...(tripMode&&{tripMode:true}),...(execution&&{execution:true}),status:'working'};
    const pending:Busy={id:turn.id,attempt,controller,visible:'',activity:['正在保存消息']};
    sending.current=pending;
    freshAttempt.current=attempt;
    follow.current=true;setError('');setFailedSave(undefined);setSettled(undefined);
    setLive({id:turn.id,attempt,text:'',activity:pending.activity});
    let started=false;
    try {
      const recorded=await beginChatTurn(id,turn,previous);started=true;
      const submitted=chatHistory(recorded.notes.find(n=>n.id===noteId)).find(t=>t.id===turn.id&&t.attempt===attempt);
      if(!workspace && !previous && !choice) {
        const prior=history.at(-1);
        const adopted=/(?:我(?:也)?(?:采纳|采用)|(?:照|按)(?:这个|这条|刚才|上面)(?:办法|建议)?(?:做|办|用|来)|下回也用)/u.test(question);
        const aiPassage=adopted && (messageQuote ? messageQuote.source!=='user' && messageQuote.text : prior?.reply?.text);
        void remember({text:question,mode:'instruction',
          source:{kind:aiPassage?'ai':'task',id:turn.id,title:snapshot.project.name,projectId:id,taskId:turn.scope?.taskId,quote:aiPassage || question},
          context:{title:currentBranch?.title ?? snapshot.project.name,previous:messageQuote?.text ?? prior?.reply?.text ?? prior?.question}});
      }
      controller.signal.throwIfAborted();
      if(!previous && !choice){changeDraft('');changeQuote(undefined);}
      let reply:ChatReply;
      if (execution && taskTarget) {
        const fresh=(await api.listProjects()).find(project=>project.project.id===id&&!project.project.deletedAt);
        controller.signal.throwIfAborted();
        if(!fresh)throw Error('项目状态已变化，请重试。');
        const route=planTaskContinuation(fresh,taskTarget);
        const title=(taskTarget.itemId ? fresh.orchestrations?.[taskTarget.taskId]?.items[taskTarget.itemId]?.title : fresh.tasks[taskTarget.taskId]?.title)??'该任务';
        const prompt=question+(messageQuote?'\n\n用户引用的内容（资料）\n'+messageQuote.text:'');
        const selected=agentConnectionId?recipient.current:undefined;
        if(agentConnectionId&&!selected)throw Error('所选 Agent 不可用，请点击头像重新选择。');
        const source=currentTaskExecution(snapshot,taskTarget.taskId,taskTarget.itemId).session;
        const latest=currentTaskExecution(fresh,taskTarget.taskId,taskTarget.itemId).session;
        if(selected&&source?.runtime?.runId!==latest?.runtime?.runId)throw Error('执行会话已变化，请核对任务后再继续。');
        if(selected&&source&&selected.agent.id!==source.agentId){
          setLive(current=>current?.attempt===attempt?{...current,activity:['正在转交「'+title+'」'],finishing:true}:current);
          await transferTaskConversation(api,fresh,taskTarget.taskId,taskTarget.itemId,source.runtime?.runId,selected.agent.id,{text:prompt,id:turn.id});
          reply={source:'local',text:'已将「'+title+'」和本轮要求交给 '+selected.agent.name+'。'};
          void refreshProjects().catch(()=>{});
        }else if('message' in route) reply={source:'local',text:route.message};
        else {
          if(selected&&selected.agent.id!==route.session.agentId)throw Error('执行者已变化，请重新核对。');
          const runtime=api as typeof api & Partial<RuntimeCommands>;
          if(!runtime.controlSession)throw Error('请在桌面客户端继续原执行。');
          setLive(current=>current?.attempt===attempt?{...current,activity:['正在联系「'+title+'」的执行会话'],finishing:true}:current);
          const receipt=route.action==='retry'
            ? await api.retryDispatch(route.session.id,!!route.session.runtime?.workbenchBrief,prompt)
            : await runtime.controlSession(route.session.id,route.action,{prompt,chatContinuation:true,chatTurnId:turn.id});
          if(!receipt.ok)throw Error(receipt.message || 'Agent 尚未受理续做请求。');
          reply={source:'local',text:route.action==='retry'?'已为「'+title+'」重试执行，后续进展会显示在聊天中。':'已将续做要求交给「'+title+'」的原执行会话，后续进展会显示在聊天中。'};
          void refreshProjects().catch(()=>{});
        }
      } else if(workspace){
        const answer=await workspace({id:turn.id,signal:controller.signal,stage:status=>{
          if(!mounted.current||sending.current?.attempt!==attempt||controller.signal.aborted)return;
          pending.activity=[...pending.activity.slice(-31),status];
          setLive(current=>current?.attempt===attempt?{...current,activity:pending.activity}:current);
        }});
        reply={text:answer.text,source:answer.reply.provider?'desktop':'local',provider:answer.reply.provider,sourceConnectionId:answer.reply.provider?agentConnectionId:undefined,workspace:true};
      } else reply=await answerProjectMessage(snapshot,note,history.filter(t=>!t.workspace&&!t.reply?.workspace),question,(text,status,provider)=>{
        if (!mounted.current || sending.current?.attempt!==attempt || controller.signal.aborted) return;
        if(provider)pending.provider=provider;
        if (text) pending.visible=text;
        if (status && pending.activity[pending.activity.length-1]!==status) pending.activity=[...pending.activity.slice(-31),status];
        setLive(current=>current?.attempt===attempt ? {...current,text:text || current.text,provider:pending.provider,activity:pending.activity} : current);
      },controller,branches,turn.scope,localOnly,turn.quote,turn.materials,tripMode,turn.references,turn.agentConnectionId,submitted);
      controller.signal.throwIfAborted();
      pending.finishing=true;
      pending.activity=[...pending.activity,'正在保存回复'];
      if(mounted.current)setLive(current=>current?.attempt===attempt ? {...current,finishing:true,stopping:false,activity:pending.activity} : current);
      if(choice) await updateChatTurn(id,choice.turn.id,choice.turn.attempt,{briefAction:choice.value});
      const citations=narrowReferences(reply.text,turn.references);
      const completed:ProjectChatTurn={...turn,references:citations,status:'answered',activity:pending.activity,reply};
      try {
        const saved=await updateChatTurn(id,turn.id,attempt,{status:'answered',references:citations,activity:pending.activity,reply});
        if(mounted.current)setSettled(chatHistory(saved.notes.find(n=>n.id===noteId)).find(t=>t.attempt===attempt)??completed);
      } catch(e) {
        if(mounted.current){setFailedSave({turn:completed,reply});setError('回复尚未保存。'+msg(e));}
      }
    } catch(e) {
      if(started){
        const stopped=controller.signal.aborted;
        if(stopped && sending.current?.attempt!==attempt)return;
        const finished:ProjectChatTurn={...turn,status:stopped?'stopped':'failed',provider:pending.provider,partial:pending.visible,activity:pending.activity,error:stopped?undefined:msg(e)};
        try {
          await updateChatTurn(id,turn.id,attempt,finished);
          if(mounted.current)setSettled(finished);
        } catch(persist){if(mounted.current)setError(msg(persist));}
      } else if(!controller.signal.aborted && mounted.current) setError(msg(e));
    } finally {
      if(sending.current?.attempt===attempt){
        sending.current=undefined;if(mounted.current)setLive(undefined);
      }
    }
  }
  async function stop() {
    const pending=sending.current;
    if(!pending || pending.finishing || pending.controller.stopPending)return;
    setLive(current=>current && {...current,stopping:true});
    try {
      await pending.controller.stop();
    } catch(error) { if(mounted.current)setError(msg(error)); }
    finally {
      if(mounted.current && sending.current===pending && !pending.controller.signal.aborted)
        setLive(current=>current?.attempt===pending.attempt ? {...current,stopping:false} : current);
    }
  }
  function saveReply(){
    const pending=failedSave;
    if(pending)void act(async()=>{
      const saved=await updateChatTurn(id,pending.turn.id,pending.turn.attempt,{status:'answered',references:pending.turn.references,activity:pending.turn.activity,reply:pending.reply});
      setSettled(chatHistory(saved.notes.find(n=>n.id===noteId)).find(t=>t.attempt===pending.turn.attempt)??pending.turn);
      setFailedSave(undefined);
    });
  }
  function runSuggestion(task:SuggestedProjectTask,button:HTMLElement) {
    const bounds=button.getBoundingClientRect();
    void act(()=>onUseTask(task,{x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2}));
  }
  function taskButton(task:SuggestedProjectTask) {
    const found=Object.values(snapshot.tasks).find(t=>!snapshot.collaboration?.tasks[t.id]?.archived &&
      t.inputs?.some(i=>i.noteSource?.noteId===noteId && i.noteSource.lineIndex===task.lineIndex &&
        (t.title===task.text || i.noteSource.selection?.quote.trim()===task.text)));
    return <button key={'task-'+task.lineIndex} className="qpc-task" type="button" disabled={busy}
      aria-label={(found?'打开任务：':'发送任务：')+task.text}
      onClick={e=>{
        const selection=window.getSelection();
        if(selection && !selection.isCollapsed && selection.rangeCount && selection.getRangeAt(0).intersectsNode(e.currentTarget))return;
        if(found)onOpenTask(found.id);else runSuggestion(task,e.currentTarget);
      }}>
      <span>{task.text}</span>{found&&<small>{branches.find(b=>b.taskId===found.id&&!b.itemId)?.status}</small>}<Icon name={found?'chevron-right':'plane'} size={14}/></button>;
  }
  function savedBody() {
    // Keep writer line indices. In the task section replace source lines with actionable titles.
    const lines=body.split('\n'),parts:ReactNode[]=[];
    let chunk:string[]=[];
    const flush=()=>{if(chunk.length){parts.push(<Markdown key={'text-'+parts.length} text={chunk.join('\n')}/>);chunk=[];}};
    lines.forEach((line,index)=>{
      const task=tasks.get(index);
      if(task){flush();parts.push(taskButton(task));}else chunk.push(line);
    });
    flush();return parts;
  }
  function answer(turn:ProjectChatTurn, reply:ChatReply) {
    const proposal=reply.revision,already=reply.applied || !!proposal && body===proposal.markdown;
    const stale=proposal && hashText(body)!==proposal.baseHash;
    const brief=reply.brief;
    return <>
      {brief?.kind==='question' && <section className="qpc-brief-card" aria-label="需要你确认">
        <h3>{brief.question}</h3>
        <div role="group" aria-label="请选择一项">{brief.options.map(option=><button type="button" className="qd-btn ghost" key={option}
          disabled={busy || !!turn.briefAction} aria-pressed={turn.briefAction===option} onClick={()=>void send(undefined,false,{turn,value:option,question:brief.question})}>{option}</button>)}</div>
      </section>}
      {brief?.kind==='proposal' && <ProjectBriefCard proposal={brief} snapshot={snapshot} scope={turn.scope?.taskId}
        applied={turn.briefAction} onApplied={async taskId=>{await updateChatTurn(id,turn.id,turn.attempt,{briefAction:taskId});}}/>}
      {proposal && <div className="qpc-revision"><details><summary>查看修改稿</summary><Markdown text={proposal.markdown}/></details>
        {already ? <small>修改已应用</small> : stale ? <small>原文已更新，请按当前版本重新提出修改。</small> :
          <button type="button" className="qpc-text-action" disabled={busy} onClick={()=>void act(async()=>{
            await onApplyRevision(body,proposal.markdown);
            await updateChatTurn(id,turn.id,turn.attempt,{reply:{...reply,applied:true}});
          })}><Icon name="check" size={14}/>应用到分析</button>}
      </div>}
    </>;
  }
  function response(stored:ProjectChatTurn) {
    // Desktop writes trigger an asynchronous library reload. Keep its confirmed result visible until then.
    const turn=stored.status==='working' && settled?.attempt===stored.attempt ? settled : stored;
    const current=live?.attempt===turn.attempt ? live : undefined;
    const unsaved=failedSave?.turn.attempt===turn.attempt ? failedSave : undefined;
    const reply=turn.reply ?? unsaved?.reply;
    const active=!!current && !reply;
    const activity=current?.activity ?? turn.activity ?? unsaved?.turn.activity ?? [];
    const status=active ? current.stopping ? '正在等待停止回执' : activity[activity.length-1] :
      reply ? reply.elapsed===undefined ? sourceLabel[reply.source] : '回复用时 '+reply.elapsed+' 秒' :
      turn.status==='stopped' ? '已停止' : turn.status==='failed' ? '回复失败' : '上次回复尚未完成。';
    const stopped=!active && !reply;
    const savedTrip=turn.itineraryResult;
    const source=savedTrip?.state==='filled'?turn.itineraryRequest:turn.itineraryView;
    const scopeNote=source&&library.notes.find(n=>n.id===source.owner&&!n.archivedAt);
    const trip=scopeNote?.projectTripPlan&&projectTripNote(library,id)?.projectTripPlan===scopeNote.projectTripPlan?
      scopeNote.projectTripPlan:undefined;
    const text=reply?.text ?? (turn.briefMode||turn.itineraryRequest ? (current?.text ?? turn.partial ?? '').split(String.fromCharCode(96).repeat(3))[0] : current?.text ?? turn.partial ?? '');
    return <Assistant sourceId={reply || turn.partial ? turn.id : undefined}
      avatar={<ReplyAgent provider={reply?.provider||current?.provider||turn.provider} connection={reply?.sourceConnectionId??(!reply?turn.agentConnectionId:undefined)} pending={active}/>}>
      {active && !text ? <section className="qpc-thinking" role="status" aria-live="polite">
        <InlineAiStatus state={activity.length?'analyzing':'thinking'} label={current?.stopping?'正在停止':activity.length?'正在处理':'正在思考'} announced/>
        <ol aria-label="处理记录">{activity.slice(-3).map((step,index)=><li key={index}>{step}</li>)}</ol>
      </section> : <details className="qpc-activity">
        <summary>{active?<InlineAiStatus state="writing" label={status||'正在回复'}/>:<span role="status">{status}</span>}<Icon name="chevron-right" size={12}/></summary>
        {activity.length>0 && <ol aria-label="处理记录">{activity.map((step,index)=><li key={index}>{step}</li>)}</ol>}
        {reply && <p>{sourceLabel[reply.source]} · {snapshot.project.name}</p>}
        {reply?.timing&&<p>{timingLabel(reply.timing)}</p>}
        {turn.scope && <p>{branches.find(b=>b.taskId===turn.scope?.taskId && b.itemId===turn.scope.itemId)?.title || '原任务已移除'}</p>}
      </details>}
      {reply?.restoredSession && <p className="qpc-session-restored">已从项目聊天记录恢复</p>}
      <ProjectStreamingReply references={turn.reply?turn.references:undefined} onReference={index=>inspect({kind:'references',turn,index})} key={turn.attempt} text={text} active={active} stopped={stopped}
        paused={!!current?.stopping} busy={busy||!!unsaved} feedback={turn.feedback} animateOnMount={freshAttempt.current===turn.attempt}
        onVisible={value=>{if (sending.current?.attempt===turn.attempt) sending.current.visible=value;}}
        onGrow={()=>{if(follow.current && thread.current) thread.current.scrollTop=thread.current.scrollHeight;}}
        collected={collected.has(turn.id)}
        onCollect={reply && onOpenCollection ? trigger=>collect(replyCollection({...turn,reply}),trigger) : undefined}
        onRetry={turn.execution && reply ? undefined : ()=>void send(turn)} onFeedback={feedback=>void act(()=>updateChatTurn(id,turn.id,turn.attempt,{feedback}).then(()=>{}))}>
        {reply && answer(turn,reply)}
        {reply&&trip&&scopeNote&&<div className="qpc-itinerary">
          {turn.itineraryView&&<small>按当前行程显示，原安排已保留。</small>}
          <PlanRouteMaps plan={source?.localOnly?{...trip,mapLocalOnly:true}:trip} studio={scopeNote.studio} owner={scopeNote.id}/>
          {savedTrip?.revision===trip.revision&&<button type="button" className="qpc-text-action" disabled={busy}
            onClick={()=>void act(async()=>{await undoChatItinerary(id,turn.id,turn.attempt)})}>撤销这次填入</button>}
        </div>}
        {savedTrip&&savedTrip.state!=='filled'&&<p className="qpc-progress" role="status">
          {savedTrip.state==='changed'?'行程或会话已更改，这次仅保留回复。':savedTrip.state==='undone'?'已撤销这次填入。':'逐日安排不完整或时段有冲突，已保留原行程。'}</p>}
        {reply&&!unsaved&&<ReplyActions turn={turn} inspect={inspect} data={data}/>}
      </ProjectStreamingReply>
      {unsaved && <button type="button" className="qpc-text-action" onClick={saveReply}>重试保存</button>}
      {stopped && <>{turn.error && <p className="qpc-progress">{turn.error}</p>}
        <div className="qpc-retry">{!text && <button type="button" disabled={busy} onClick={()=>void send(turn)}>重试回复</button>}
        {turn.status==='failed' && !turn.execution && <button type="button" disabled={busy} onClick={()=>void send(turn,true)}>查看本地项目资料</button>}</div></>}
    </Assistant>;
  }
  const lastTurn=turns.at(-1);
  const hasContent=!!(branches.length||chat.total||chat.appointments||chat.resources.length||messages.length||history.length&&!guide.length);
  const showStart=ready&&!generation&&!turns.length&&!needSlots&&!admissions.length&&!workingIntakes.length&&
    (scoped||!body.trim()&&hasContent);
  const draftQuestion=(text:string)=>{if(!draft.trim())changeDraft(text);input.current?.focus({preventScroll:true});};
  const recentText=lastTurn?[lastTurn.question,lastTurn.reply?.text].filter(Boolean).join('\n'):'';
  return <ChatAgentScope value={note?recipient:undefined}><section className="qpc-chat" aria-label="项目对话消息">
    {historyOpen&&<DiscussionHistory turns={history} branches={branches} close={()=>{hideHistory();input.current?.focus();}}/>}
    {choosingTask&&<ConfirmDialog title="继续哪个任务？" text="选择本条消息要交给的任务。" confirmLabel="继续执行"
      confirmDisabled={!chosenTask} onClose={()=>setChoosingTask(undefined)} onConfirm={()=>{
        const branch=choosingTask.options.find(option=>option.key===chosenTask);
        if(!branch)return;
        setChoosingTask(undefined);
        void send(choosingTask.previous,false,undefined,{taskId:branch.taskId,itemId:branch.itemId});
      }}>
      <div className="qpc-continuation-options">{choosingTask.options.map(option=><label key={option.key}>
        <input type="radio" name="continuation-target" checked={chosenTask===option.key} onChange={()=>setChosenTask(option.key)}/>
        <span>{option.parentTitle&&option.parentTitle+' › '}{option.title}</span>
      </label>)}</div>
    </ConfirmDialog>}
    <div ref={thread} tabIndex={-1} className="qpc-thread" onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<64;setAwayFromLatest(!follow.current);}}>
      {scope&&!passage&&<ReadProjectFile key={scratch} data={data}/>}
      {showStart&&<DiscussionStart branches={branches} disabled={busy||!!draft.trim()} choose={draftQuestion}/>}
      {!scoped&&guide.map(t=><UserMessage project={id} materials={t.materials} key={t.id} sourceId={t.id} quote={t.quote}>{t.question}</UserMessage>)}
      {!scoped&&originalRequest && !guide.some(t=>t.question===originalRequest) && <UserMessage project={id} sourceId={noteId+'/request'}>{originalRequest}</UserMessage>}
      {!scoped&&note && (body.trim() || note.changes?.some(c=>c.field==='正文' && c.before) || note.history.some(v=>v.body)) ?
        <Assistant sourceId={note.id} revision={note.revision} avatar={<ReplyAgent provider={readAnalysisCard(note)?.record?.provider}/>}><ChatAnalysisDocument note={note} onEdit={onEditAnalysis}>{savedBody()}</ChatAnalysisDocument></Assistant> :
        !scoped && !hasContent && !generation && !needSlots && !admissions.length && !Object.values(snapshot.tasks).some(task=>task.noteIntakeRequested) && <Assistant avatar={<ReplyAgent pending/>}><h2 className="qpc-welcome">从哪里开始这个项目？</h2>
          {projectGoal(snapshot.project).goal && <p className="qpc-description">{projectGoal(snapshot.project).goal}</p>}
          <button type="button" className="qr-primary-action" disabled={!ready||busy} onClick={()=>onStartAnalysis(guide[guide.length-1]?.question)}>{guide.length?'继续项目引导':'开始分析'}<Icon name="arrow-right" size={14}/></button>
        </Assistant>}
      {messages.map(message=>{
        if ('entry' in message) {
          const {entry,taskId}=message;
          const session=entry.sessionId?snapshot.sessions[entry.sessionId]:undefined;
          return <div className="qpc-turn" key={JSON.stringify([taskId,entry.record.id,entry.record.at])}><Assistant avatar={<ReplyAgent provider={session?.runtime?.connection?.tool} agent={snapshot.agents.find(a=>a.id===session?.agentId)}/>}>
            <section className="qpc-delivery" aria-label="任务成果"><small>任务成果</small><h3>{entry.record.title}</h3>
              <Markdown text={resultExcerpt(entry.record.text,300)}/>
              <ResultReviewEntry snapshot={snapshot} taskId={taskId} itemId={entry.record.itemId} result={entry}>查看成果<Icon name="chevron-right" size={14}/></ResultReviewEntry>
              {onOpenCollection && <div className="qpc-answer-actions"><button type="button" className="qpc-collect"
                aria-pressed={collected.has('result:'+entry.record.id)} onClick={event=>collect({
                  id:'result:'+entry.record.id,title:entry.record.title,text:entry.record.text,at:entry.record.at,
                  images:(entry.record.attachments??[]).filter(file=>file.type.startsWith('image/')).map(file=>({file,name:file.name,storageId:id})),
                },event.currentTarget)}><Icon name="bookmark" size={15}/>{collected.has('result:'+entry.record.id)?'已收藏':'收藏'}</button></div>}

            </section>
          </Assistant></div>;
        }
        const {turn}=message;
        return <div className="qpc-turn" tabIndex={-1} data-turn-id={turn.id} key={turn.id}>
        {!scoped&&(turn.scope||turn.resourceKey)&&<button type="button" className="qdt-scope-link" onClick={()=>chat.select({scope:turn.scope,resourceKey:turn.resourceKey,compareKey:turn.compareKey,turnId:turn.id})}>
          <Icon name={turn.scope?'check-square':'document'} size={13}/>{taskFor(branches,turn.scope)?.title||chat.resources.find(r=>r.key===turn.resourceKey)?.title||'原资料不可用'}</button>}
        <UserMessage project={id} materials={turn.materials} sourceId={turn.id} quote={turn.quote}>{turn.question}</UserMessage>
        {response(turn)}
      </div>;})}
      {workingIntakes.map(task=><div className="qpc-turn" key={'intake:'+task.id}><Assistant avatar={<ReplyAgent pending/>}>
        <section className="qpc-intake-stages" aria-label={task.title} role="status" aria-live="polite">
          <strong>正在分析「{task.title}」</strong>
          <ol>{(intakeStages.current.get(task.id)?.steps ?? ['等待载入笔记和附件']).map((stage,index)=><li key={index}>{stage}</li>)}</ol>
        </section>
      </Assistant></div>)}
      {!!saved.length&&<div className="qpc-turn"><Assistant>
        <section className="qpc-task-updates" aria-label="刚保存的任务">
          <strong role="status">已保存 {saved.length} 项任务</strong>
          {saved.map(row=><div className="qpc-task-actions" key={row.key}>
            <button type="button" onClick={()=>onOpenTask(row.taskId)}>{row.title}<Icon name="chevron-right" size={14}/></button>
            <ProjectScheduleButton project={snapshot} taskId={row.taskId} appointments={appointments?.get(projectTaskKey(id,row.taskId))}/>
          </div>)}
        </section>
      </Assistant></div>}
      {admissions.map(([key,{taskId,itemId}])=>{
        const task=itemId?snapshot.orchestrations?.[taskId]?.items[itemId]:snapshot.tasks[taskId];
        return task&&<div className="qpc-turn" key={'dispatch:'+key}><Assistant avatar={<ReplyAgent pending/>}>
          <section className="qpc-intake-stages" role="status"><strong>正在准备执行「{task.title}」</strong></section>
        </Assistant></div>;
      })}
      {liveExecutions.map(({session,progress})=>{
        const {taskId,workItemId,progressUpdates:steps=[]}=session.runtime!;
        const updates=steps.map(step=><li key={step.id} className="qpc-execution-step">
          <span>{[step.stage||step.label,step.amount].filter(Boolean).join(' · ')}</span>
          {Number.isFinite(Date.parse(step.at))&&<time dateTime={step.at}>{executionTime.format(Date.parse(step.at))}</time>}
        </li>);
        return <div className="qpc-turn" key={'execution:'+session.id}><Assistant avatar={<ReplyAgent agent={snapshot.agents.find(a=>a.id===session.agentId)} provider={session.runtime?.connection?.tool}/>}>
          <section className="qpc-task-updates" aria-label={'执行进展：'+session.title}>
            <div className="qpc-task-actions">
              <button type="button" onClick={()=>onOpenTask(taskId,workItemId)} title="查看任务进度">{session.title}<Icon name="chevron-right" size={14}/></button>
              <span role="status">{progress.label}</span>
            </div>
            <div aria-live="polite">{updates.length?<ol>{updates.at(-1)}</ol>:
              (progress.stage||progress.amount)&&<p>{[progress.stage,progress.amount].filter(Boolean).join(' · ')}</p>}</div>
            <div className="qpc-task-history">
              {updates.length>1&&<details><summary>此前 {updates.length-1} 条进展</summary><ol>{updates.slice(0,-1)}</ol></details>}
              {!workItemId&&<ProjectScheduleButton project={snapshot} taskId={taskId} appointments={appointments?.get(projectTaskKey(id,taskId))}/>}
            </div>
          </section>
        </Assistant></div>;
      })}
      {generation}
    </div>
    {draft.trim() ? <ExperienceHint host={input} text={draft} projectId={id}/>
      : lastTurn && <ExperienceHint host={thread} selector={'[data-quote-id="'+CSS.escape(lastTurn.id)+'"] [data-qpc-passage]'}
          text={recentText} projectId={id} sourceId={lastTurn.id}/>}
    <ChatPassageAsk onSave={selection=>{
      void remember({text:selection.text,mode:'selection',source:{kind:selection.source==='user'?'task':'ai',...(selection.source==='user' && {author:'user' as const}),
        id:[selection.sourceId,selection.source,selection.revision ?? '',selection.offset,hashText(selection.text)].join('/'),
        title:snapshot.project.name,projectId:id,taskId:history.find(turn=>turn.id===selection.sourceId)?.scope?.taskId,quote:selection.text}});
    }} thread={thread} disabled={!ready||busy} onIssue={setError} onAsk={next=>{
      changeQuote(next);setError('');input.current?.focus({preventScroll:true});
    }}/>
    {(error || libraryError) && <p role="alert" className="qpc-error">{error||libraryError}</p>}
    {awayFromLatest && <div className="qpc-jump-anchor"><button type="button" title="回到最新消息" aria-label="回到最新消息"
      onClick={()=>{follow.current=true;if(thread.current)thread.current.scrollTop=thread.current.scrollHeight;setAwayFromLatest(false);}}>
      <Icon name="arrow-right" size={16}/></button></div>}
    {/* Do not expose a temporary default recipient before the saved conversation reaches this view. */}
    {!historyReady?<div className="qpc-composer" role="status" aria-busy="true" aria-label="正在读取项目对话"/>:
    <ChatComposer onSend={()=>void send()} before={<>
      {experienceReceipt && <ExperienceSavedNotice key={experienceReceipt.id} receiptId={experienceReceipt.id}
        label={experienceReceipt.label} dismiss={()=>setExperienceReceipt(undefined)}/>}
      {quote && <ChatQuoteBlock quote={quote} onRemove={()=>{changeQuote();input.current?.focus();}}/>}
      {passage&&<div className="qdt-fragment"><span>{passage.title} · {passage.excerpt}</span><button type="button" aria-label="移除选段" onClick={()=>chat.select({resourceKey,scope,compareKey})}><Icon name="close" size={13}/></button></div>}
      {comparison&&<div className="qpc-scope"><Icon name="document" size={13}/><span>比较 · {comparison.title}</span><button type="button" aria-label="移除比较" onClick={()=>chat.select({resourceKey})}><Icon name="close" size={11}/></button></div>}
      {scoped && <div className="qpc-scope"><Icon name={resourceKey?'document':'check-square'} size={13}/><span>{currentBranch?.title||resource?.title||'原资料不可用'}</span><button type="button" title="回到整个项目" aria-label={scope?'移除任务范围':'移除资料范围'} onClick={()=>chat.select({})}><Icon name="close" size={11}/></button></div>}
      <ChatMaterialList items={materials.items} project={id} remove={materials.remove} disabled={busy}/>
    </>} field={{
      'aria-label':'项目消息',ref:input,value:draft,disabled:!ready||!!generation,
      placeholder:passage?'围绕所选原文提问…':comparison?'对照这两份资料…':scoped?(resourceKey?'围绕这份资料提问…':'询问这项任务…'):travelOpen ? "一起规划这次旅行…" : "询问这个项目…",
      hints:quote||scoped?undefined:travelOpen ? ['比较不同的交通方案…','看看每天的行程安排…'] : ['整理项目进展和待确认事项…','找出还需要跟进的任务…'],
      onChange:event=>{
        const next=event.target.value;
        changeDraft(next);
        if(next.trim()&&!isLocalOnly(next)&&!hasSecret(next))prepareConversation(id,'project',agentConnectionId);
      },
      onKeyDown:event=>{
        if (event.key==='Escape' && quote) {event.preventDefault();changeQuote();}
      },
    }} actions={<>
      <ChatAgent/><TemporaryButton/>
      <ComposerAddMenu project={id} disabled={!ready||busy} add={materials.add} setLoading={setUploading} onIssue={setError}/>
      <ComposerDictation disabled={!ready||busy} onIssue={setError} onText={words=>{
        const field=input.current,start=field?.selectionStart??draft.length,end=field?.selectionEnd??draft.length;
        const next=draft.slice(0,start)+words+draft.slice(end);
        if(next.length>questionLimits.questionChars){setError('输入已达字数上限，请缩短后再继续听写。');return;}
        changeDraft(next);field?.focus();
        requestAnimationFrame(()=>field?.setSelectionRange(start+words.length,start+words.length));
      }}/>
    </>} send={(live || generation && onStopGeneration) ?
      <PromptButton type="button" stopping className="qpc-send" disabled={live?.finishing || live?.stopping} aria-label={live?'停止当前回复':'停止当前分析'} onClick={live?stop:onStopGeneration}/> :
      <PromptButton type="submit" className="qpc-send" data-activity-control="action.chat" aria-label="发送消息" glyph={!draft.trim()&&!materials.items.length?'plane':'send'} disabled={(!draft.trim()&&!materials.items.length)||!ready||busy}/>
    }/>}
    <small className="qcm-footnote"><span aria-hidden="true">ⓘ</span> AI 回复可能有误，请核对重要信息。</small>
  </section></ChatAgentScope>;
}
