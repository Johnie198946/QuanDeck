import {useMemo} from 'react';
import {fareReferences,isFlightQuery} from '../../data/receiptFlightResults';
import {needsFlightFormat} from '../../data/flightReplyFormats';
import {ProjectSpaceTaskComposer} from '../../../ui/workbench/ProjectSpaceTaskComposer';
import {buildProjectBranches} from '../../data/projections/projectBranches';
import {projectSpaceTaskActivity} from '../../data/projections/projectSpaceTaskActivity';
import type {NoteReceipt} from '../../data/noteReceipts';
import type {Snapshot} from '../../data/types';
import {ResultContent} from '../results/ResultDocument';
import {TravelReceiptContent} from './TravelReceiptContent';

const checkFlights={icon:'airplane' as const,label:'查看当天全部航班',
  text:'请用浏览器打开订票页，按原需求的日期和航线查价，把当天各程能查到的全部航班列出来，包括暂无报价的班次。请标出我提到的航司，列明航空公司、航班号、当地起降时间、票价、币种及来源。若只查到部分班次，请说明覆盖范围。'};
const formatFlight={icon:'airplane' as const,label:'请 Agent 整理成航班卡',
  text:'请把上一条回复中已有的航班信息整理成航班卡，保留各方案的去返程、票价口径和来源。未明确的部分请标注待核对。'};

export function TaskCommentConversation({project,row}:{project:Snapshot;row:NoteReceipt}) {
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
    if(flights?.some(card=>card.references?.length || card.offers?.length))return checkFlights;
    if(!isFlightQuery(request) || !message.trim())return;
    if(!needsFlightFormat(request,message,cards) || fareReferences(message).length)return checkFlights;
    return formatFlight;
  },[turns,row]);
  return <section className="qn-comment-chat" aria-label="批注对话">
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
