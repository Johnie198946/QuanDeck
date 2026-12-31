import {GooglePlaces} from './GooglePlaces';
import {ChatAgent,useChatSelection} from '../../../src/components/chat/ChatAgent';
import {PlaceTime} from './TimeRail';
import {useFollowing} from '../worknote/FollowContext';
import {routeLeaders} from '../../../src/data/tripRouteCards';
import {catalogSource,catalogSummary,tripShare} from '../../../src/data/tripCatalog';
import {mapShareOnly} from '../../../src/data/tripPlaceCapture';
import {WrittenQuestion} from '../../../src/components/runtime/QuestionSteps';
import {StudioQuestionSlot} from '../../../src/components/runtime/AgentQuestions';
import {ImpactFindings} from '../DocumentImpact';
import {TripFindingList} from './TripUpdate';
import {findingSummary} from '../../../src/data/tripRecheck';
import {arrivalLabel} from '../../../src/data/travelTime';
import {completeAnswer} from '../../../src/data/segmentSummary';
import {DaySteps,DraftDay,NightArea,PlanChecks,PlanProgress,visibleDraftDays} from './PlanProgress';
import {itemIcon} from '../../../src/data/maps/transportShapes';
import {resumablePlan} from '../../../src/data/itineraryDraft';
import {writingSources} from '../../../src/state/workspaceChat';
import {MessageText} from './MessageSelection';
import {NoteMessageMedia,questionCaption,useNotePaste} from '../../../src/components/knowledge/NoteMedia';
import {PhotoBriefSources} from '../../../src/components/knowledge/PhotoBriefSources';
import {tripCollection,priorEditorChange,sameTripRequest} from '../../../src/data/tripContinuity';
import {currentOperation,operationNames,writtenOptions} from '../../../src/data/tripOperations';
import {TripChoices} from './TripChoices';
import {referenceContext} from '../../../src/data/noteDiscussion';
import {useWorkspaceRequest} from '../../../src/components/chat/WorkspaceAssistant';
import {suggestsWork} from '../../../src/data/workBrief';
import {needsGuidance} from '../../../src/data/projections/studioProjects';
import {suggestProject} from '../../../src/data/studioProjectChoice';
import {ProjectChoice,type ProjectReply} from './ProjectChoice';
import type {FormatSource} from './FormatPane';
import {methodLabel} from '../../../src/data/requestMethods';
import {plainStudioChat,studioIntent,studioRoute,studioInput,usesCurrentTrip} from '../../../src/data/studioIntents';
import {scheduleConversation} from '../../../src/data/projections/scheduleNoteProjects';
import {channelNames,channelSwitch,turnChannel,type ChatChannel} from '../../../src/data/chat/channels';
import {ChannelPicker} from './ChannelPicker';
import {failedNoteTurn,missedContinuation} from '../../../src/data/noteContinuation';
import {remainingReview} from '../../../src/data/tripReview';
import {directionReading,isLocalOnly,requiresLocalHandling,routesToWorkspace} from '../../../src/data/chat/commands';
import {Favorite} from './PlaceFavorite';
import {placeDrop} from './PlaceCapture';
import {NoteChatIntro} from '../worknote/NoteChatIntro';
import {ItineraryMaps,ChatOutline,RecentTripMaterial} from './TripOutline';
import {findVenue} from '../../../src/data/placeContinuity';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {checkProposal,preserveStops} from '../../../src/data/tripBrief';
import {retainedDays,retainedOrigins,sectionPlan,withDayReceipts} from '../../../src/data/tripRevisions';
import {sectionLabel} from '../../../src/data/tripPlanScope';
import {hasStudioFlights,isTripFlightSearch} from '../../../src/data/studioFlights';
import {wantsFlightChoice} from '../../../src/data/flightChoices';
import {ProgressDialog} from '../ProjectProgress';
import {NoteProgress} from '../worknote/NoteProgress';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {progressSuggestions} from '../../../src/data/projections/progressSuggestions';
import {previousProgress,progressCommand,progressText} from '../../../src/data/studioCapture';
import {appendSelectedProgress} from '../../../src/data/workStore';
import {PromptButton} from '../../../src/components/ui/ai/PromptButton';
import {PromptField} from '../../../src/components/ui/ai/PromptField';
import {prepareConversation} from '../../../src/integration/assistantQuestions';
import {CopyAction,RetryAction} from '../../../src/components/ui/ai/ResponseActions';
import {studioWaitLabel,timingLabel} from '../../../src/data/studioProgress';
import {StreamingResponse,useVisibleReply} from '../../../src/components/ui/ai/StreamingResponse';
import {streamingMarkdownPreview} from '../../../src/components/ui/ai/streamPacing';
import {InlineAiStatus} from '../../../src/components/ui/ai/InlineAiStatus';
import {WebSearch} from '../../../src/components/ui/ai/WebSearch';
import {useLayoutEffect,useState,useRef} from 'react';
import {useReplyScroll} from './useReplyScroll';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {ReplyAgent,providerTool,replyIdentity} from '../../../src/components/ui/ReplyAgent';
import {TOOL_LABELS} from '../../../src/integration/contracts';
import {ResultMarkdown,slideReply} from '../../../src/components/results/ResultDocument';
import {sentStudioPreviews,sentStudioText,editStudio,applyDraft,acceptItinerary,linkedGuide,stopStudio,type studioJob} from '../../../src/data/studioStore';
import {dayHeading,dayDetails,discoveryOrder,subjectCover,modeName,planFromResult,resultPlaces,referenceSources,placeIdeaIntent,
  draftDayLabel,previousIdeaPlaces,isPlaceRecommendation,publicFollowUp,type StudioPlace,type StudioTurn,type StudioMode,type StudioProgress,type StudioResult} from '../../../src/data/travelStudio';
import {ReceiptFlightCards,TravelFlightList} from '../ReceiptFlightCards';
import {FlightWebSearch} from '../FlightWebSearch';
import {Picture,PlaceCover} from './Pictures';
import {currentRecommendation,placeFit} from '../../../src/data/tripBookings';
import {MoreIdeas,IdeaText} from './IdeaBatch';
import {useStudio,useTripSearch,message} from './context';
import {useMemo} from 'react';
import {budgetFor} from '../../../src/data/studioBudget';
import {ComposeAs,Mark} from './StudioTools';
import {ChatTasks} from './ChatTasks';
import {usePageBook} from './useNotePages';
import {OutlineAnswer,PagePrompt,PageReply,TurnPage,usePageComposer} from './PageReply';
import {NoteSidebarHead,ReferencePreview,SaveReply,useSidebar} from './StudioInspector';

type Job=ReturnType<typeof studioJob>;
export const progressLabel:Record<StudioProgress['stage'],string>={
  searching:'正在梳理',checking:'核对来源与地点',photos:'查找地点实景',supplement:'补充不同角度的实景',
  costs:'查找票价、住宿与每日开销',rechecking:'复核行程与时刻',reconciling:'检查调整后的衔接'
};
const presentation:Record<StudioMode,string>={
  ideas:'地点与玩法',consult:'旅行咨询',flights:'航班选择',plan:'逐日方案',explore:'实景照片',pictures:'读图',write:'可编辑草稿',note:'直接答复',
};
function SentContent({sent,index,count}:{sent:NonNullable<ReturnType<typeof sentStudioText>>;index:number;count:number}){
  return <details className="qds-sent"><summary>查看本次发送内容{count>1?'（第 '+(index+1)+' 次）':''}</summary>
    <pre tabIndex={0}>{sent.text}</pre>{sent.images>0&&<span>另附 {sent.images} 张图片</span>}</details>;
}
export function InterruptedContent({noteId,turn}:{noteId:string;turn:StudioTurn}){
  const received=sentStudioPreviews(noteId,turn.id);
  return <>{turn.timing&&<details className="qds-process">
    <summary>查看等待时间 <Icon name="chevron-down" size={11}/></summary>
    <div><span>{timingLabel(turn.timing)}</span></div>
  </details>}{received.map((sent,index)=><SentContent key={sent.source} sent={sent} index={index} count={received.length}/>)}</>;
}
function resumeSubmission(prior:StudioTurn,text:string){
  return {continuation:{turnId:prior.id,text},reference:prior.reference,media:prior.media,
    channel:prior.channel,direct:prior.direct,explicitDirect:prior.memoryOmitted,
    interpret:prior.interpret,reuse:prior.reuse};
}

export function TurnQuestion({note,turn}:{note:KnowledgeNote;turn:StudioTurn}){
  const {continuation,media}=turn;
  const count=media?.imageIds?.length;
  const caption=questionCaption(turn.question,media);
  return <>
    <TurnPage turn={turn}/>
    {continuation&&<small>{continuation.text} · 沿用原问题{count?'和 '+count+' 张图片':''}</small>}
    {caption&&<MessageText role="question" id={turn.id}>{caption}</MessageText>}
    {continuation&&count?null:<NoteMessageMedia note={note} media={media}
      first={turn.result?.photoPages?.[0]?.number??turn.photoCheckpoint?.[0]?.number}/>}
  </>;
}

export function Author({name,turn,connection=turn?.agentConnectionId}:{name?:string;turn?:StudioTurn;connection?:string}){
  name=name||(turn?.workspace||turn?.acceptedDraftId||turn?.operation?.kind==='adjust'?'本机':undefined);
  const tool=providerTool(name);
  const title=connection&&(!name||tool)?replyIdentity({connection,provider:name})?.agent.name??name:tool?TOOL_LABELS[tool]:name;
  const channel=turn&&turnChannel(turn);
  const method=turn?.methodPlan&&methodLabel(turn.methodPlan,turn.question);
  return <div className="qds-author">
    <ChatAgent author={title}><ReplyAgent provider={name} connection={(!name||tool)?connection:undefined} size={22} pending={!turn&&!name}/></ChatAgent>
    <b>{title||'一起梳理'}</b>
    {turn?.result&&<details className="qds-process">
      <summary>整理过程 <Icon name="chevron-down" size={11}/></summary>
      <div><span>{new Date(turn.at).toLocaleTimeString('zh-CN')}　收到想法</span>
        {turn.timing&&<span>{timingLabel(turn.timing)}</span>}
        {turn.direct&&<span>直接对话 · 只发送本轮原话</span>}
        {turn.dialogue&&!!turn.result.stats.length&&<span>一起梳理 · {turn.result.stats[0].conversation==='resumed'?'继续原对话':'开始对话'}</span>}
        {channel&&<span>本轮频道　{channelNames[channel]}</span>}
        {method&&<span>本轮方法　{method}</span>}
        {turn.operation&&<span>本轮操作　{operationNames[turn.operation.kind]}</span>}
        {(turn.resolved||turn.interpret)&&!turn.result.catalog?.reused&&<span>Agent 按本轮意图选择　{turn.work?.offer?.edition?'整篇预览':presentation[turn.mode]}</span>}
        {turn.result.shape.sources.length>0&&<span>返回 {turn.result.shape.sources.length} 个来源</span>}
        {turn.result.review?.done&&<span>已核对日程，调整 {turn.result.review.changed.length} 天</span>}
        {turn.result.shape.profiles.length>0&&<span>为 {turn.result.shape.profiles.filter(p=>p.photos.length).length} 处地点找到照片</span>}
        {turn.result.stats.map((entry,index)=>{
          const sent=sentStudioText(turn.result!.noteId,turn.id,entry.requestId);
          const fallback=entry.modelSource==='codex-account-default';
          return <section key={(entry.requestId||turn.id)+':'+index}>
            {entry.interrupted&&<span>已停止本次自动补查</span>}
            {entry.model&&<span>{fallback?(entry.configuredModel||'原型号')+' 未列出，改用 Codex 账户默认模型 ':''}{entry.model}
              {entry.fallbackEffort&&' · 默认推理强度 '+entry.fallbackEffort}</span>}
            {sent&&<SentContent sent={sent} index={index} count={turn.result!.stats.length}/>}
          </section>;
        })}
        <span>{turn.result.stats.length} 次 Agent 请求 · {turn.filledDays?'已填入前 '+turn.filledDays+' 天':turn.applied?'已写入':'已保留回复'}</span></div>
    </details>}
  </div>;
}

function CatalogStatus({result}:{result:NonNullable<StudioTurn['result']>}) {
  const c=result.catalog;
  const issue=c?.partial??c?.lookup;
  const text=[
    c?.reused&&catalogSummary(c),
    c?.advice==='failed'&&'Agent 未能补充建议，地点已保留',
    c?.advice==='stopped'&&'已停止补充建议',
    c?.saved&&'共享地点库已新增或补全 '+c.saved+' 张公开卡片',
    c?.offline==='connection'&&'共享地点库连接未完成，回复已保存在笔记中',
    c?.offline==='signed-out'&&'这次历史推荐仅保存在本机',
    c?.lookup==='empty'&&'所选来源暂无匹配',
    issue==='timeout'&&'地点查询超时，已保留建议',
    issue==='denied'&&'地点来源未允许本次查询，已保留建议',
    issue==='limited'&&'地点查询过于频繁，已保留建议，请稍后再试',
    issue==='unavailable'&&(c?.partial?'部分地点暂时无法读取，已保留其余结果':'暂时无法连接所选地点来源，已保留建议'),
    c&&!c.lookup&&!c.reused&&!c.saved&&!c.offline&&'本次未向共享地点库写入新资料',
    result.reviewTimedOut&&'已结束自动核对，未确认的项目仍标为待核实',
  ].filter(Boolean).join(' · ');
  return text?<p className="qds-meta">{text}</p>:null;
}

const travelMode=(turn:StudioTurn)=>['ideas','explore','consult','plan'].includes(turn.mode);
function studioActivity(job:NonNullable<Job>,turn?:StudioTurn) {
  const p=job.progress;
  const travel=!!turn&&travelMode(turn);
  if(turn?.candidates?.catalog?.ready)return {looking:false,label:'Agent 正在结合行程给建议',detail:undefined,state:'analyzing'} as const;
  if(turn?.dialogue&&job.background)return {looking:false,label:p.update||'正在读取公开来源',detail:undefined,state:'analyzing'} as const;
  if(turn?.dialogue)return {looking:false,label:studioWaitLabel(p)||(p.text?'正在回复':'正在梳理'),
    detail:undefined,state:p.text?'writing':'thinking'} as const;
  if(p.planning)return {looking:false,label:job.background?'正在核对资料、路线和费用':'正在拟定逐日行程',detail:undefined,state:'analyzing'} as const;
  const suggesting=turn?.mode==='ideas'&&p.stage==='searching';
  const waiting=turn?.mode==='consult'&&p.stage==='searching'&&!p.sources?.length;
  const showingIdeas=turn?.mode==='ideas'&&!!p.ideas?.length;
  const looking=travel&&!suggesting&&!showingIdeas&&!waiting&&!job.background&&['searching','photos','costs','supplement'].includes(p.stage);
  const label=turn?.mode==='flights'?(p.flightCards?.length?(p.flightCards[0].returnDate?'正在核对返程和总价':'正在核对航班号'):p.provider==='Ego Lite'?'正在用 Ego Lite 查航班':'正在核对航班条件'):
    suggesting&&turn?.interpret&&!showingIdeas?'正在梳理':suggesting?'正在推荐地点和玩法':waiting&&turn?.operation?'正在'+operationNames[turn.operation.kind]:waiting?'正在处理旅行问题':job.background?(p.coversReady?'正在核对地点资料':'正在找封面和资料'):
    p.stage==='searching'&&travel?'正在查找旅行资料':progressLabel[p.stage];
  const ready=job.background&&turn?.candidates?.shape.places.length;
  const checked=ready&&turn?.candidates?.shape.profiles.filter(v=>v.catalogAt||v.ideaProof?.matched).length;
  const detail=ready&&turn?.mode==='ideas'?(checked?'已核对 '+checked+'/'+ready+' 处':ready+' 处可先选'):p.stage==='rechecking'&&p.reviewCount?p.reviewCount+' 项':
    p.stage==='photos'&&p.photoCount?p.photoCount+' 张':p.stage==='supplement'&&p.missing?p.missing+' 处':undefined;
  const state=looking?'researching':p.stage!=='searching'?'analyzing':p.text?'writing':'thinking';
  const status=!travel&&studioWaitLabel(p);
  return {looking:looking&&!job.cancelled,label:status||(state==='writing'?'正在撰写':label),detail,state} as const;
}
export function StudioStatus({job,turn}:{job:NonNullable<Job>;turn?:StudioTurn}) {
  const {state,label,detail}=studioActivity(job,turn);
  return <InlineAiStatus state={state} label={job.cancelled?'正在停止':turn?.impact?'正在检查修改影响':job.background&&turn?.mode==='plan'&&!job.progress.planning?'正在补充行程实景':label}
    detail={job.cancelled?undefined:detail} latticeAt={turn?.at}/>;
}



function Suggestions({matches,ideas}:{matches:StudioPlace[];ideas:boolean}){
  const {open,studio,plan}=useStudio();
  return matches.slice(0,3).map(p=>{
    const fit=ideas&&placeFit(p,studio,plan);
    return <button type="button" key={p.key} title={p.name} onClick={()=>open(p)}>
    <PlaceCover place={p}/><span>{p.name}<PlaceTime place={p}/>
      {ideas&&p.summary?<small className="qds-idea-play">{fit?[fit.label,fit.reason].filter(Boolean).join(' · '):p.summary}</small>:<small>{p.kind}</small>}
    </span>
  </button>});
}

// Keep the contact sheet in charge of selection. The same place renderer
// is used by the live batch, reopened replies and earlier suggestions.
function SavedSuggestions({matches,ideas,selectable=false}:{matches:StudioPlace[];ideas:boolean;selectable?:boolean}){
  const {capturePlace}=useStudio();
  return matches.slice(0,3).map(p=><div className="qds-suggestion" key={p.key} {...selectable&&placeDrop(capturePlace,p)}>
    <Suggestions matches={[p]} ideas={ideas}/>
    {selectable&&<Favorite place={p} chat/>}
  </div>);
}

function PreviousIdeas({question}:{question:string}){
  const {places}=useStudio();
  const matches=previousIdeaPlaces(question,places);
  return matches.length?<><p className="qds-meta">这篇笔记里已有的地点</p>
    <div className="qds-suggestions"><SavedSuggestions matches={matches} ideas/></div></>:null;
}

function Responses({result,turn}:{result:StudioResult;turn:StudioTurn}){
  const {places,studio}=useStudio();
  const s=result.shape;
  const leaders=routeLeaders(places,turn);
  const ideas=!!leaders.length||isPlaceRecommendation(turn);
  const latest=ideas&&studio.turns.at(-1)?.id===result.requestId;
  const found=resultPlaces(result);
  const options=turn.dialogue||result.catalog?.search?found:turn.mode==='consult'||ideas?discoveryOrder(found,turn.question):found;
  const matches=[...leaders,...options.map(place=>places.find(p=>p.capture?.parent&&p.key===place.key&&p.turn===place.turn)||findVenue(places,place)||place)]
    .filter((p,i,all)=>all.findIndex(x=>x.key===p.key)===i);
  return <>
    {matches.length>0&&<div className="qds-suggestions" data-capsules={studio.kind==='travel'&&
      (result.catalog?.search?'search':matches.length>=3)||undefined}>
      <SavedSuggestions matches={matches} ideas={ideas} selectable={studio.kind==='travel'&&!!(turn.result||turn.candidates)}/>
      {latest&&<MoreIdeas/>}
    </div>}
    {s.legs.map(([a,b,m,title,from,to,info,,sources,basis,fee,backup],i)=><details className="qds-leg-answer" key={i}>
      <summary>{a} – {b}　{title||modeName[m]}<small>{from} → {to} · {basis==='dated'?'有日期来源':basis==='reference'?'参考时刻':'建议'}</small></summary>
      <p>{info}</p>{fee&&<p>{fee}</p>}{backup&&<p>{backup}</p>}{referenceSources(s.sources,sources).map(([id,name,url])=><a key={id} href={url} target="_blank" rel="noreferrer">{name} ↗</a>)}
    </details>)}
    {hasStudioFlights(s)&&<FlightReplies result={result} turn={turn}/>}
    {hasFlightTable(s)&&<details className="qds-sources">
      <summary>查看完整回复和表格</summary>
      <ResultMarkdown text={s.answer}/>
    </details>}
    {s.tables.map((t,i)=><details className="qds-leg-answer" key={i} open><summary>{t.label} · {t.printed}</summary>
      {t.directions.map(([dir,slots],k)=><p key={k}>{dir}　{slots.join('　')}</p>)}</details>)}
  </>;
}

// Keep the original reply accessible without putting a second copy of the
// timetable above the cards. A plain reply without cards stays fully visible.
function hasFlightTable(s:StudioResult['shape']){
  return !!s.flightCards?.some(card=>card.offers.length)&&/^.*\|.*\n[ \t]*\|?[ \t]*:?-{2,}[ \t:]*\|/m.test(s.answer);
}

export function FlightReplies({result,turn}:{result:StudioResult;turn?:StudioTurn}){
  const s=result.shape;
  if(s.flightCards?.length)return <TravelFlightList cards={s.flightCards} preference={s.flightPreference}
    recommend={!!turn&&wantsFlightChoice(turn.question)} afterWork={turn?.flight?.afterWork}/>;
  const keys=[...new Set(s.flights.map(f=>JSON.stringify(f.slice(2,5))))];
  return <>{keys.map(key=>{
    const list=s.flights.filter(f=>JSON.stringify(f.slice(2,5))===key);
    const [,,from,to,date]=list[0];
    const offers=list.map(([airline,flightNumber,,,,departure,arrival,priceBasis,ids])=>({
      airline,flightNumber,departure,arrival,priceBasis,sourceUrl:referenceSources(s.sources,ids)[0]?.[2]
    }));
    return <ReceiptFlightCards key={key} result={{from,to,date,directOnly:false,offers,checkedAt:result.at}}/>;
  })}</>;
}

export function Draft({turn:opened,close}:{turn:StudioTurn;close:()=>void}){
  const {studio,jobs}=useStudio();
  const latest=opened.mode==='plan'?studio.turns.find(t=>t.id===opened.id):undefined;
  const turn=latest??opened;
  const receipt=turn.result??turn.candidates;
  const job=jobs?.find(j=>j.id===turn.id);
  if(!receipt)return <ModalDialog className="qds-modal qds-draft" aria-label="预览新稿" onDismiss={close}>
    <header><strong>行程草稿</strong><DialogCloseButton label="返回" onClick={close}/></header>
    <div className="qds-dialog-scroll">{job&&!job.cancelled?<PlanProgress progress={job.progress}/>:<p>起草已停止，尚未保存日程。</p>}</div>
  </ModalDialog>;
  return <DraftReceipt turn={{...turn,result:receipt}} close={close}/>;
}

function DraftReceipt({turn,close}:{turn:StudioTurn;close:()=>void}){
  const {note,notify,go,studio,plan:current,ask,busy,jobs}=useStudio();
  const running=jobs?.find(j=>j.id===turn.id);
  const [pending,toggle]=useState(false);
  const r=turn.result!,s=r.shape;
  const travel=turn.mode==='plan';
  const days=visibleDraftDays(!running?.cancelled?running?.progress:undefined,r);
  const drafting=!!running&&!!r.planning&&s.days.length<r.planning.total;
  const keep=useMemo(()=>turn.applied?new Set<number>():retainedDays(current,turn),[current,turn]);
  const part=turn.planSection,offset=(part?.first??1)-1;
  const projection=useMemo(()=>part?r:withDayReceipts(r,studio,retainedOrigins(studio,keep)),[part,r,studio,keep]);
  const plan=useMemo(()=>{
    if(!travel||!current||turn.applied)return planFromResult(r);
    const previous=part?sectionPlan(current,part,s.start):current;
    const proposal=planFromResult(r,previous,studio);
    preserveStops(previous,r,proposal,part?undefined:keep);
    return proposal;
  },[r,current,studio,travel,turn.applied,keep,part,s.start]);
  const ledger=useMemo(()=>budgetFor(plan,projection),[plan,projection]);
  const gallery=useMemo(()=>resultPlaces(r),[r]);
  const changed=keep.size?current?.days.flatMap((_,i)=>keep.has(i)?[]:[i])??[]:[];
  const scope=part?sectionLabel(part):changed.length===1?'第 '+(changed[0]+1)+' 天':
    turn.keptDayIds?.length&&changed.length?'其余 '+changed.length+' 天':'';
  const issue=travel&&!turn.applied?checkProposal(studio,current,turn):'';
  const valid=travel?!issue:!!s.document;
  const warnings=useMemo(()=>{
    const days=Array.from({length:s.days.length},()=>new Set<string>());
    for(const {why,level,day} of remainingReview(r)){
      const local=travel&&days[day-1];
      if(local&&level<40)local.add(why.split(/请查实|请先核对|把前一项提前/)[0]);
    }
    return days;
  },[r,s.days.length,travel]);
  const [source]=useState(note);
  const stale=source.revision!==note.revision||source.projectTripPlan?.revision!==current?.revision;
  const [confirm,replace]=useState(false);
  const previous=travel?current?.days.reduce((n,d)=>n+d.items.length,0):0;
  async function apply(){
    toggle(true);
    try{
      if(stale)throw Error('原稿已有更新，请关闭后再核对。');
      if(travel)await acceptItinerary(r.planning?note:source,turn.id);else await applyDraft(source,turn.id);
      close();go(travel?'schedule':'body');
      if(!travel)notify('已写入正文，可撤销');
      else if(linkedGuide(note))notify((scope||'行程')+'和正文已同步更新');
    }
    catch(e){notify(message(e),true)}finally{toggle(false)}
  }
  return <ModalDialog className="qds-modal qds-draft" aria-label="预览新稿" onDismiss={close} busy={pending}>
    <header><strong>{s.title||'预览新稿'}</strong><DialogCloseButton label="返回" onClick={close}/></header>
    <div className="qds-dialog-scroll">
      {!travel&&s.document?<><details><summary>对照当前正文</summary><ResultMarkdown text={note.body}/></details><ResultMarkdown text={s.document}/></>:<>
        {drafting?<p className="qds-meta" role="status">可查看 {days.length} / {r.planning!.total} 天{turn.filledDays?' · 已填入 '+turn.filledDays+' 天':' · 起草中'}</p>:
          <>{!!turn.filledDays&&turn.filledDays<s.days.length&&<p className="qds-meta">已填入前 {turn.filledDays} 天，后续安排未写入。</p>}
            {s.answer&&<p>{s.answer}</p>}</>}
        {r.planning&&<PlanChecks value={running?.progress.planning||r.planning} live={!!running}/>}
        {!turn.applied&&!!previous&&<details open={!keep.size}><summary>{keep.size?
          '仅更新'+(scope||changed.length+' 天')+'，其余日期和备注保留':'当前 '+current!.days.length+' 天 · '+previous+' 项，采用后将替换日程'}</summary>
          {current!.days.some((d,i)=>!keep.has(i)&&d.items.some(v=>v.travelerNote))&&<p className="qds-meta">调整日期内仅保留能唯一匹配的原站备注。请核对改名、改天或被替换的站点。</p>}
          {current!.days.map((d,i)=><p className="qds-meta" key={d.id}>{dayHeading(d,i,current!.schedule?.startDate)}　{d.items.map(v=>[v.visitTime?.start,v.title,v.travelerNote&&'（'+v.travelerNote+'）'].filter(Boolean).join(' ')).join(' · ')}</p>)}</details>}
        {issue&&!drafting&&<p role="status" className="qds-meta">{issue}</p>}
        {plan.days.map((d,i)=>{
          const checks=Array.from(warnings[i]||[]);
          const stops=d.items.filter(t=>t.journey?.mode==='visit');
          const photos=subjectCover(gallery.filter(p=>stops.some(t=>t.journey?.placeKey===p.key)),studio.seed);
          const span=[d.items[0]?.visitTime?.start,arrivalLabel(d.items.at(-1))].filter(Boolean).join(' – ');
          const body=dayDetails(d,i,ledger,projection);
          const rows=body.rows.map((row,j)=>({...row,icon:itemIcon(d.items[j])}));
          const kept=!part&&keep.has(i);
          return <details className="qds-proposed-day" key={r.planning?i:d.id} open={r.planning&&i===(part?0:changed[0]??0)}><summary>
            {photos?<span className="qds-visual"><Picture photos={[photos.photo]} alt={photos.place.name}/></span>:<b>{i+1+offset}</b>}
            <span><strong>{dayHeading(d,i+offset,part?.tripStart||s.start)}</strong>
              <NightArea base={d.advice?.base} previous={plan.days[i-1]?.advice?.base}/>
              {(!d.advice?.base||kept)&&<small>{span}{kept&&' · 保持原样'}</small>}</span>
            <Icon name="chevron-down" size={15}/>
          </summary>
          <DaySteps rows={rows}/>
          {body.extra.filter(text=>!text.startsWith('落脚 · ')).map((text,j)=><small key={j}>{text}</small>)}
          {!!checks.length&&<details className="qds-day-checks"><summary>时段说明</summary>
            {checks.map(v=><small key={v}>{v}</small>)}
          </details>}
          </details>;
        })}
        {days.slice(s.days.length).map((d,k)=><DraftDay key={'draft'+k} d={d} index={s.days.length+k+offset}
          previous={days[s.days.length+k-1]} pending/>)}
      </>}
    </div>
    <footer><button type="button" className="qds-action" onClick={close}>{drafting||turn.applied?'返回':travel&&!previous?'先不采用':'保留当前稿'}</button>
      {drafting?<span className="qds-meta">正在排后续行程</span>:turn.filledDays&&turn.filledDays<s.days.length?<button type="button" className="qds-action" disabled={busy}
        onClick={()=>{close();ask('plan','按当前行程和旅行条件，保留已有安排，为其余日期提供建议。')}}>按当前行程重新建议</button>:
        turn.applied?<span className="qds-meta">历史版本</span>:valid?<button type="button" disabled={pending||stale} className="qr-primary-action" onClick={()=>{
        if(previous&&!confirm)replace(true);else void apply();
      }}>{stale?'请重新核对':travel?scope?(confirm?'确认更新':'更新')+scope:confirm?'确认替换日程':previous?'改用新日程':'采用到行程':'替换正文'}</button>:
        <button type="button" className="qds-action" disabled={busy} onClick={()=>{close();ask(turn.mode,turn.question+'\n结合最新条件和当前安排重新检查。'+issue)}}>重新梳理</button>}</footer>
  </ModalDialog>;
}

function Reply({turn,live,visible,onWrite}:{turn:StudioTurn;live?:Job;visible:boolean;onWrite:()=>void}){
  const {busy,ask,go,note,notify,studio,preview,scheduleBinding}=useStudio();
  const {api}=useWorkdeck();
  const side=useSidebar();
  const following=useFollowing();
  const [review,show]=useState(false);
  const receipt=turn.result,s=receipt&&completeAnswer(receipt).shape;
  const early=turn.outline;
  const outline=(receipt?.catalog?.outline??early?.catalog?.outline);
  const p=live?.progress;
  const draftCount=p?.planning?visibleDraftDays(p,turn.candidates).length:0;
  const activity=live&&studioActivity(live,turn);
  const fresh=useRef(!receipt);
  const received=useRef(false);
  useLayoutEffect(()=>{if(p?.text||p?.ideas?.length)received.current=true;},[p?.text,p?.ideas?.length]);
  const answer=s&&hasFlightTable(s)?s.answer.match(/^[^|\n]{1,180}(?=\r?\n)/)?.[0]||'':s?.answer||'';
  const replies=receipt?.answers??p?.answers;
  const issue=receipt?.answerIssue??p?.answerIssue;
  const display=useVisibleReply(answer,!turn.dialogue&&!!receipt&&!receipt.catalog?.reused&&fresh.current&&!received.current&&turn.mode!=='flights'&&!receipt.planning);
  const typing=display!==answer;
  const slide=useMemo(()=>typing?undefined:slideReply(answer,turn.page?'presentation-outline':turn.methodPlan?.stage),[answer,typing,turn.methodPlan,turn.page]);
  const doc=!!s&&(!!s.document||!!s.days.length);
  const written=!doc&&s&&note.projectTripPlan&&sameTripRequest(studio,turn)&&(!turn.operation||currentOperation(note,turn))?writtenOptions(turn):[];
  const checks=s?.check.filter(text=>!written.some(o=>o.original===text));
  // Keep live search controls above the growing text so the first button
  // stays under the pointer, even if prose arrives one token at a time.
  const hits=receipt??turn.candidates;
  const pinned=hits?.catalog?.search&&turn.dialogue&&turn.mode==='ideas'&&!doc&&!written.length&&!outline&&
    <Responses result={hits} turn={turn}/>;
  const flightSearch=turn.mode==='flights'&&!!p?.flightSummary&&!live?.cancelled;
  const active=turn.applied&&(turn.mode==='plan'?studio.activePlanId===turn.id:
    [...studio.turns].reverse().find(t=>t.applied)?.id===turn.id);
  const filled=active&&turn.fillItinerary?turn.filledDays??turn.candidates?.shape.days.length:undefined;
  const pendingDays=!!turn.filledDays&&!!s&&s.days.length>turn.filledDays;
  const answerMessage=<OutlineAnswer turn={turn}><MessageText role="answer" id={turn.id}><StreamingResponse text={display} active={typing}>
    {slide?.image??<ResultMarkdown text={typing?streamingMarkdownPreview(display):display}/>}
  </StreamingResponse></MessageText></OutlineAnswer>;
  const latest=studio.turns.at(-1)?.id===turn.id;
  // The IPC write can finish before the refreshed note reaches this
  // window. Keep this turn's form mounted across that gap. Only the new
  // receipt can enable sending, including when the port has already closed.
  const [savingForm,holdForm]=useState<StudioProgress['followUp']>();
  const running=!!live&&!live.cancelled;
  useLayoutEffect(()=>{
    if(receipt||turn.error||turn.stopped||live?.cancelled)holdForm(undefined);
    else if(running)holdForm(p?.followUp);
  },[receipt,turn.error,turn.stopped,live?.cancelled,running,p?.followUp]);
  const followUp=latest?publicFollowUp(receipt?receipt.followUp:live?p?.followUp:savingForm):undefined;
  const showFollowUp=visible&&turn.dialogue&&latest&&followUp&&!turn.skippedFollowUp&&
    !turn.stopped&&!turn.dismissed&&!turn.error&&!live?.cancelled&&sameTripRequest(studio,turn);
  const writtenQuestion=turn.dialogue && !busy && latest && !followUp && s && !doc &&
    !s.places.length && answer.length<=500 && /[?？][\s*_]*$/u.test(answer);
  const replyText=writtenQuestion?<WrittenQuestion onWrite={onWrite}>{answerMessage}</WrittenQuestion>:answerMessage;
  const resume=!live&&turn.filledDays&&resumablePlan(note,turn.id);
  const legacyAccountError=turn.error==='暂时无法核验原对话所属账户，尚未发送。请重新测试连接。';
  const next=turn.direct&&(legacyAccountError||turn.error?.includes('本次消息未发送，原文已保留。'))
    ?studio.turns[studio.turns.indexOf(turn)+1]:undefined;
  const answered=next?.direct&&next.question===turn.question&&next.memoryScope===turn.memoryScope&&!!next.result;
  const prepareQuestion=useWorkspaceRequest();
  const recipient=useChatSelection(),agentConnectionId=recipient?.connection;
  // Older versions saved both setup and typed discovery as consultations.
  const book=usePageBook();
  const retry=()=>{
    if(turn.page){
      if(!book?.page||book.page.id!==turn.page.id||book.page.version!==turn.page.version){
        notify('请回到原页核对新版后再提问。',true);return;
      }
      void book.ask(turn.question,{agentConnectionId,agentAutomatic:recipient?.reset,channel:turn.channel,media:turn.media}).catch(book.fail);
      return;
    }
    if(turn.impact){void side?.check.run();return}
    if(turn.scheduleStamp&&turn.scheduleStamp!==scheduleBinding?.stamp){
      notify('日程的关联项目已变化，请在当前笔记重新提问。',true);return;
    }
    const failed=latest&&missedContinuation(turn)?failedNoteTurn(scheduleConversation(studio,scheduleBinding),turn.question):undefined;
    if(failed){ask(failed.mode,failed.question,undefined,resumeSubmission(failed,turn.question));return}
    if(turn.media){
      ask('note',turn.question,undefined,{media:turn.media,reference:turn.reference,channel:turn.channel,direct:turn.direct,explicitDirect:turn.memoryOmitted});return;
    }
    if(turn.originalId){go('sources');return}
    if(resume){ask('plan',turn.question,undefined,{resumePlan:turn.id});return}
    if(turn.bookingFor){
      if(!currentRecommendation(studio,turn)||turn.basedOnPlan!==(note.projectTripPlan?.revision??0)||
        (turn.basedOnBrief??0)!==(studio.briefRevision??0)){
        notify('行程或条件已变化，请在预订中按新安排重新推荐。',true);return;
      }
      const operation=turn.bookingFor.category==='transport'?{kind:'transport' as const,day:note.projectTripPlan?turn.bookingFor.day+1:undefined}:undefined;
      ask(turn.bookingFor.category==='transport'?'consult':'ideas',turn.question,undefined,{bookingFor:turn.bookingFor,operation,updateView:turn.updateView});
      return;
    }
    const prior=priorEditorChange(turn);
    if(turn.operation||prior){
      if(!sameTripRequest(studio,turn)||turn.operation&&!currentOperation(note,turn)){
        notify('旅行条件或行程已更新，请按最新安排重新提问。',true);return;
      }
      ask('consult',prior?'按当前行程重算「'+prior.target+'」的可选时段。':turn.question,undefined,{operation:turn.operation??prior,updateView:turn.updateView});return;
    }
    // Repair an older reply that treated a directions question as history.
    // Local requests, workspace follow-ups and selected text keep their scope.
    if(turn.direct){ask('note',turn.question,undefined,{direct:true,explicitDirect:turn.memoryOmitted||turn.memoryScope===undefined});return}
    const scope=turn.workspace;
    const direction=studio.kind==='travel'&&turn.mode==='note'&&scope&&!scope.localOnly&&!scope.parent&&
      !turn.reference&&!turn.channel&&directionReading(turn.question)!==turn.question&&
      !routesToWorkspace(turn.question,'note')&&studioRoute(turn.question,studio).channel==='travel';
    if(direction){ask('consult',turn.question);return}
    const setup=studio.trip&&studio.turns[0]?.id===turn.id&&turn.question===studio.seed;
    const quick=!turn.resolved&&turn.mode==='consult'&&!turn.reference&&(setup||placeIdeaIntent(turn.question)||isPlaceRecommendation(turn));
    const flight=!turn.resolved&&turn.mode==='consult'&&!turn.reference&&isTripFlightSearch(studio,turn.question);
    let workspace;
    try{
      if(turn.workspace&&!(studio.kind==='travel'&&!turn.workspace.localOnly&&tripCollection(turn.question)))workspace=prepareQuestion({area:'note',handoff:!!agentConnectionId,text:turn.question,retry:turn.id,retryScope:turn.workspace,channel:turn.channel,
        origin:{noteId:note.id,projectId:studio.work?.owner?.project||note.specProjectId||scheduleBinding?.scope.project,agentConnectionId},context:referenceContext('',turn.reference)});
    }catch(error){notify(message(error),true);return}
    const first=!workspace&&!turn.workspace&&!turn.reference&&!studio.work&&!turn.expansion&&turn.question===studio.seed&&
      studio.turns.at(-1)?.id===turn.id&&!studio.turns.some(t=>t.result);
    ask(flight?'flights':quick?'ideas':turn.workspace&&!workspace&&studio.kind==='travel'?'consult':turn.mode,turn.question,undefined,{
      reference:turn.reference,channel:turn.channel,workspace,interpret:turn.interpret,reuse:turn.reuse,
      updateView:turn.updateView,expandIdeas:turn.expansion,suggestProject:first&&!scheduleBinding?suggestProject(api):undefined});
  };
  const vote=(v:'up'|'down')=>void editStudio(note.id,(_,s)=>{
    const t=s.turns.find(t=>t.id===turn.id);
    if(t)t.feedback=t.feedback===v?undefined:v;
  },true).catch(e=>notify(message(e),true));
  const replyTools=receipt&&s&&!typing&&<div className="qds-reply-tools" data-slot="streaming-response-actions">
        <PageReply text={receipt.work?.answer||receipt.shape.answer} from={{turnId:turn.id}}/><SaveReply turn={turn}/>
        {latest&&following&&!turn.direct&&!turn.impact&&turn.applied&&<button type="button" title="根据后续材料核对笔记" disabled={busy} onClick={()=>following.start()}><Icon name="clock" size={14}/>持续跟进</button>}
        <CopyAction label={slide?'复制 SVG 源码':undefined} value={()=>slide?.source??s.answer}/>
        {!turn.impact&&!turn.imageCount&&<RetryAction disabled={busy} onRetry={retry}/>}
        <button type="button" aria-label="有帮助" title="有帮助" aria-pressed={turn.feedback==='up'} onClick={()=>vote('up')}><Icon name="thumb-up" size={14}/></button>
        <button type="button" aria-label="没帮助" title="没帮助" aria-pressed={turn.feedback==='down'} onClick={()=>vote('down')}><Icon name="thumb-down" size={14}/></button>
      </div>;
  return <article className="qds-turn" id={side?side.id+'-reply-'+turn.id:undefined} tabIndex={side?-1:undefined}>
    {turn.flight?.afterPlan?<p className="qds-meta">接着查航班</p>:
      <div className="qds-me">{turn.reference&&<ReferencePreview value={turn.reference}/>}{!!turn.imageCount&&<small>{turn.originalId?'素材':'时刻表'} · {turn.imageCount} 张</small>}<TurnQuestion note={note} turn={turn}/></div>}
    {turn.dialogue&&replies?.map(({question,answer},i)=><div className="qds-me" key={i}><small>{question}</small>{answer}</div>)}
    {turn.dialogue&&issue&&<p className="qds-meta" role="status">{issue}</p>}
    {side&&<ImpactFindings check={side.check} turn={turn}/>}
    {early&&!receipt&&!live&&<div className="qds-trip-outline-answer">
      <ResultMarkdown text={early.shape.answer}/>
      {latest&&!turn.stopped&&<ChatOutline turnId={turn.id}/>}
    </div>}
    {live&&p?.planning&&!receipt?<div className="qds-progress">
      <Author name={p.provider} connection={turn.agentConnectionId}/>
      <PlanProgress compact progress={p} saved={turn.candidates} paused={live.cancelled} filled={filled}/>
      {!!draftCount&&!turn.dismissed&&!live.cancelled&&<button type="button" className="qds-proposal"
        onClick={()=>preview(turn)}>查看 {draftCount} 天行程<Icon name="chevron-right" size={14}/></button>}
      {live.background&&<button type="button" className="qds-text" disabled={live.cancelled}
        onClick={()=>void stopStudio(note.id,turn.id).catch(e=>notify(message(e),true))}>停止核对</button>}
    </div>:live&&p&&!receipt?<div className="qds-progress" aria-busy="true">
      <Author name={p.provider} connection={turn.agentConnectionId}/>
      {flightSearch?<FlightWebSearch searching startedAt={turn.at} cards={p.flightCards} summary={p.flightSummary} label="正在用 Ego Lite 查航班"/>:
        <WebSearch startedAt={turn.at} rows={p.preview?.catalog?.outline?p.sources:p.preview?.shape.sources??p.sources} searching={activity?.looking&&!outline} defaultOpen={activity?.looking&&!outline}
          label={activity?.looking?[activity.label,activity.detail].filter(Boolean).join(' · '):undefined}/>}
      {flightSearch&&!!p.flightCards?.length&&<TravelFlightList cards={p.flightCards} inline/>}
      {p.update&&!p.text&&!live.cancelled&&<p className="qds-meta" role="status">{p.update}</p>}
      {pinned}
      {!p.text&&early&&<ResultMarkdown text={early.shape.answer}/>}
      {p.text&&<StreamingResponse text={p.text} className="qds-stream" active={!live.cancelled&&!live.background}><ResultMarkdown text={streamingMarkdownPreview(p.text)}/></StreamingResponse>}
      {early&&latest&&!turn.stopped&&!live.cancelled&&<ChatOutline turnId={turn.id}/>}
      {turn.mode==='ideas'&&p.stage==='searching'&&!outline&&!p.text&&!p.ideas?.length&&!turn.candidates&&!live.cancelled&&<PreviousIdeas question={turn.question}/>}
      {live.background&&turn.mode==='plan'?
        active&&<button type="button" className="qds-text" onClick={()=>go(studio.planning?'schedule':'body')}>
          {studio.planning?'行程已采用，可继续查交通':'查看正文'} <Icon name="arrow-right" size={14}/></button>:
        pinned?null:turn.candidates&&(live.background||turn.mode==='ideas'||turn.dialogue)?<Responses result={turn.candidates} turn={turn}/>:turn.mode==='ideas'&&(!turn.dialogue||!p.text)&&<IdeaText/>}
      {!flightSearch&&(!activity?.looking||live.background)&&<div className={live.background?'qds-status qds-actions':'qds-status'}>{!activity?.looking&&<StudioStatus job={live} turn={turn}/>}
        {live.background&&<button type="button" className="qds-text" disabled={live.cancelled}
          onClick={()=>void stopStudio(note.id,turn.id).catch(e=>notify(message(e),true))}>{turn.candidates?.catalog?.ready?'停止建议':turn.dialogue?'停止同步':'停止补充'}</button>}
      </div>}
      {turn.mode==='plan'&&turn.candidates&&!turn.applied&&!turn.dismissed&&!live.cancelled&&<button type="button" className="qds-proposal"
        onClick={()=>preview({...turn,result:turn.candidates})}>查看 {turn.candidates.shape.days.length} 天建议 · 实景图补充中<Icon name="chevron-right" size={14}/></button>}
      {!!p.outline?.length&&!(live.background&&turn.mode==='plan')&&<details className="qds-sources">
        <summary>{draftDayLabel(p)}</summary>
        {p.outline.map((v,i)=><p key={i}>{i+1}　{v}</p>)}</details>}
    </div>:receipt&&s?<div className="qds-answer" data-fresh={fresh.current||undefined}>
      <Author name={receipt.stats[0]?.provider??(receipt.catalog?.local||receipt.catalog?.reused?catalogSource(receipt.catalog):receipt.mode==='flights'&&s.flightCards?.length?'Ego Lite':undefined)} turn={turn}/>
      {s.flightCards?.length?<FlightWebSearch rows={s.sources} cards={s.flightCards}/>:!receipt.catalog?.outline&&<WebSearch rows={s.sources}/>}
      {pinned}
      {pendingDays?<><p>本轮只填入了前 {turn.filledDays} 天。后续安排保留为建议，当前行程不变。</p>
        <details className="qds-sources"><summary>查看建议说明和核对进度</summary>
          {replyText}{receipt.planning&&<PlanChecks value={receipt.planning}/>}
        </details></>:replyText}
      {!typing&&<>
      {turn.media?.photoBrief&&<PhotoBriefSources note={note} turn={turn}/>}
      {outline&&latest&&!turn.stopped&&<ChatOutline turnId={turn.id}/>}
      {!pendingDays&&receipt.planning&&<PlanChecks value={receipt.planning}/>}
      {receipt.unstructured&&<p className="qds-meta">已保留原回复，这次未生成结构化卡片。</p>}
      {!!turn.findings?.length&&<details className="qds-finding-reply"><summary>{findingSummary(turn.findings)}</summary><TripFindingList turn={turn}/></details>}
      {!doc&&turn.mode==='consult'&&<TripChoices turn={turn}/>}
      {doc?<button type="button" className="qds-receipt" onClick={()=>active&&!pendingDays?go(turn.mode==='plan'&&studio.planning?'schedule':'body'):show(true)}>
        <span className="qds-visual" data-trip={!!s.days.length}>
          <span className="qds-page"><Icon name={s.days.length?'map':'box'} size={14}/><strong>{s.title||note.title}</strong><i/><i/><i/></span>
        </span>
        <span><small>{s.days.length?(active&&!pendingDays?'已填入行程 · ':'行程建议 · ')+s.days.length+' 天 · '+s.days.reduce((n,d)=>n+d.events.length,0)+' 项活动':'可编辑文档'}</small>
          <b>{s.title||note.title}</b>{!pendingDays&&(!s.days.length||!s.answer)&&<span className="qds-brief">{s.answer||s.document?.slice(0,88)}</span>}
          <em>{pendingDays?'查看建议':active?turn.mode==='plan'&&studio.planning?'查看行程':'打开正文':turn.applied?'回看这版':s.days.length?'查看并选择':'预览新稿'} <Icon name="external" size={12}/></em></span>
      </button>:receipt.catalog?.outline||pinned?null:written.length&&(s.places.length||s.legs.length)?<details className="qds-sources">
        <summary>参考地点与交通</summary><Responses result={receipt} turn={turn}/></details>:<Responses result={receipt} turn={turn}/>}
      {active&&turn.mode==='plan'&&!!s.days.length&&<ItineraryMaps/>}
      {(receipt.catalog||receipt.reviewTimedOut)&&<CatalogStatus result={receipt}/>}
      {!doc&&!!remainingReview(receipt).length&&<button className="qds-text" type="button" onClick={()=>go('sources')}><Icon name="clock" size={13}/>查看时段依据</button>}
      {!doc&&!!checks?.length&&<details className="qds-sources"><summary>还需确认</summary>{checks.map((x,i)=><p key={i}>{x}</p>)}</details>}
      {!showFollowUp&&replyTools}
      </>}
    </div>:showFollowUp?null:<div className="qds-interrupted">
      {turn.candidates?.planning&&<PlanProgress paused saved={turn.candidates} filled={filled}/>}
      {turn.mode!=='plan'&&turn.candidates&&<Responses result={turn.candidates} turn={turn}/>}
      <p>{answered?'这次未发送。下方已有重试后的回复。':legacyAccountError
        ?'上次未能确认 Codex 账户，消息未发送。点「重试」会重新核对账户并发送原话。'
        :turn.error||'上次整理中断，原话已保留。'}</p>
      <InterruptedContent noteId={note.id} turn={turn}/>
      {answered?null:turn.originalId?<button className="qds-action" type="button" onClick={()=>go('sources')}>重新选择素材</button>:turn.imageCount?<button className="qds-action" type="button" onClick={()=>go('traffic')}>重新选择图片</button>:
        <button type="button" className="qds-action" disabled={busy} onClick={retry}>{resume?'从第 '+(resume.shape.days.length+1)+' 天继续排':'重试'}<Icon name="refresh" size={14}/></button>}</div>}
    {(showFollowUp||visible&&turn.dialogue&&live&&!receipt&&!live.cancelled)&&
      <StudioQuestionSlot id={turn.id} followUp={followUp} canReply={!!receipt&&!busy&&latest}
        onReply={values=>{
          if(!followUp||!latest||busy||!receipt)return;
          if(!values.length){
            void editStudio(note.id,(_,current)=>{
              const last=current.turns.at(-1);
              if(last?.id!==turn.id||last.result?.followUp?.id!==followUp.id||!sameTripRequest(current,last))
                throw Error('问题已更新，请查看最新对话。');
              last.skippedFollowUp=true;
            },true).catch(e=>notify(message(e),true));
            return;
          }
          const text=values.map(v=>v.value).join('\n');
          ask('consult',text,undefined,{replyTo:{turnId:turn.id,formId:followUp.id,indices:values.map(v=>v.index)}});
        }}/>}
    {latest&&turn.dialogue&&<GooglePlaces request={turn.id}/>}
    {showFollowUp&&replyTools}
    {review&&<Draft turn={turn} close={()=>show(false)}/>}
  </article>;
}
export function StudioChat({notes,hidden,job,close,quote,clear,manage,flush,openNote}:{openNote:(id:string,guide?:string)=>void;flush:FormatSource['flush'];manage:(q:string)=>void;notes:KnowledgeNote[];hidden:boolean;job:Job;close:()=>void;quote:string;clear:()=>void}){
  const {studio,ask,go,notify,note,addMaterial,collectText,jobs,scheduleBinding}=useStudio();
  const projectId=studio.work?.owner?.project||note.specProjectId||scheduleBinding?.scope.project;
  const [text,change]=useState('');
  const {api,projectSnapshots,refreshProjects,toast}=useWorkdeck();
  const [channel,setChannel]=useState<ChatChannel>();
  const [direct,setDirect]=useState(false);
  const pick=(value?:ChatChannel,raw=false)=>{setChannel(value);setDirect(raw)};
  const [progress,write]=useState<'project'|{text:string;original?:boolean}>();
  const side=useSidebar();
  const ownField=useRef<HTMLTextAreaElement>(null);
  const decision=useRef<ProjectReply>(null);
  const field=side?.field??ownField;
  const pasted=useNotePaste(field,s=>notify(s,true));
  const reference=side?.reference;
  const prepareQuestion=useWorkspaceRequest();
  const recipient=useChatSelection(),agentConnectionId=recipient?.connection;
  const following=useFollowing();
  const conversation=useMemo(()=>scheduleConversation(studio,scheduleBinding),[studio,scheduleBinding]);
  const {auto,route,purpose,reuse,follow}=studioInput(text,{studio:conversation,selected:channel,images:!quote&&!reference?pasted.draft?.images:undefined,direct});
  const travel=!direct&&route.channel==='travel',busy=!!job;
  const {thread,latest,jump}=useReplyScroll(studio.turns.at(-1)?.id,hidden||!!side?.selected);
  const visible=!hidden&&!side?.selected;
  const plainTrip=studio.kind==='travel'&&visible&&!direct&&!pasted.has&&!quote&&!reference&&(!channel||channel==='travel');
  const question=plainTrip?text.trim():'';
  const search=useTripSearch(question);
  const clearSent=()=>change(current=>current===text?'':current);
  const book=usePageComposer(prompt=>{
    if(text.trim()||quote||reference)notify('输入框里已有草稿，已为你保留。');
    else{change(prompt);pick(undefined)}
    field.current?.focus();
  });
  const pageInput=book?.page&&!direct&&!quote&&!reference&&!requiresLocalHandling(text)&&channel!=='travel';
  const linkOnly=/^https?:\/\/\S+$/i.test(question)&&!requiresLocalHandling(question);
  const replies=useMemo(()=>studio.turns.map(t=><Reply key={t.id} turn={t}
    onWrite={()=>field.current?.focus()} visible={visible} live={jobs?.find(j=>j.id===t.id)}/>),[studio.turns,field,visible,jobs]);
  function openProgress(){
    const {choices}=progressSuggestions(notes,projectSnapshots);
    const body=progressText(text);
    const prior=body?'':previousProgress(studio,choices);
    if(!choices.length||!prior&&!body){write('project');return}
    write({text:prior||body,original:!!prior});
  }
  const linked=()=>{change('');write(undefined)};
  const send=(action?:StudioMode)=>{
    if(!action&&pageInput&&book){
      const q=pasted.has?pasted.question(text.trim()):text.trim();
      if(!q||busy)return;
      const prior=!pasted.has&&!channel?failedNoteTurn(conversation,q):undefined;
      const retry=prior?.page?.id===book.page?.id&&prior?.page?prior:undefined;
      latest();side?.chat();
      void book.ask(retry?.question??q,{agentConnectionId,agentAutomatic:recipient?.reset,channel:retry?.channel??channel,
        continuation:retry?{turnId:retry.id,text:q}:undefined,paste:pasted.draft,media:retry?.media,
        onSaved:()=>{clearSent();pasted.clear();pick(undefined)}}).catch(book.fail);
      return;
    }
    if(!action&&search.mapShare){search.dispatch(clearSent);return}
    if(pasted.has){
      if(busy)return;
      const raw=direct&&!quote&&!reference;
      const content=pasted.question(raw?text:[quote&&'引用正文「'+quote+'」',text.trim()].filter(Boolean).join('\n'));
      latest();
      ask('note',content,undefined,{paste:pasted.draft,photoBrief:purpose,reference,direct:raw,explicitDirect:raw,channel:raw||purpose==='notes'?undefined:purpose??channel,
        onSaved:()=>{
          change(current=>current===text?'':current);pasted.clear();
          side?.attach(current=>current===reference?undefined:current);
          clear();pick(undefined);
        }});
      return;
    }
    const choice=action||(reference?'note':
      quote&&(route.mode==='ideas'||route.mode==='flights')?'consult':route.mode);
    const q=text.trim()||(choice==='write'?'把对话和我的想法整理成一篇完整文档。':
      choice==='plan'?'结合我的想法和已选地点给出逐日行程建议，核对路线、费用和衔接。':
      choice==='explore'?'根据我想玩的，找 6 个值得去的地点，带上真实照片和玩法。':'');
    if(!q||busy){field.current?.focus();return}
    const onlyText=!action&&!quote&&!reference;
    const replyDirect=()=>{
      latest();
      ask('note',text,undefined,{direct:true,explicitDirect:direct,onSaved:()=>{
        change(current=>current===text?'':current);pick(undefined);
      }});
    };
    if(onlyText&&direct&&!isLocalOnly(q))return replyDirect();
    if(onlyText&&linkOnly){collectText(q,clearSent);return}
    if((onlyText||action==='explore')&&search.route){
      latest();search.dispatch(()=>{clearSent();pick(undefined)});return;
    }
    if(onlyText&&follow&&following&&!pasted.has&&!requiresLocalHandling(q)){
      following.start({intent:follow,saved:()=>change(current=>current===text?'':current)});
      return;
    }
    const prior=onlyText&&!direct&&!channel?failedNoteTurn(conversation,q):undefined;
    if(prior&&!prior.page){
      latest();
      ask(prior.mode,prior.question,undefined,{...resumeSubmission(prior,q),
        onSaved:()=>{change(current=>current===text?'':current);pick(undefined)}});
      return;
    }
    if(onlyText&&!direct&&!channel&&decision.current?.receive(q,()=>change(current=>current===text?'':current)))return;
    if(onlyText&&!direct&&!channel&&studio.kind==='note'&&!isLocalOnly(q)&&progressCommand(q)){openProgress();return}
    if(onlyText&&!direct&&!channel&&!route.stage&&studio.kind==='note'&&!isLocalOnly(q)&&suggestsWork(q)){manage(q);return}
    const next=onlyText&&channelSwitch(q);
    if(next){pick(next==='auto'?undefined:next);change('');field.current?.focus();return}
    const currentTrip=usesCurrentTrip(studio,q,choice);
    let workspace;
    try{
      workspace=prepareQuestion({area:'note',handoff:!!agentConnectionId,text:q,origin:{noteId:note.id,projectId,agentConnectionId},
        parent:conversation.turns.at(-1)?.id,channel,context:referenceContext(quote,reference),
        explicitOnly:!!action||!!reference||!!quote&&!!scheduleBinding||currentTrip||reuse});
    }catch(error){notify(message(error),true);return}
    const sources=currentTrip?undefined:writingSources(api,text,projectId);
    const plain=!scheduleBinding&&onlyText&&!channel&&!workspace&&!sources&&!needsGuidance(q)&&plainStudioChat(q,studio,route);
    if(plain&&!agentConnectionId&&!recipient?.reset)return replyDirect();
    const content=[quote&&'引用正文「'+quote+'」',q].filter(Boolean).join('\n');
    if(content.length>6000){notify('引用和问题合计请控制在 6000 字以内。',true);return}
    latest();
    const interpret=onlyText&&!workspace&&!plain?studioIntent(q,conversation,route,channel,projectId):undefined;
    ask(workspace?'note':choice,content,undefined,{reference,workspace,interpret,channel:onlyText?route.channel:undefined,
      ...onlyText&&!workspace&&reuse&&{reuse:true},
      suggestProject:onlyText&&!workspace&&!studio.work&&!scheduleBinding&&!sources?suggestProject(api):undefined,
      sources,onSaved:()=>{
      change(current=>current===text?'':current);
      side?.attach(current=>current===reference?undefined:current);
      clear();pick(undefined);
    }});
  };
  useLayoutEffect(()=>{if(quote)field.current?.focus()},[quote]);
  const materialCount=studio.clips.length+(studio.collected?.filter(c=>!c.archived).length??0);
  const materials=<button type="button" className="qds-text" onClick={()=>go('sources')}><Icon name="attachment" size={14}/>素材{materialCount?' '+materialCount:''}</button>;
  const collapse=<button type="button" className="qds-icon" onClick={close} aria-label={side?'收起侧栏':'收起一起梳理'} title="收起侧栏"><Mark name="panel" size={15}/></button>;
  return <aside className="qds-chat" aria-label={side&&!side.travel?'批注与对话':'一起梳理'} hidden={hidden}>
    {side?<NoteSidebarHead extra={studio.kind==='travel'?undefined:materials} close={collapse} busy={busy}/>:
      <div className="qds-chat-head"><Icon name="message" size={17}/><b>一起梳理</b>{materials}{collapse}</div>}
    <div className="qds-thread" ref={thread} tabIndex={-1} hidden={side?.selected} role={side?'tabpanel':undefined}
      id={side?side.id+'-chat':undefined} aria-labelledby={side?side.id+'-tab-chat':undefined}><div>
      {!!(note.expansions.length||note.records?.length)&&<button className="qds-past qds-action" type="button" onClick={()=>go('sources')}>
        <Icon name="message" size={14}/>原笔记 · {[note.expansions.length?note.expansions.length+' 轮问答':'',note.records?.length?note.records.length+' 条摘录':''].filter(Boolean).join('、')} <Icon name="chevron-right" size={13}/>
      </button>}
      {replies}
      {studio.kind==='travel'&&<RecentTripMaterial/>}
      {studio.turns.at(-1)?.projectProposal&&<ProjectChoice key={studio.turns.at(-1)?.id} ref={decision}
        note={note} busy={busy} composing={!!(text.trim()||reference||quote||pasted.has)} flush={flush} openNote={openNote} focus={()=>field.current?.focus()}/>}
      {side?.hasTasks&&<ChatTasks latest={latest}/>}
      {!studio.turns.length&&!side?.hasTasks&&!hidden&&!side?.selected&&!busy&&
        <NoteChatIntro travel={studio.kind==='travel'}/>}
    </div></div>
    <div className="qds-quick-tools" data-idle={studio.kind==='travel'&&!text&&!channel&&!direct&&!reference&&!quote&&!side?.selected||undefined}>
      {!reference&&!side?.selected&&<ChannelPicker selected={channel} suggested={auto.channel}
        direct={direct} canDirect={!quote} pick={(value,raw)=>{pick(value,raw);field.current?.focus()}}/>}
      {jump}
    </div>
    {progress==='project'?<ProgressDialog origin={{kind:'note',noteId:note.id}} projects={projectSnapshots} notes={notes}
      initialText={progressText(text)} onDismiss={()=>write(undefined)}/>
      :progress&&<div className="qd-writing"><NoteProgress notes={notes} initial={progress} linkOnly noteId={note.id}
        title={progress.original?'来自这篇笔记的原话':undefined} close={()=>write(undefined)}
        save={async(entry,id)=>{
          const {title}=await appendSelectedProgress(api,entry,id,note.id);
          linked();
          toast('进展已追加到「'+title+'」');
          await refreshProjects().catch(()=>toast('请重新打开项目查看最新进展。','error'));
        }}/></div>}
    <form className="qds-compose" data-slot="prompt-box" {...studio.kind==='note'?pasted.drop:{}} onSubmit={e=>{e.preventDefault();send()}}>
      {pageInput&&<PagePrompt/>}
      {reference&&<ReferencePreview value={reference} remove={()=>side.attach(undefined)}/>}
      {quote&&<button type="button" className="qds-quote" onClick={clear} aria-label="移除选段">{quote.slice(0,60)} <Icon name="close" size={13}/></button>}
      {pasted.tray}
      {search.route&&<span className="qds-route-intent" role="status"><Icon name="map" size={14}/>{search.route.join(' → ')} · 沿线找地点</span>}
      {search.mapShare?<button className="qds-quote" type="button" onClick={()=>search.dispatch(clearSent)}>
        <Icon name="map" size={14}/> 预览地图链接 <Icon name="chevron-right" size={14}/></button>:
      (linkOnly||travel&&!pasted.has&&!quote&&!reference&&!!tripShare(text))&&
        <button className="qds-quote" type="button" onClick={()=>collectText(text.trim(),()=>change(current=>current===text?'':current))}>
          <Icon name="link" size={14}/> 识别链接中的地点，添加到本次旅行 <Icon name="chevron-right" size={14}/></button>}
      <PromptField nativeDraft onPaste={e=>{
        const clip=e.clipboardData.getData('text/plain');
        if(!e.clipboardData.files.length&&(plainTrip&&mapShareOnly(clip)||travel&&tripShare(clip)))return;
        pasted.paste(e);
      }} hints={pageInput||quote||reference||side?.selected?undefined:studio.kind==='travel'?['记想法、搜地点，或贴攻略链接…','说说路线，或问问时间够不够…']:['把这一段整理成清单…','还想补充哪些细节？']} ref={field} value={text}
        onChange={e=>{
          change(e.target.value);
          if(!travel&&!busy&&e.target.value.trim()&&!isLocalOnly(e.target.value)&&!(plainTrip&&mapShareOnly(e.target.value)))
            prepareConversation(projectId,'studio',agentConnectionId);
        }} rows={1} maxLength={6000}
        placeholder={pageInput?'这一页想怎么改？':direct&&!quote&&!reference?'只发原话，沿用本篇直接对话…':reference?.kind==='annotation'?'围绕这条批注，问问 Agent…':reference?.kind==='message'?'围绕这段对话追问…':reference?'想怎么修改这段原文？':side?.selected?'直接提问，或选中正文带到对话…':studio.kind==='travel'?'继续说说你的想法…':'选一段修改，或补充新想法…'} aria-label="继续梳理"
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat)send()}}}/>
      <div className="qds-actions">
        <ChatAgent raw={direct}/>
        <button type="button" className="qds-icon" aria-label="添加素材" title="添加素材" onClick={addMaterial}><Icon name="plus" size={17}/></button>
        {studio.kind==='note'&&pasted.upload}
        {!pasted.has&&<ComposeAs send={send} seed={text} sent={()=>{change('');clear();pick(undefined)}}/>}
        <PromptButton type={busy?'button':'submit'} className="qr-primary-action" stopping={busy} size={17}
          disabled={busy?job.cancelled:!text.trim()&&!pasted.has} aria-label={busy?'停止生成':'发送'} title={busy?'停止生成':undefined}
          onClick={busy?()=>void stopStudio(note.id).catch(e=>notify(message(e),true)):undefined}/>
      </div>
    </form>

  </aside>;
}
