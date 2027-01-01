import { useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ResultDocument } from '../../src/components/results/ResultDocument';
import { Icon } from '../../src/components/ui/Icon';
import { taskKey } from '../../src/data/collaboration';
import { deliveryReview } from '../../src/data/deliveryReview';
import { isCurrentPublishedOutput, taskResultEntries, type PresentedResult } from '../../src/data/resultPresentation';
import { resultReplyTarget } from '../../src/data/resultReply';
import type { Snapshot } from '../../src/data/types';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { deferredView } from '../../src/components/layout/PageRenderBoundary';
import { ReviewDialogFrame } from './ReviewDialogFrame';
import { desktopHost } from '../../src/integration/desktop';
import { OfflineReportDraft } from './reportDraftMode';
import { markKey, type ReviewTarget } from './monitorAnnotations';
import { reportRound, reportState } from '../../src/data/projections/projectTaskDeliveries';
import './task-review-panel.css';

const MonitorReviewDialog = deferredView('成果审阅', () => import('./MonitorReviewDialog').then(m => m.MonitorReviewDialog),
  'panel', props => props.inline ? undefined : props.close);

type OpenRelated=(projectId:string,taskId:string)=>void;
interface Props {
  snapshot:Snapshot; taskId:string; itemId?:string; artifactId?:string; result?:PresentedResult;
  children?:ReactNode; onOpenSource?:()=>void; openRelated?:OpenRelated;
}
export type ResultReviewSelection={projectId:string;taskId:string;itemId?:string} & ({target:ReviewTarget}|{report:PresentedResult});

function formalTarget({snapshot,taskId,itemId}:Props,artifactId:string):ReviewTarget|undefined {
  const ledger=snapshot.collaboration,scope=taskKey(taskId,itemId);
  const art=ledger?.artifacts.find(row=>row.id===artifactId&&row.key===scope);
  if(!art || !snapshot.tasks[taskId])return;
  const submission=ledger?.submissions.find(row=>row.key===scope && row.artifactId===art.id);
  if(!submission)return;
  const title=ledger?.tasks[scope]?.title || snapshot.tasks[taskId].title;
  return {scope,submission:submission.id,artifact:art.id,hash:art.hash,version:art.version,output:art.outputId,
    row:{id:art.id,projectId:snapshot.project.id,taskId,itemId,title,kind:'review',detail:'',action:'审阅成果',label:'成果'}};
}

function matchingReport(s:Snapshot,taskId:string,itemId:string|undefined,result:PresentedResult) {
  if(result.record.itemId!==itemId || result.record.outputId&&!isCurrentPublishedOutput(s,taskId,itemId,result.record))return;
  return taskResultEntries(s,taskId,itemId??null).find(row=>row.record.itemId===itemId && row.record.id===result.record.id &&
    row.record.at===result.record.at && row.record.text===result.record.text && row.artifactId===result.artifactId && row.sessionId===result.sessionId);
}

export function selectResultReview(props:Props):ResultReviewSelection|undefined {
  const {snapshot,taskId,itemId,result}=props;
  const scope={projectId:snapshot.project.id,taskId,itemId};
  const artifactId=props.artifactId ?? result?.artifactId;
  if(artifactId) {
    const target=formalTarget(props,artifactId);
    if(target)return {...scope,target};
  }
  // Imported published outputs can have an artifact identity without a review submission.
  // Read the exact stored output; review actions still require the formal target above.
  const imported=artifactId && snapshot.collaboration?.artifacts.find(art=>art.legacy && art.id===artifactId && art.key===taskKey(taskId,itemId));
  if(result && (!artifactId || (imported && result.artifactId===imported.id && result.record.outputId===imported.outputId))) {
    const report=matchingReport(snapshot,taskId,itemId,result);
    if(report)return {...scope,report};
  }
}

export function selectTaskResultReview(snapshot:Snapshot,taskId:string,itemId?:string,resultId?:string) {
  const entries=taskResultEntries(snapshot,taskId,itemId??null);
  if(resultId) {
    const result=entries.find(entry=>entry.artifactId===resultId || entry.record.id===resultId || entry.record.outputId===resultId);
    return selectResultReview({snapshot,taskId,itemId:result ? result.record.itemId : itemId,result,artifactId:result?.artifactId??resultId});
  }
  const ledger=snapshot.collaboration;
  const key=taskKey(taskId,itemId);
  const latest=ledger?.tasks[key]?.latestSubmissionId;
  const artifactId=latest && ledger?.submissions.find(row=>row.id===latest && row.key===key)?.artifactId;
  if(artifactId) {
    const selection=selectResultReview({snapshot,taskId,itemId,artifactId});
    if(selection)return selection;
  }
  for(const result of entries) {
    if(result.record.itemId!==itemId || (!result.artifactId && !result.record.outputId))continue;
    const selection=selectResultReview({snapshot,taskId,itemId,result});
    if(selection)return selection;
  }
}

export function InlineResultReview({snapshot,taskId,entry}:{snapshot:Snapshot;taskId:string;entry:PresentedResult}) {
  const selection=selectResultReview({snapshot,taskId,itemId:entry.record.itemId,result:entry});
  if (!selection || !('target' in selection)) return null;
  return <MonitorReviewDialog key={markKey(selection.target)} s={snapshot} target={selection.target} close={()=>{}} inline/>;
}

export function SelectedResultDialog({snapshot,selection,close,onOpenSource,openRelated}:{
  snapshot:Snapshot;selection:ResultReviewSelection;close:()=>void;onOpenSource?:()=>void;openRelated?:OpenRelated;
}) {
  if(selection.projectId!==snapshot.project.id)return null;
  const leave=(next:()=>void)=>{flushSync(close);next();};
  if('target' in selection)return <MonitorReviewDialog key={markKey(selection.target)} s={snapshot} target={selection.target} close={close}
    openSource={onOpenSource?()=>leave(onOpenSource):undefined} openRelated={openRelated?(projectId,id)=>leave(()=>openRelated(projectId,id)):undefined}/>;
  return <ReportDialog snapshot={snapshot} taskId={selection.taskId} itemId={selection.itemId} report={selection.report}
    close={close} leave={leave} onOpenSource={onOpenSource}/>;
}

export function ResultReviewEntry(props:Props) {
  const {snapshot,taskId,itemId,children,onOpenSource,openRelated}=props;
  const [opened,setOpened]=useState<ResultReviewSelection>();
  const trigger=useRef<HTMLButtonElement>(null);
  const selection=selectResultReview(props);
  const close=()=>{setOpened(undefined);requestAnimationFrame(()=>{
    if(document.activeElement===document.body)trigger.current?.focus({preventScroll:true});
  });};
  const inScope=opened && opened.projectId===snapshot.project.id && opened.taskId===taskId && opened.itemId===itemId;
  const state=selection && 'target' in selection && deliveryReview(snapshot,selection.target.artifact) || undefined;
  return <><button ref={trigger} type="button" className="qr-result-review-open" aria-haspopup="dialog" disabled={!selection}
    onClick={()=>setOpened(selection)}>
    {children ?? <><Icon name={state?.reviewable?'check-square':'expand'} size={14}/>{state?.reviewable?'审阅成果':state?.current && state.accepted?'查看验收结果':'查看交付'}</>}</button>
    {inScope && <SelectedResultDialog snapshot={snapshot} selection={opened} close={close} onOpenSource={onOpenSource} openRelated={openRelated}/>}
  </>;
}

function ReportDialog({snapshot,taskId,itemId,report,close,leave,onOpenSource}:{snapshot:Snapshot;taskId:string;itemId?:string;report:PresentedResult;
  close:()=>void;leave:(action:()=>void)=>void;onOpenSource?:()=>void}) {
  const {api,openSourceSession,openAttemptSource}=useWorkdeck();
  const current=matchingReport(snapshot,taskId,itemId,report),round=reportRound(snapshot,report);
  const sessionId=report.sessionId,attemptId=report.record.attemptId;
  const canReply=current && resultReplyTarget(snapshot,taskId,current).target;
  const hasTransport=!!desktopHost() || (Reflect.has(api,'controlSession') && Reflect.has(api,'replyToResult') && typeof api.replyToResult==='function');
  const flags={projectReview:!canReply,sourceAction:()=>leave(()=>{if(sessionId)openSourceSession(sessionId);else if(attemptId)openAttemptSource(taskId,attemptId);})};
  return <ReviewDialogFrame title="查看交付" caption={snapshot.project.name+(round?' / '+round:'')} close={close} className="qr-raw-review">
    <div className="qr-report-reader">{report.record.outputId && !current
      ? <p role="status">这份交付的版本已变化。请关闭后重新选择。</p>
      : <OfflineReportDraft.Provider value={!hasTransport}><ResultDocument {...flags} taskId={taskId} entry={report} statusLabel={reportState(snapshot,report)} allowEdit={false}/></OfflineReportDraft.Provider>}</div>
    {onOpenSource && <footer className="qmr-actions"><button type="button" onClick={()=>leave(onOpenSource)}>打开原任务<Icon name="arrow-right" size={13}/></button></footer>}
  </ReviewDialogFrame>;
}
