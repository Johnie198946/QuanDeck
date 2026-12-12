import { useId, useMemo, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { ActivityReply } from '../../src/components/deck/ActivityReply';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { desktopHost } from '../../src/integration/desktop';
import type { RuntimeCommands } from '../../src/data/runtimeContracts';
import type { Snapshot } from '../../src/data/types';
import { resultExcerpt } from '../../src/data/resultExcerpt';
import { taskResultEntries } from '../../src/data/resultPresentation';
import { ResultReviewEntry } from './ResultReviewEntry';
import { requestedChoices, taskDeliveries } from '../../src/data/projections/projectTaskDeliveries';
import './task-review-panel.css';

export function TaskReviewPanel({snapshot,taskId,itemId,openRelated,showResults}:{snapshot:Snapshot;taskId:string;itemId?:string;openRelated?:(projectId:string,taskId:string)=>void;showResults:(id?:string)=>void}) {
  const [chosen,setChosen]=useState('');
  const rows=useMemo(()=>taskDeliveries(snapshot,taskId,itemId),[snapshot,taskId,itemId]);
  const selected=rows.find(row=>row.id===chosen) ?? rows[0];
  const indexEntry=useMemo(()=>selected?.result ?? (selected?.artifact && taskResultEntries(snapshot,taskId,itemId??null).find(row=>row.record.itemId===itemId && row.artifactId===selected.artifact?.id)),[snapshot,taskId,itemId,selected]);
  const taskTitle=(itemId && snapshot.orchestrations?.[taskId]?.items[itemId]?.title) || snapshot.tasks[taskId]?.title;
  const body=selected?.artifact?.body ?? selected?.result?.record.text;
  const files=selected?.artifact?.attachments ?? selected?.result?.record.attachments ?? [];
  const links=selected?.artifact?.links ?? selected?.result?.record.links ?? [];
  return <section className="qr-task-review" aria-label="任务交付">
    <header><h3><Icon name="box" size={15}/>任务交付</h3>{rows.length>1 &&
      <select aria-label="定位交付版本或回合" value={selected?.id} onChange={event=>setChosen(event.target.value)}
        onKeyDown={event=>{
          if(event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)return;
          if(event.key!=='Home' && event.key!=='End')return;
          event.preventDefault();
          setChosen(rows[event.key==='Home'?0:rows.length-1].id);
        }}>
        {rows.map(row=><option key={row.id} value={row.id}>{row.label} · {row.title}</option>)}
      </select>}</header>
    {selected ? <article>
      <div className="qr-task-delivery-meta"><span>{selected.label}</span><span>{selected.status}</span>
        {!!files.length&&<span>{files.length} 个文件</span>}{!!links.length&&<span>{links.length} 个链接</span>}
      </div>
      {selected.title!==taskTitle && <strong>{selected.title}</strong>}{body&&body.trim()!==selected.title.trim()&&<p>{resultExcerpt(body,135)}</p>}
      <div className="qr-task-results-actions"><ResultReviewEntry snapshot={snapshot} taskId={taskId} itemId={itemId} artifactId={selected.artifact?.id} result={selected.result} openRelated={openRelated}/>
      {indexEntry&&<button type="button" className="qr-task-locate" onClick={()=>showResults(indexEntry.record.id)}>在成果中定位<Icon name="arrow-right" size={13}/></button>}</div>
    </article> : <p className="qr-task-no-result">暂无交付结果</p>}
    <TaskChoiceRequests snapshot={snapshot} taskId={taskId} itemId={itemId}/>
  </section>;
}

export function TaskChoiceRequests({snapshot,taskId,itemId,sessionId,runId}:{
  snapshot:Snapshot;taskId:string;itemId?:string;sessionId?:string;runId?:string;
}) {
  const {api,openSourceSession}=useWorkdeck();
  const group=useId();
  const [expanded,setExpanded]=useState('');
  const pending=useMemo(()=>requestedChoices(snapshot,taskId,itemId).filter(row=>(!sessionId || row.session.id===sessionId) &&
    (!runId || row.session.runtime?.runId===runId)),[snapshot,taskId,itemId,sessionId,runId]);
  const canAnswer=!!desktopHost() || (Reflect.has(api,'controlSession') && typeof (api as Partial<RuntimeCommands>).controlSession==='function');
  return <>{pending.map(({session,requests},index)=><details className="qr-task-choice" key={session.id} open={expanded===session.id}
      onToggle={event=>{if(event.target!==event.currentTarget)return;const open=event.currentTarget.open;
        setExpanded(previous=>open?session.id:previous===session.id?'':previous);}}>
      <summary aria-controls={group+'-'+index}><Icon name="message" size={14}/>等待选择<span>{requests[0].questions?.[0]?.header || requests[0].prompt}</span></summary>
      <div id={group+'-'+index}>{expanded!==session.id ? null : canAnswer ? <ActivityReply session={session} snapshot={snapshot} onOpen={()=>openSourceSession(session.id)}/> :
        <>{requests.map(request=><div key={request.id}>{request.questions?.map(question=><div key={question.id}>
          <strong>{question.question || question.title || request.prompt}</strong>
          {question.options?.length ? <ul>{question.options.map((option,i)=><li key={i}>{option.label}</li>)}</ul> : null}
        </div>)}</div>)}{session.source?.sessionId ? <button type="button" onClick={()=>openSourceSession(session.id)}>打开来源会话<Icon name="arrow-right" size={13}/></button>
          : <small>当前浏览器只能查看这次选择请求。</small>}</>}</div>
    </details>)}
  </>;
}
