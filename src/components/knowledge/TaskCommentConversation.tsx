import {useMemo} from 'react';
import {fareReferences} from '../../data/receiptFlightResults';
import {needsFlightFormat} from '../../data/flightReplyFormats';
import {ProjectSpaceTaskComposer} from '../../../ui/workbench/ProjectSpaceTaskComposer';
import {buildProjectBranches} from '../../data/projections/projectBranches';
import {projectSpaceTaskActivity} from '../../data/projections/projectSpaceTaskActivity';
import type {confirmableNoteReply,NoteReceipt} from '../../data/noteReceipts';
import type {Snapshot} from '../../data/types';
import {ResultContent} from '../results/ResultDocument';
import {TravelReceiptContent} from './TravelReceiptContent';
import {ReplyConfirmation} from './NoteReceiptDetails';

const checkFlights={icon:'airplane' as const,label:'补查具体航班',
  text:'请按原问题的日期和路线补查具体航班，列出各程的航空公司、航班号、当地起降时间，以及每个方案的对应价格、币种和来源。'};
const formatFlight={icon:'airplane' as const,label:'请 Agent 整理成航班卡',
  text:'请把上一条回复中已有的航班信息整理成航班卡，保留各方案的去返程、票价口径和来源。未明确的部分请标注待核对。'};

export function TaskCommentConversation({project,row,reply}:{project:Snapshot;row:NoteReceipt;reply:ReturnType<typeof confirmableNoteReply>}) {
  const branch=useMemo(()=>buildProjectBranches(project).find(item=>item.taskId===row.taskId && item.itemId===row.itemId),
    [project,row.taskId,row.itemId]);
  const turns=useMemo(()=>projectSpaceTaskActivity(project,row.taskId,row.itemId).filter(event=>
    event.at>row.at && (event.kind==='submission' || event.kind==='reply' || event.kind==='delivery')),
    [project,row.taskId,row.itemId,row.at]);
  const suggestion=useMemo(()=>{
    const latest=turns.at(-1);
    if(latest && latest.kind!=='reply' && latest.kind!=='delivery')return;
    const message=latest?.body ?? row.text;
    const request=[row.title,row.travelRequest,latest?.travelRequest].filter(Boolean).join(' ');
    const cards=latest?latest.travelCards:row.travelCards;
    const flights=cards?.filter(card=>card.kind==='flights');
    const references=flights?.some(card=>card.references?.length);
    if(!message.trim() && references && !flights?.some(card=>card.offers?.length))return checkFlights;
    if(!needsFlightFormat(request,message,cards))return;
    return references || (!flights?.length && fareReferences(message).length)?checkFlights:formatFlight;
  },[turns,row]);
  return <section className="qn-comment-chat" aria-label="批注对话">
    {reply && <ReplyConfirmation project={project} row={row} reply={reply}/>}
    {turns.map(turn=><section className="qn-comment-turn" key={turn.id}>
      <h3>{turn.actor==='user'?'我':turn.title}</h3>
      {turn.kind==='reply' || turn.kind==='delivery'
        ? <TravelReceiptContent reply={{...turn,title:row.title,projectId:row.projectId,taskId:row.taskId,
            replyTurn:turn.replySource && {...turn.replySource,confirmed:false}}} body={turn.body ?? ''}>
            {turn.body && <ResultContent text={turn.body} runId={turn.runId}/>}
          </TravelReceiptContent>
        : turn.body && <ResultContent text={turn.body} runId={turn.runId}/>}
      {!!turn.files?.length && <p>{turn.files.map(file=>file.name).join('、')}</p>}
      {turn.status && <small>{turn.status}</small>}
    </section>)}
    {branch && !branch.task.manualClosure && <ProjectSpaceTaskComposer key={branch.key} branch={branch} comment suggestion={suggestion}/>}
  </section>;
}
