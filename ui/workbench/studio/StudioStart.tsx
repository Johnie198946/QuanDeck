import {ProjectLinkButton} from '../../../src/components/ui/ProjectLinkButton';
import {ChatAgent,useChatRecipient} from '../../../src/components/chat/ChatAgent';
import { sessionDraftWriter,sessionValues } from '../../../src/integration/protectedStorage';
import {asksForCard} from '../../../src/data/sentenceProjection';
import {prepareConversation} from '../../../src/integration/assistantQuestions';
import {CardButton, SentenceMaker} from '../../../src/components/knowledge/CardButton';
import {deferredDialog} from '../../../src/components/layout/PageRenderBoundary';
import {PromptField} from '../../../src/components/ui/ai/PromptField';
import {useState,useRef,useId,useMemo,useEffect,useImperativeHandle,useLayoutEffect,useSyncExternalStore} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {writingSources} from '../../../src/state/workspaceChat';
import {useWorkspaceRequest} from '../../../src/components/chat/WorkspaceAssistant';
import {isLocalOnly,requiresLocalHandling,workspaceIntent} from '../../../src/data/chat/commands';
import {asksProjectMemory} from '../../../src/data/chat/query';
import {hasSecret} from '../../../src/data/chat/privacy';
import {FollowSetupDialog,enableFollow,followMessage} from '../worknote/FollowSetup';
import {newStudio} from '../../../src/data/studioStore';
import {blankNote} from '../../../src/components/knowledge/noteDraft';
import {beginDiscovery} from '../../../src/data/discoveryStore';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {plainStudioChat,studioIntent,studioIntents as options,studioInput,intentChannel} from '../../../src/data/studioIntents';
import {channelEdition,channelSwitch,isChannel,type ChatChannel} from '../../../src/data/chat/channels';
import {ChannelPicker} from './ChannelPicker';
import {previousTrips,sameMatch,suggestProject} from '../../../src/data/studioProjectChoice';
import {continuingTrip,keepPersonal,needsGuidance,type ProjectMatch} from '../../../src/data/projections/studioProjects';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {useNotePaste} from '../../../src/components/knowledge/NoteMedia';
import {planningPrompt} from '../../../src/data/photoBrief';
import {createPastedStudio,createStudio,submitStudio,studioJob,studioReturns,watchStudio} from '../../../src/data/studioStore';
import {currentUpdate,updateTitle} from '../../../src/data/projections/tripUpdates';
import {FoldActions} from '../../../src/components/ui/FoldActions';
import type {OutputType} from '../worknote/Organize';
import {isTripFlightSearch} from '../../../src/data/studioFlights';
import {useConversationEntry,useOpenTemporary} from '../../../src/components/chat/ConversationAccess';
import {projectEntry} from '../../../src/data/temporaryConversation';
import {suggestBrief,type TripBrief} from '../../../src/data/tripBrief';
import {type StudioMode} from '../../../src/data/travelStudio';
import {CreateScheduleDialog} from '../ScheduleTodoComposer';
import {captureHeading,captureSchedule,homeAction,progressText,recordPrefix,type CaptureAction} from '../../../src/data/studioCapture';
import {appendSelectedProgress,captureProgress,deliverWriting,type ProgressEntry} from '../../../src/data/workStore';
import {progressSuggestions} from '../../../src/data/projections/progressSuggestions';
import {NoteProgress} from '../worknote/NoteProgress';
import {CaptureButton} from './CaptureButton';
import {InkArt} from './InkArt';
import {AddMaterial,type Clip} from './AddMaterial';
import {Projects,type Membership} from '../worknote/Projects';
import {writingDirectory,workScopePath,requireWorkScope} from '../../../src/data/projections/workWriting';
import {requestWork} from '../../../src/data/workRequest';
import '../worknote/worknote.css';
import './studio.css';
import './composer.css';

const TripSetup = deferredDialog('旅行设置', () => import('./TripSetup').then(m => m.TripSetup));
const WorkArrangementDialog = deferredDialog('工作安排', () => import('../worknote/WorkArrangementDialog').then(m => m.WorkArrangementDialog));
const Organize = deferredDialog('整理笔记', () => import('../worknote/Organize').then(m => m.Organize));

const organized=options.flatMap(({output},i)=>output?[i]:[]);
const prompts=['想找一条冬天能拍雪景的铁路线','日本，想慢慢玩三天','分析开户用时变化'];
type Draft={agentConnectionId?:string;action?:CaptureAction;direct?:boolean;channel?:ChatChannel;intent:number;text:string;clips:Clip[];work?:Membership};
function readDraft(key:string):Draft{
  try{
    const raw=JSON.parse(sessionValues.getItem(key)||'null');
    if(typeof raw?.text==='string'&&Array.isArray(raw.clips)&&raw.clips.every((m:Clip)=>typeof m?.body==='string'&&typeof m?.title==='string'&&typeof m.url==='string')&&
      (raw.channel===undefined||isChannel(raw.channel))&&
      Number.isInteger(raw.intent)&&raw.intent>=-1&&raw.intent<options.length){
      if(!['record','schedule','progress','manage','ask'].includes(raw.action))delete raw.action;
      // Keep the draft content when an older session has a retired tool selected.
      delete raw.tool;
      if(typeof raw.agentConnectionId!=='string')delete raw.agentConnectionId;
      return raw;
    }
  }catch{/* Session storage may be disabled. */}
  return {text:'',intent:-1,clips:[]};
}
function ReturnAction({id,turn}:{id:string;turn:string}){
  const text=useSyncExternalStore(watchStudio,()=>{
    const job=studioJob(id);
    if(job?.id!==turn)return '查看进度';
    if(job.cancelled)return '正在停止';
    switch(job.progress.source){
      case 'reconnecting':return '正在重连';
      case 'retrying':return '正在重试';
      case 'output':return job.progress.text||job.progress.excerpt?'预读回复':'正在整理';
      default:return '等待回复';
    }
  });
  return <b>{text}</b>;
}
function ReturningNotes({notes,open}:{notes:KnowledgeNote[];open:(id:string)=>void}){
  const pending=useSyncExternalStore(watchStudio,studioReturns);
  if(!pending.size)return null;
  const items=notes.flatMap(note=>{
    const turnId=pending.get(note.id);
    if(!turnId||note.archivedAt||!note.studio)return [];
    const turn=note.studio.turns.at(-1);
    if(turn?.id!==turnId||turn.stopped||turn.dismissed)return [];
    const travel=note.studio.kind==='travel';
    if(travel&&!currentUpdate(note,turn))return [];
    const status=turn.result?'查看回复':turn.error?'回复未完成':'';
    if(!status&&studioJob(note.id)?.id!==turnId)return [];
    return [<button type="button" key={note.id} onClick={()=>open(note.id)}>
      <Icon name={turn.result?'message':turn.error?'alert':'clock'} size={15}/>
      <span>{note.title}{travel&&' · '+updateTitle(turn)}</span>{status?<b>{status}</b>:<ReturnAction id={note.id} turn={turnId}/>}
      <Icon name="chevron-right" size={13}/></button>];
  });
  return items.length?<nav className="qds-return" aria-label="继续处理笔记">{items}</nav>:null;
}

export function StudioStart({homeDraft,open,openGuide,dispatch,onNotes,notes,onAgenda}:{homeDraft?:React.Ref<((text:string)=>boolean)|null>;open:(id:string)=>void;openGuide:(id:string)=>void;onNotes?:()=>void;onAgenda?:(key:string,at:number)=>void;dispatch?:(text:string,projectId?:string,subprojectId?:string)=>void;notes:KnowledgeNote[]}){
  const compact=!!dispatch;
  const [output,chooseOutput]=useState<OutputType>();
  const [setup,configure]=useState<TripBrief>();
  const [journeys,resume]=useState<ProjectMatch[]>();
  const [card,makeCard]=useState(false);
  const [appointment,schedule]=useState<ReturnType<typeof captureSchedule>&{id:string}>();
  const [following,configureFollow]=useState<KnowledgeNote>();
  const [arranging,arrange]=useState(false);
  const [progress,record]=useState<{text:string;title?:string}>();
  const key='quandeck.pending-capture.v1.'+(compact?'home':'notes');
  const [draft,update]=useState<Draft>(()=>readDraft(key));
  const {text,intent,clips}=draft;
  const [pending,busy]=useState(false),[adding,attach]=useState(false),[saved,cache]=useState(true);
  const writer=useMemo(()=>sessionDraftWriter(key,cache),[key]);
  useLayoutEffect(()=>{
    const hide=()=>{if(document.hidden)writer.flush()};
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('pagehide',writer.flush);
    return ()=>{
      document.removeEventListener('visibilitychange',hide);
      window.removeEventListener('pagehide',writer.flush);
      writer.flush();
    };
  },[writer]);
  const field=useRef<HTMLTextAreaElement>(null),menu=useRef<HTMLDivElement>(null),menuId=useId();
  const temporary=useOpenTemporary();
  const lock=useRef(false);
  const composing=useRef(false);
  const {api,toast,projectSnapshots,refreshProjects,snap}=useWorkdeck();
  const pasted=useNotePaste(field,s=>toast(s,'error'),pending);
  const prepare=useWorkspaceRequest();
  const [targets,show]=useState<'refs'|'owner'>();
  const work=draft.work||{refs:[]};
  const {agentConnectionId}=draft;
  const recipient=useChatRecipient(key,agentConnectionId,snap.defaultAgent,!!work.owner);
  useConversationEntry('start',field,undefined,field,()=>{
    const project=work.owner&&projectSnapshots.find(s=>s.project.id===work.owner?.project);
    return project?projectEntry(project,recipient.connection,work.owner?.sub):{agentConnectionId:recipient.connection};
  });
  const name=workScopePath(projectSnapshots,work.owner);
  const value=text.trim();
  const raw=!compact&&draft.direct===true&&intent===-1&&!clips.length;
  const images=pasted.draft?.images||[];
  const selected=draft.channel??intentChannel(intent);
  const {auto,route,purpose,photoChannel,follow,discovery}=studioInput(value,{selected,images,direct:raw});
  const travel=!route.stage&&(intent===2||!raw&&(intent===-1&&route.channel==='travel'));
  function edit(patch:Partial<Draft>){
    const next={...draft,...patch};
    update(next);
    const keep=next.text||next.direct||next.clips.length||next.intent!==-1||next.work||next.channel||next.action;
    writer.write(keep?JSON.stringify(next):null);
  }
  // The browser owns provisional text and the caret until a candidate commits.
  function input(next:string){
    if(next!==text)edit({text:next,...value&&!next.trim()&&{action:undefined}});
  }
  // A sample is only an editable draft. Never replace a captured item, attach
  // a different project's context, switch the selected action or submit it.
  const focusExample=useRef(false);
  useLayoutEffect(()=>{
    if(!focusExample.current)return;
    focusExample.current=false;
    if(!document.querySelector('dialog[open]'))field.current?.focus();
  },[text]);
  useImperativeHandle(homeDraft, () => (example:string) => {
    if (!compact || !field.current || pending || lock.current || composing.current ||
      text || field.current.value || clips.length || pasted.has || intent !== -1 ||
      draft.work || draft.direct || draft.channel || draft.action || draft.agentConnectionId) return false;
    focusExample.current=true;
    input(example);
    return true;
  });
  const reset=()=>edit({agentConnectionId:undefined,text:'',intent:-1,clips:[],work:undefined,channel:undefined,direct:undefined,action:undefined});
  const choose=(i:number)=>{edit({intent:i===intent?-1:i,channel:undefined,direct:undefined,action:undefined});menu.current?.hidePopover();field.current?.focus()};
  function showJourney(chosen:ProjectMatch){
    if(!chosen.resume)return;
    resume(undefined);reset();
    if(chosen.legacy)openGuide(chosen.scope.project);else open(chosen.resume);
  }
  async function resumeJourney(chosen:ProjectMatch){
    if(lock.current||!chosen.resume)return;
    lock.current=true;busy(true);
    try{
      const journeys=await previousTrips(api,value);
      if(!journeys.some(m=>sameMatch(m,chosen))){
        resume(journeys.length?journeys:undefined);toast('旅行计划已有变化，请重新选择。','error');return;
      }
      showJourney(chosen);
    }catch{toast('暂时无法读取原计划，请重试。','error')}
    finally{busy(false);lock.current=false}
  }
  async function start(mode:StudioMode|'record',i=intent,trip?:TripBrief,selection?:Membership,idea?:string,separate=false){
    const prompt=(idea??value).trim();
    const sending=mode!=='record';
    if(sending&&hasSecret(prompt)){toast('内容可能包含凭据，请先移除后再发送。','error');return}
    const creating=primary==='project'||primary==='task';
    const projectId=(selection??draft.work)?.owner?.project;
    const recall=!creating&&mode==='note'&&i===-1&&!raw&&!draft.channel&&!trip&&!!projectId&&
      !requiresLocalHandling(prompt)&&asksProjectMemory(prompt);
    // Both entry points must resolve the same question against the same records.
    const resumeTrip=!raw&&!draft.channel&&!projectId&&!draft.work&&!trip&&!clips.length&&i===-1&&sending&&
      !keepPersonal(prompt)&&continuingTrip(prompt);
    const lookup=!resumeTrip&&!recall&&(!raw&&draft.action!=='ask'||requiresLocalHandling(prompt))&&sending&&workspaceIntent(prompt,'note',false,undefined,false,draft.channel,projectId);
    const reading=lookup&&(lookup.localOnly||i===-1&&!trip&&mode!=='write');
    const kind=options[i]?.output;
    if(!route.stage&&!reading&&mode!=='record'&&kind&&kind!=='travel'){
      menu.current?.hidePopover();chooseOutput(kind);return;
    }
    const deliverable=!reading&&!trip&&i===-1&&mode==='write'&&channelEdition(route?.channel);
    if(deliverable){
      if(!prompt){field.current?.focus();return}
      menu.current?.hidePopover();chooseOutput(deliverable);return;
    }
    const naturalTrip=resumeTrip||!reading&&i===-1&&travel&&!trip&&mode!=='record'&&['ideas','consult','plan'].includes(mode);
    if(!route.stage&&!naturalTrip&&!reading&&mode!=='record'&&(i===2||i===-1&&travel)&&!trip){
      menu.current?.hidePopover();configure(suggestBrief(value));return;
    }
    const question=prompt||(trip?'想去'+trip.destination+'，'+trip.when+'，'+trip.companions+'。一起看看有哪些玩法。':'');
    if(!question){field.current?.focus();return}
    if(lock.current)return;
    lock.current=true;busy(true);menu.current?.hidePopover();
    try{
      const owner=(selection??draft.work)?.owner;
      if(owner&&!trip)requireWorkScope(await api.listProjects(),owner);
      if(resumeTrip&&!separate){
        const previous=await previousTrips(api,question);
        if(previous.length===1&&!previous[0].checkDates){showJourney(previous[0]);return}
        if(previous.length){resume(previous);return}
      }
      if(reading){
        const note=await createStudio(blankNote(),question,false,false,undefined,clips,undefined,draft.work);
        const workspace=prepare({area:'note',origin:{noteId:note.id,projectId:draft.work?.owner?.project,agentConnectionId},text:question,channel:draft.channel,localOnly:lookup.localOnly});
        if(workspace)void submitStudio(note,'note',question,undefined,undefined,{agentConnectionId,workspace,channel:draft.channel}).catch(e=>toast(e.message,'error'));
        reset();open(note.id);return;
      }
      const direct=mode==='record';
      const plain=!direct&&!trip&&!selection&&i===-1&&!clips.length&&
        (raw||!draft.work&&!draft.channel&&!needsGuidance(question)&&plainStudioChat(question,undefined,route)&&!writingSources(api,question,undefined));
      if(plain){
        const note=await createStudio(blankNote(),question,false,false,undefined,clips,undefined,draft.work);
        void submitStudio(note,'note',text,undefined,undefined,{agentConnectionId,direct:true,explicitDirect:raw}).catch(e=>toast(e.message,'error'));
        reset();open(note.id);
        return;
      }
      // The compact capture has no channel picker. Let the same Agent handle
      // an undecided first message. A travel conversation can start without a form.
      const undecided=!naturalTrip&&!route?.channel&&!clips.length;
      const interpret=!recall&&!naturalTrip&&(!compact||undecided)&&!direct&&!trip&&i===-1&&route?
        studioIntent(question,undefined,route,draft.channel,projectId):undefined;
      const membership=naturalTrip?draft.work:selection??(direct?work:mode==='note'||interpret?draft.work:undefined);
      const format=options[i]?.kind??(!direct&&!interpret?route?.format:undefined);
      const preview=discovery&&automatic&&naturalTrip&&!resumeTrip&&mode==='ideas'&&!draft.action&&!membership&&
        !selection&&!separate&&!clips.length&&!pasted.has&&question===value;
      const note=preview?beginDiscovery(question):await createStudio(blankNote(),question,!!trip||naturalTrip,direct?'capture':false,
        format==='旅行手册'?undefined:format,clips,undefined,membership,trip);
      reset();
      open(note.id);
      if(!direct){
        const dir=membership&&!trip&&!naturalTrip?writingDirectory(projectSnapshots,[]):undefined;
        const input=dir?requestWork(note,dir,question,recall||route.stage?'talk':undefined,undefined,undefined,undefined,undefined,
          recall||route.stage?{channel:route.channel,decision:{reuse:false}}:undefined):undefined;
        const channel=resumeTrip?'travel':i===-1||route.stage?route.channel:undefined;
        const flight=(trip||naturalTrip)&&mode==='ideas'&&note.studio&&isTripFlightSearch(note.studio,question);
        const sources=naturalTrip?undefined:writingSources(api,question,membership?.owner?.project);
        void submitStudio(note,flight?'flights':resumeTrip?'ideas':mode,question,undefined,input,{agentConnectionId,channel,sources,interpret,
          prepareWork:dir?(action,channel,reuse)=>requestWork(note,dir,question,action,undefined,undefined,undefined,undefined,
            {channel,decision:{reuse}}):undefined,
          suggestProject:!membership&&!trip&&!clips.length&&!sources&&!separate?suggestProject(api):undefined}).catch(error=>toast(error.message,'error'));
      }
    }catch(error){if(trip)throw error;toast(error instanceof Error?error.message:'笔记未保存，请重试','error')}
    finally{busy(false);lock.current=false}
  }
  const together=()=>{
    if(raw||isLocalOnly(value))return void start('note');
    const next=!compact&&intent===-1&&channelSwitch(value);
    if(next){edit({text:'',channel:next==='auto'?undefined:next});field.current?.focus();return}
    if(route.stage)return void start('note');
    return intent>0?void start(intent===2?'ideas':'note'):asksForCard(value)?
    makeCard(true):void start(travel?route?.mode==='plan'?'plan':'ideas':intent===-1&&route?route.mode:'note');
  };
  const materials=clips.map(c=>[c.url,c.body].filter(Boolean).join('\n'));
  const payload=[value,...materials].filter(Boolean).join('\n');
  const automatic=intent===-1&&!raw&&!draft.channel&&!asksForCard(value);
  // Build the local directory only for possible follow-ups and the open
  // picker. Keep it until a note or project snapshot actually changes.
  const index=useMemo(()=>{
    let cached:ReturnType<typeof progressSuggestions>|undefined;
    return ()=>cached??=progressSuggestions(notes,projectSnapshots);
  },[notes,projectSnapshots]);
  const action=automatic?homeAction(value,route,()=>index().choices):'ask';
  const local=isLocalOnly(value);
  const keepPhotos=images.length>0&&(local||hasSecret(value));
  const inferred=pasted.has?(keepPhotos||images.length&&recordPrefix.test(value)?'record':
    raw||draft.channel||photoChannel||purpose&&value||value&&action!=='record'?'ask':'record'):clips.length&&(action==='project'||action==='task')?'manage':action;
  const choice=keepPhotos?'record':local&&draft.action!=='record'?undefined:
    !pasted.has||draft.action==='ask'||draft.action==='record'?draft.action:undefined;
  const followRequest=automatic&&!pasted.has&&!requiresLocalHandling(value)?follow:undefined;
  const primary=choice||(local?'ask':inferred);
  // A short prefix can look like a question before it becomes a record,
  // schedule or trip. Only speculative preparation waits, never submission.
  useEffect(()=>{
    if(!value||pending||primary!=='ask'||field.current!==document.activeElement||requiresLocalHandling(value))return;
    if(travel&&(work.owner||clips.length))return;
    const kind=travel?'dialogue':compact&&automatic&&!route.channel&&!clips.length&&!work.owner?'intent':'studio';
    const timer=window.setTimeout(()=>{
      if(composing.current||document.hidden||field.current!==document.activeElement||field.current?.value.trim()!==value)return;
      prepareConversation(work.owner?.project,kind,agentConnectionId);
    },320);
    return ()=>window.clearTimeout(timer);
  },[value,pending,primary,travel,compact,automatic,route.channel,clips.length,work.owner,agentConnectionId]);
  const discovering=!pasted.has&&travel&&primary==='ask'&&!draft.action&&/^我?(?:想去|准备去|打算去|想逛逛)/.test(value);
  async function captureMedia(record:boolean){
    if(!pasted.draft||lock.current)return;
    lock.current=true;busy(true);
    try{
      const {note,question,media}=await createPastedStudio(blankNote(),raw&&!record?text:value,pasted.draft,record,clips,draft.work,purpose);
      reset();pasted.clear();open(note.id);
      if(record)return;
      const direct=!purpose&&(raw||!draft.work&&!draft.channel&&!clips.length);
      const input=!direct&&draft.work?requestWork(note,writingDirectory(projectSnapshots,[]),question,'talk',
        undefined,undefined,undefined,undefined,purpose?{channel:photoChannel,decision:{reuse:false}}:undefined):undefined;
      void submitStudio(note,'note',question,undefined,input,{agentConnectionId,media,direct,explicitDirect:raw,channel:purpose?photoChannel:direct?undefined:draft.channel})
        .catch(error=>toast(error.message,'error'));
    }catch(error){toast(error instanceof Error?error.message:'未能保存，请重试。','error')}
    finally{lock.current=false;busy(false)}
  }
  function submitCapture(){
    if(lock.current)return;
    if(followRequest&&!choice){
      configureFollow({...blankNote(),title:value.slice(0,36),body:value,studio:{...newStudio(value,false),clips,work}});return;
    }
    capture(primary);
  }
  function capture(action:CaptureAction){
    if(lock.current)return;
    if(pasted.has)return void captureMedia(action==='record');
    if(action==='project'||action==='task')return void start('note');
    if(action==='manage'){
      if(!value){field.current?.focus();return}
      arrange(true);return;
    }
    if(action==='record')return void start('record');
    if(action==='schedule'){
      try{
        const seed=captureSchedule(value);
        schedule({...seed,title:[seed.title,...materials].filter(Boolean).join('\n'),id:crypto.randomUUID()});
      }
      catch(e){toast(e instanceof Error?e.message:'请核对日程','error');field.current?.focus()}
      return;
    }
    if(action==='progress'){
      const body=progressText(value);
      if(captureHeading(body)){
        const [first,...rest]=body.split(/\r?\n/);
        record({title:first.replace(/^#\s+/,''),text:rest.join('\n').trim()});
      }else record({text:body});
      return;
    }
    together();
  }
  async function saveProgress(entry:ProgressEntry,id:string){
    if(entry.alsoBody===false){
      const {slot,title}=await appendSelectedProgress(api,entry,id);
      if(slot?.projectId)await refreshProjects().catch(()=>toast('日程已保存，请重新打开查看。','error'));
      record(undefined);reset();
      if(slot)onAgenda?.(slot.key,slot.at);
      toast('进展已追加到「'+title+'」');
      return;
    }
    const {note,delivery}=await captureProgress(api,blankNote(),entry,progress?.title||'',work,clips);
    record(undefined);reset();open(note.id);
    if(!delivery)return;
    try{
      await deliverWriting(api,note.id,delivery);
      toast('已同步 '+(entry.targets.length+(entry.appointments?.length??0))+' 条进展');
    }catch(e){toast('笔记已保存，可在「项目任务」中继续同步。'+(e instanceof Error?e.message:''),'error')}
    await refreshProjects().catch(()=>toast('请重新打开项目查看最新进展。','error'));
  }
  return <section className={'qds-start'+(compact?' compact':'')} aria-label="帮你记">
    {!compact&&<h1><span className="qds-quill"><InkArt/></span><span>今天想<span className="qd-ink-label">记点什么</span>？</span></h1>}
    <div className="qds-prompt" data-slot="prompt-box" data-trip={discovering||undefined} {...pasted.drop}>
      {compact&&<button type="button" className="qds-home-notes" aria-label="打开帮你记" onClick={onNotes}><InkArt/><span className="qd-ink-label">帮你记</span></button>}
      {(compact||intent===-1&&!images.length)&&<div className="qds-capture-tools">
        {compact?<><ProjectLinkButton className="qds-inline-owner" project={name} missing={!!work.owner&&!name}
          open={targets==='owner'} onClick={()=>show('owner')}/>
          {travel&&!local&&!pasted.has&&primary==='ask'&&<button type="button" className="qds-trip-kind" aria-label="调整旅行条件" disabled={pending}
            onClick={()=>configure(suggestBrief(value))}><Icon name="map-pin" size={15}/>旅行<Icon name="chevron-down" size={12}/></button>}</>:
          <ChannelPicker selected={draft.channel} suggested={auto.channel}
            direct={raw} canDirect={!clips.length} pick={(channel,direct)=>{edit({channel,direct,action:undefined});field.current?.focus()}}/>}
      </div>}
      {!!images.length&&<div className="qds-photo-options">
        <strong role="status">{images.length} 张照片</strong>
        <ChannelPicker selected={selected} suggested={photoChannel} direct={raw} canDirect={!compact&&!clips.length}
          pick={(channel,direct)=>{edit({intent:-1,channel,direct,action:undefined});field.current?.focus()}}/>
        {!raw&&!keepPhotos&&selected!=='travel'&&!value.includes(planningPrompt)&&
          <button type="button" disabled={pending} className="qds-photo-plan" onClick={()=>{
            const next=[value,planningPrompt].filter(Boolean).join('\n');
            if(next.length>6000){toast('请缩短说明后再添加整理要求。','error');return}
            edit({text:next,channel:'briefing',intent:-1,direct:undefined,action:'ask'});field.current?.focus();
          }}><Icon name="plus" size={14}/>年度规划与营销方案</button>}
        {primary!=='record'&&purpose==='notes'&&<span>逐图摘录与总结</span>}
        {primary!=='record'&&photoChannel&&!selected&&<span>预计整理为{{briefing:'工作汇报',research:'研究报告',management:'项目计划'}[photoChannel]}</span>}
      </div>}
      {pasted.tray}
      <PromptField onPaste={pasted.paste} hints={intent<0&&!images.length ? compact?['写下笔记标题，或直接问 Agent…','我想去旅行，沿海边慢慢走几天…','明天下午三点开评审会…']:['给我一份旅行计划，想慢慢逛几天…','帮我把零散的进展整理成汇报…']:undefined} ref={field} rows={1} maxLength={6000} value={text} aria-label="写下想法" disabled={pending}
        nativeDraft onBlur={writer.flush}
        onCompositionStart={()=>{composing.current=true}}
        onCompositionEnd={e=>{composing.current=false;input(e.currentTarget.value)}}
        onChange={e=>{if(!composing.current)input(e.currentTarget.value)}}
        onKeyDown={e=>{
          if(e.key==='Enter' && !e.shiftKey && !composing.current && !e.nativeEvent.isComposing && e.keyCode!==229){e.preventDefault();if(!e.repeat)submitCapture()}
        }}
        placeholder={raw?'只发原话，不附加笔记或格式要求…':images.length?'补充背景和要求，例如图 3 是修订版，请提炼明年重点…':options[intent]?.placeholder||(compact?'写下想法，或交代一件事…':'写下一闪而过的想法，或告诉我你想做什么…')}/>
      <div className="qds-actions">
        <ChatAgent raw={raw} recipient={{...recipient,select:id=>edit({agentConnectionId:id||undefined})}}/>
        {compact&&pasted.has?pasted.upload:pasted.photoInput}
        {!compact&&<button type="button" className="qds-action qds-attach" onClick={()=>attach(true)} aria-label="添加素材" title="添加素材">
          <Icon name="plus" size={19}/></button>}
        {!compact&&!pasted.has&&<><button type="button" className="qds-action qds-put" popoverTarget={menuId}>
          <Icon name="grid" size={15}/>
          {options[intent]?.kind||'整理成'}<Icon name="chevron-down" size={13}/></button>
          <div className="qds-output-picker" id={menuId} ref={menu} popover="auto">
            {organized.map(i=><button type="button" key={i} onClick={()=>void start(i===2?'ideas':'write',i)}>
              <InkArt index={i===4?1:i+1}/>{options[i].label}</button>)}
          </div></>}
        {!saved&&<span role="status">暂存本页</span>}
        {!pasted.has&&(compact?<FoldActions icon="plus" label="快捷操作" compact disabled={pending} actions={[
          {label:'上传照片',icon:'picture',run:pasted.openPhotos},
          {label:'附件',icon:'attachment',run:()=>attach(true)},
          {label:'规划旅行',icon:'map',run:()=>configure(suggestBrief(value))},
          {label:'待办',icon:'calendar-plus',run:()=>capture('schedule')},
          {label:'发任务',icon:'send',run:()=>inferred==='manage'?capture('manage'):dispatch(payload,work.owner?.project,work.owner?.sub)},
          {label:'记下',icon:'pencil',run:()=>capture('record')},
          ...temporary?[{label:'临时问问',icon:'message-question' as const,run:()=>temporary()}]:[],
        ]}/>:<CardButton open={()=>makeCard(true)} disabled={pending}/>)}
        <CaptureButton follow={!!followRequest} inferred={local&&!keepPhotos?'ask':inferred} local={local} recordOnly={keepPhotos} choice={choice} media={pasted.has} busy={pending}
          discovering={discovering} submit={submitCapture}
          pick={action=>{edit({action});field.current?.focus()}}/>
      </div>
    </div>
    {following&&followRequest&&<FollowSetupDialog fresh note={following} start={{intent:followRequest}} close={()=>configureFollow(undefined)}
      save={async setup=>{
        const note=await createStudio(blankNote(following.id),value,false,false,undefined,clips,undefined,work);
        try{await enableFollow(note,setup);toast('已开启跟进')}
        catch(e){toast('笔记已保存，跟进未开启。'+followMessage(e),'error')}
        configureFollow(undefined);reset();open(note.id);
      }}/>}
    <ReturningNotes notes={notes} open={open}/>
    {journeys&&<ModalDialog className="qds-modal" aria-label="选择要继续的旅行" busy={pending}
        onDismiss={()=>resume(undefined)} initialFocus=".qds-return button">
      <header><strong>想继续哪次旅行？</strong><DialogCloseButton label="返回" disabled={pending} onClick={()=>resume(undefined)}/></header>
      <div className="qds-dialog-scroll"><nav className="qds-return" aria-label="已有旅行计划">{journeys.map(m=>
        <button type="button" key={m.resume} disabled={pending} onClick={()=>void resumeJourney(m)}>
          <Icon name="map" size={15}/><span>{m.path}</span><b>{m.date}{m.checkDates&&' · 请核对日期'}</b><Icon name="chevron-right" size={13}/>
        </button>)}</nav></div>
      <footer><button type="button" className="qds-action" disabled={pending} onClick={()=>{
        resume(undefined);void start('ideas',-1,undefined,undefined,undefined,true);
      }}>先单独聊聊</button></footer>
    </ModalDialog>}
    {arranging&&<WorkArrangementDialog request={value} current={work} clips={clips} close={()=>arrange(false)}
      discuss={()=>{arrange(false);void start('note')}} opened={saved=>{arrange(false);reset();open(saved.id)}}/>}
    {appointment&&<CreateScheduleDialog zone={Intl.DateTimeFormat().resolvedOptions().timeZone} draft={appointment}
      initialProject={work.owner?.project} initialSub={work.owner?.sub} seed={appointment.title} close={()=>schedule(undefined)} onSaved={()=>{reset();toast('已加入日程')}}/>}
    {progress&&<div className="qd-writing"><NoteProgress notes={notes} initial={progress} title={progress.title} owner={work.owner}
      index={index()} directSchedule={!progress.title&&!clips.length&&!work.refs.length&&!work.owner}
      save={saveProgress} close={()=>record(undefined)}/></div>}
    {!compact&&<div className="qdw-setup"><ProjectLinkButton project={name} missing={!!work.owner&&!name}
      open={targets==='owner'} onClick={()=>show('owner')}/>
      <button type="button" onClick={()=>show('refs')}><Icon name="attachment" size={14}/>参考项目{work.refs.length?' · '+work.refs.length:''}</button></div>}
    {targets&&<div className="qd-writing"><Projects current={work} references={targets==='refs'} close={()=>show(undefined)} save={work=>edit({work})}/></div>}
    {!!clips.length&&<div className="qds-attached">{clips.map(c=><button type="button" key={c.id} title={'移除 '+c.title}
      onClick={()=>edit({clips:clips.filter(v=>v.id!==c.id)})}>{c.title}<Icon name="close" size={13}/></button>)}</div>}
    {!compact&&!pasted.has&&<><nav className="qds-start-options" aria-label="笔记类型">
      {organized.map(i=><button type="button" key={options[i].label} data-output={options[i].output}
        aria-pressed={i===intent} onClick={()=>choose(i)}>
        <i className="qds-option-art qr-still-life" aria-hidden="true"/>
        <b>{options[i].label}</b><small>{options[i].hint}</small><Icon name="diagonal-arrow" size={16}/>
      </button>)}
    </nav>
    <div className="qds-inspire-prompt">试试看{prompts.map(s=><button type="button" key={s} onClick={()=>{edit({text:s,intent:-1});field.current?.focus()}}>{s}<Icon name="diagonal-arrow" size={13}/></button>)}</div></>}
    {output&&<Organize kind={output} autoCreate={!!options[intent]?.output} scope={draft.work} clips={clips} text={value} close={()=>chooseOutput(undefined)} openNote={open} sent={reset}/>}
    {setup&&<TripSetup initial={setup} seed={value} membership={draft.work} close={()=>configure(undefined)} save={(trip,scope,idea)=>start('ideas',2,trip,scope,idea)}/>}
    {card&&<SentenceMaker initial={value} autoStart={!!value} example={travel?'day':'measure'}
      context={[...work.refs.map(r=>r.text),...clips.map(c=>[c.title,c.url,c.body].filter(Boolean).join('\n'))].join('\n\n').slice(0,4000)}
      close={()=>makeCard(false)} insert={async fields=>{
        if(lock.current)throw Error('笔记正在保存。');
        lock.current=true;busy(true);
        try{
          const note=await createStudio(blankNote(),fields.text,travel,true,undefined,clips,fields,work);
          reset();open(note.id);
        }finally{busy(false);lock.current=false}
      }}/>}
    {adding&&<AddMaterial existing={clips} photos={()=>{attach(false);pasted.openPhotos()}} close={()=>attach(false)} save={clip=>{edit({clips:[...clips,clip]});attach(false)}}/>}
  </section>;
}
