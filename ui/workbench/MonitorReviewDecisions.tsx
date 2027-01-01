import { useRef, useState } from 'react';
import { MonitorReviewForm, type ReviewView } from '../../src/components/results/DeliveryReview';
import { ResultReply } from '../../src/components/results/ResultReply';
import { downloadOutputFile } from '../../src/data/outputFiles';
import { resultReplyTarget, rejectedResultReply } from '../../src/data/resultReply';
import { taskResultEntries, type PresentedResult } from '../../src/data/resultPresentation';
import { readableHtmlFeedback } from '../../src/data/htmlAnnotationFeedback';
import { automaticReceiptRepair } from '../../src/data/automaticReceiptRepair';
import { desktopHost } from '../../src/integration/desktop';
import type { Snapshot } from '../../src/data/types';
import type { CollaborationReview } from '../../src/data/collaboration';
import { ReviewNotesContext } from './monitorAnnotations';
import { MonitorDecisionContext } from './monitorDecisionContext';
import './monitor-decisions.css';

function dispatchLabel(s:Snapshot, review:CollaborationReview) {
  if (review.reviewer !== '用户回复成果') return '';
  const submission = s.collaboration?.submissions.find(row => row.id === review.submissionId && row.key === review.key);
  const run = submission?.runId && s.collaboration?.runs[submission.runId];
  if (!run || !run.sessionId) return '尚无原会话送达回执';
  const source = s.sessions[run.sessionId];
  if (!source) return '尚无原会话送达回执';
  const turns = Object.values(s.sessions).filter(session=>session.taskId===source.taskId && session.agentId===run.executor)
    .flatMap(session=>[...(session.previousTurns ?? []),session]).filter(turn => turn.runtime?.projectId === s.project.id &&
    turn.runtime.workItemId===source.runtime?.workItemId &&
    turn.runtime.resultRevision?.sourceSessionId === source.id && turn.runtime.resultRevision.reviewId === review.id);
  if (turns.some(turn => turn.dispatchPhase === 'acknowledged')) return '原会话已接收';
  return turns.some(turn => turn.dispatchPhase === 'submitting' || turn.dispatchPhase === 'unknown')
    ? '正在核对送达回执' : '尚无原会话送达回执';
}

export function MonitorReviewHistory({snapshot,taskKey,artifactId}:{snapshot:Snapshot;taskKey:string;artifactId?:string}) {
  const ledger = snapshot.collaboration;
  const [error,setError] = useState('');
  if (!ledger) return null;
  const submissions = new Map(ledger.submissions.filter(row => row.key === taskKey).map(row=>[row.id,row]));
  const artifacts = new Map(ledger.artifacts.filter(row => row.key === taskKey).map(row=>[row.id,row]));
  const rows = [...ledger.reviews].reverse().flatMap(review => {
    const submission = submissions.get(review.submissionId);
    const artifact = submission && artifacts.get(submission.artifactId);
    if (!artifact || review.key !== taskKey || artifactId && artifact.id !== artifactId) return [];
    return [{review,artifact}];
  });
  if (!rows.length) return null;
  return <section className="qmr-version-records" aria-label="版本记录"><h3>版本记录</h3>
    <ol>{rows.map(({review,artifact})=><li key={review.id}>
      <div><strong>v{artifact.version} · {review.verdict==='accepted'?'已验收':'已退回修改'}</strong>
        <time dateTime={review.at}>{new Date(review.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></div>
      {review.note&&<p>{readableHtmlFeedback(review.note)}</p>}
      {!!review.acknowledgedRemaining?.length && <p>按现状验收，保留事项：{review.acknowledgedRemaining.join('；')}</p>}
      {review.verdict==='needs_changes'&&<small>{dispatchLabel(snapshot,review)||'修改意见已记录'}</small>}
      {!!review.attachments?.length&&<ul>{review.attachments.map(file=><li key={file.id}><button type="button"
        onClick={()=>void downloadOutputFile(snapshot.project.id,file).catch(cause=>setError(cause.message))}>{file.name} · 下载</button></li>)}</ul>}
    </li>)}</ol>{error&&<p role="alert">{error}</p>}</section>;
}

export function MonitorReviewDecisions({snapshot,view,marks,onSubmitted,acceptanceHost,infoHost}:{acceptanceHost:HTMLDivElement|null;infoHost:HTMLDivElement|null;snapshot:Snapshot;view:ReviewView;marks:string;onSubmitted:()=>void}) {

  const [sending,setSending] = useState(false);
  const original = useRef<PresentedResult|undefined>(undefined);
  const {artifact,task} = view;
  const artifactId=artifact.id;
  const run = artifact.runId ? snapshot.collaboration?.runs[artifact.runId] : undefined;
  const candidate = taskResultEntries(snapshot,task.taskId,task.workItemId??null).find(row=>row.artifactId===artifactId);
  if (candidate && !original.current) original.current=candidate;
  const entry = candidate ?? (original.current?.artifactId===artifactId?original.current:undefined);
  const route = entry && resultReplyTarget(snapshot,task.taskId,entry);
  const retry = route?.target && rejectedResultReply(snapshot,route.target);
  const repair = automaticReceiptRepair(snapshot,artifactId);
  const mayReply = !snapshot.tasks[task.taskId]?.manualClosure && (!repair || repair.state==='needs_help');
  const replyRecorded = snapshot.collaboration?.reviews.some(review => review.submissionId===view.submission?.id && review.reviewer==='用户回复成果');
  const agentComposer = !!(desktopHost() && run?.sessionId && entry && mayReply && view.current && (route?.target || retry || sending || replyRecorded));
  const human = entry?.record.origin==='human' || artifact.outputId && snapshot.outputs?.[artifact.outputId]?.origin==='human';
  const hint = human ? '这版由人工提交，修改意见会记入此版本。' : !run?.sessionId ? '这版没有可核对的原执行会话，修改意见会记入此版本。'
    : !desktopHost() ? '浏览器会记录修改意见。发送给原执行者需要桌面端连接。' : route?.reason ?? '';
  return <MonitorDecisionContext.Provider value={{version:artifact.version,marks,onSubmitted,agentComposer,hint,sending,setSending,acceptanceHost,infoHost}}>
    <ReviewNotesContext.Provider value={marks}>
      {agentComposer&&entry&&<ResultReply snapshot={snapshot} entry={entry} taskId={task.taskId}/>}
      {!agentComposer && !view.reviewable && <section className="qmr-reply-composer">
        <label><textarea disabled aria-label="回复成果" placeholder="当前版本无法发送回复"/></label>

      </section>}
      <MonitorReviewForm view={view} snapshot={snapshot} repair={repair}/>
    </ReviewNotesContext.Provider>
  </MonitorDecisionContext.Provider>;
}
