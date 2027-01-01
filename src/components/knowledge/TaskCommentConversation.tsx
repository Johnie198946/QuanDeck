import {ChatAgentScope,taskRecipient} from '../chat/ChatAgent';
import {ReplyAgent} from '../ui/ReplyAgent';
import {isStayList} from '../../data/maps/stayInfo';
import {useLayoutEffect,useMemo,useState,type ReactNode} from 'react';
import {useTaskAgents} from '../projects/useTaskAgents';
import {taskHandoffAction,currentTaskExecution,sendProjectSpaceTaskInput} from '../../data/projectTaskInput';
import {createPortal} from 'react-dom';
import {ChatUserMessage,ChatRevisionQuote,ChatAssistantMessage} from '../../../ui/workbench/ChatMessages';
import {fareReferences,isFlightQuery} from '../../data/receiptFlightResults';
import {needsFlightFormat} from '../../data/flightReplyFormats';
import {ProjectSpaceTaskComposer,type TaskDraftFocus} from '../../../ui/workbench/ProjectSpaceTaskComposer';
import {buildProjectBranches} from '../../data/projections/projectBranches';
import {useTaskQuestions} from '../chat/useTaskQuestions';
import {projectSpaceTaskActivity} from '../../data/projections/projectSpaceTaskActivity';
import type {NoteReceipt} from '../../data/noteReceipts';
import type {Snapshot} from '../../data/types';
import {ResultContent} from '../results/ResultDocument';
import {TravelReceiptContent} from './TravelReceiptContent';

const moreStays={icon:'bed' as const,label:'多找几家旅馆',
  text:'沿用这次的日期、人数、预算和交通要求，补充到 3–5 家不同旅馆。比较客房风格和实拍、天然温泉、早晚餐、接送与总价。若没有足够符合条件的选择，请说明差距，另列备选。'};
const checkFlights={icon:'airplane' as const,label:'查看当天全部航班',
  text:'请用浏览器打开订票页，按原需求的日期和航线查价，把当天各程能查到的全部航班列出来，包括暂无报价的班次。请标出我提到的航司，列明航空公司、航班号、当地起降时间、票价、币种及来源。若只查到部分班次，请说明覆盖范围。'};
const formatFlight={icon:'airplane' as const,label:'请 Agent 整理成航班卡',
  text:'请把上一条回复中已有的航班信息整理成航班卡，保留各方案的去返程、票价口径和来源。未明确的部分请标注待核对。'};

function revisionText(text:string){return '请以我修改后的内容为准，继续完善。\n\n'+text;}

export function TaskRequestMessage({id,text,revision,after}:{id:string;text?:string;revision?:string;after?:ReactNode}){
  const prefix=revision&&revisionText(revision);
  // Show the saved revision once, followed by the user's actual instruction.
  // If the copy changed, retain the entire submitted message verbatim.
  const quoted=prefix&&(text===prefix||text?.startsWith(prefix+'\n\n'));
  return <ChatUserMessage sourceId={id} after={after} before={quoted&&revision?<ChatRevisionQuote text={revision}/>:undefined}>
    {quoted&&prefix?text?.slice(prefix.length).trimStart():text}
  </ChatUserMessage>;
}

import {useWorkdeck} from '../../state/WorkdeckContext';

function Resend({project,row,id}:{project:Snapshot;row:NoteReceipt;id:string}){
  const {api,refreshProjects}=useWorkdeck();
  const [pending,wait]=useState(false),[error,fail]=useState('');
  if(api.mode!=='live')return null;
  async function send(){
    if(pending)return;
    wait(true);fail('');
    try{
      const execution=currentTaskExecution(project,row.taskId,row.itemId).identity;
      await sendProjectSpaceTaskInput(api,row.projectId,row.taskId,row.itemId,id,execution);
    }catch(e){fail(e instanceof Error?e.message:'未能发送。')}
    finally{await refreshProjects().catch(()=>fail('尚未刷新回执，请重新打开检查。'));wait(false)}
  }
  return <><button className="qnr-retry" type="button" disabled={pending} onClick={()=>void send()}>{pending?'核对中…':'重试这条追问'}</button>
    {error&&<small role="alert">{error}</small>}</>;
}

export function TaskCommentConversation({project,row,revision,tail,focusDraft,askButton}:{askButton?:React.RefObject<HTMLButtonElement|null>;focusDraft?:React.Ref<TaskDraftFocus>;project:Snapshot;row:NoteReceipt;revision?:string;tail:HTMLElement|null}) {
  const branch=useMemo(()=>buildProjectBranches(project).find(item=>item.taskId===row.taskId && item.itemId===row.itemId),
    [project,row.taskId,row.itemId]);
  const {available}=useTaskAgents(project);
  const [pick,choose]=useState<{session:string;id:string}>();
  const session=branch?.row.session;
  const selected=pick&&pick.session===session?.id?pick.id:'';
  const recipient=branch&&session&&!session.runtime?.parallelGroupId&&taskHandoffAction(project,branch)
    ? taskRecipient(project,available,session.agentId,selected,id=>choose({id,session:session.id})):undefined;
  const activity=useMemo(()=>projectSpaceTaskActivity(project,row.taskId,row.itemId).filter(event=>
    // The ledger can register the same artifact after its reply arrived.
    // Match its version, never the wording of a genuinely separate follow-up.
    event.at>row.at && !(row.entry?.artifactId&&event.delivery?.artifact?.id===row.entry.artifactId) &&
    (event.kind==='submission' || event.kind==='delivery' || event.kind==='reply' && !event.relay)),
    [project,row.taskId,row.itemId,row.at,row.entry?.artifactId]);
  const {events:turns,ask}=useTaskQuestions(JSON.stringify([row.projectId,row.taskId,row.itemId,row.at]),activity);
  const suggestion=useMemo(()=>{
    if(revision)return {icon:'pencil' as const,label:'带上我的修改',quote:revision,
      text:revisionText(revision)};
    const latest=activity.at(-1);
    if(latest && latest.kind!=='reply' && latest.kind!=='delivery')return;
    const message=latest?.body ?? row.text;
    const request=[row.title,row.travelRequest,latest?.travelRequest].filter(Boolean).join(' ');
    const cards=latest?latest.travelCards:row.travelCards;
    if(cards?.some(card=>card.kind==='places' && card.places.length<3 && isStayList(card)))return moreStays;
    const flights=cards?.filter(card=>card.kind==='flights');
    if(flights?.some(card=>card.references?.length || card.offers?.length))return checkFlights;
    if(!isFlightQuery(request) || !message.trim())return;
    if(!needsFlightFormat(request,message,cards) || fareReferences(message).length)return checkFlights;
    return formatFlight;
  },[activity,row,revision]);
  useLayoutEffect(()=>{
    if(!tail||turns.at(-1)?.actor!=='user')return;
    const section=tail.closest('.qn-work-result');
    const composer=section?.querySelector('.qn-work-next');
    if(composer?.contains(document.activeElement))
      tail.lastElementChild?.scrollIntoView({block:'nearest'});
  },[turns.at(-1)?.id,tail]);
  return <ChatAgentScope value={recipient}><section className="qn-comment-chat" aria-label="继续追问">
    {tail&&createPortal(turns.map(turn=>{
      const files=turn.files?.map(file=>file.name).join('、');
      const meta=<>{files&&<p>{files}</p>}{turn.status&&<small role="status" className="qn-input-state">{turn.status}</small>}
        {turn.retryable&&turn.inputId&&<Resend project={project} row={row} id={turn.inputId}/>}</>;
      return <div className="qpc-turn" key={turn.id}>
        {turn.actor==='user'?<TaskRequestMessage id={turn.id} after={meta} text={turn.body} revision={revision}/>:
          <ChatAssistantMessage sourceId={turn.id} label={turn.title} avatar={<ReplyAgent provider={turn.tool} agent={project.agents.find(a=>a.id===turn.agentId)}/>}>
            <TravelReceiptContent reply={{...turn,title:row.title,projectId:row.projectId,taskId:row.taskId,
              replyTurn:turn.replySource && {...turn.replySource,confirmed:false}}} body={turn.body ?? ''}>
              {turn.body && <ResultContent text={turn.body} runId={turn.runId}/>}
            </TravelReceiptContent>
            {meta}
          </ChatAssistantMessage>}
      </div>;
    }),tail)}
    {branch && !branch.task.manualClosure && !project.collaboration?.tasks[row.taskId]?.archived && <ProjectSpaceTaskComposer key={branch.key} askButton={askButton} focusDraft={focusDraft} branch={branch} ask={ask} comment selectedAgent={selected||undefined} pendingAgentChange={!!selected&&(!recipient||!available.has(selected))} suggestion={suggestion}/>}
  </section></ChatAgentScope>;
}
