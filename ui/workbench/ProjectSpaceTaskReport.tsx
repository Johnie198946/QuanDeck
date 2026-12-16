import {inboxHeading} from '../../src/data/taskDisplayTitle';
import { TaskReportAnnotationThread } from './TaskReportAnnotationThread';
import { currentRelayReply } from '../../src/data/relayReply';
import { insertProjectRouteInNote } from './projectNoteWriteback';
import { TaskResultRouteMap } from './TaskResultRouteMap';
import { FormatGlyph, attachmentFormat } from './collectionPresentation';
import { taskOutputMarkdown } from './taskOutputMarkdown';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AgentLogo } from '../../src/components/ui/AgentLogo';
import { Icon } from '../../src/components/ui/Icon';
import { formatInboxTime } from '../../src/data/projections/agentInboxData';
import { OutputPictures, outputPicture, StoredPicture, type OutputPictureScope } from '../../src/components/outputs/ArtifactThumbnail';
import { OutputAssets } from '../../src/components/outputs/OutputAssets';
import { isVisualDocument, OutputPreview } from '../../src/components/results/OutputPreview';
import { ResultContent } from '../../src/components/results/ResultDocument';
import { ResultReviewEntry } from './ResultReviewEntry';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { projectSpaceTaskReports, selectedTaskReport } from './projectSpaceTaskReports';
import './project-space-task-report.css';

function ReportBody({text,pictures,runId}:{text:string;pictures?:OutputPictureScope;runId?:string}) {
  const body=useRef<HTMLDivElement>(null);
  const [headings,setHeadings]=useState<HTMLElement[]>([]);
  useLayoutEffect(()=>{
    const nodes=Array.from(body.current?.querySelectorAll<HTMLElement>('.qd-result-prose h1,.qd-result-prose h2,.qd-result-prose h3')??[]);
    setHeadings(nodes.filter(node=>node.textContent?.trim()));
  },[text]);
  return <>
    {headings.length>=2 && <details className="qps-report-outline"><summary>正文目录 · {headings.length} 节</summary><ol>
      {headings.map((heading,index)=><li key={index}><button type="button" onClick={()=>{
        heading.tabIndex=-1; heading.focus({preventScroll:true}); heading.scrollIntoView({block:'start'});
      }}>{heading.textContent}</button></li>)}</ol></details>}
    <div ref={body} className="qps-report-body"><OutputPictures.Provider value={pictures}>
      <ResultContent text={text} runId={runId}/></OutputPictures.Provider></div>
  </>;
}

interface Props {
  branch:ProjectBranch; reportId?:string; select:(id:string)=>void;
  expanded:boolean; toggle?:()=>void; openRecord:(id:string)=>void;
}
export function ProjectSpaceTaskReport({branch,reportId,select,expanded,toggle,openRecord}:Props) {
  const {taskId,itemId,projectId}=branch,snapshot=branch.row.snapshot;
  const reports=useMemo(()=>projectSpaceTaskReports(snapshot,taskId,itemId),[snapshot,taskId,itemId]);
  const report=selectedTaskReport(reports,reportId);
  const reply=report ? undefined : currentRelayReply(snapshot,taskId,itemId);
  if (reply) return <TaskReportAnnotationThread branch={branch} resultId={reply.round.id} source={{sessionId:reply.session.id,runId:reply.session.runtime?.runId}}>
    <article className="qps-report" aria-label="任务回复">
    <header className="qps-report-mast"><div className="qps-report-byline">
      <span>{reply.confirmed?'已确认回复':'回复待确认'}</span><time dateTime={reply.round.at}>{formatInboxTime(reply.round.at)}</time>
    </div><h3>Agent 回复</h3></header>
    <ReportBody text={taskOutputMarkdown(reply.round.reply)} runId={reply.session.runtime?.runId}/>
  </article></TaskReportAnnotationThread>;
  if(!report)return <section className="qps-report-empty"><Icon name="box" size={25}/>
    <h3>尚无任务成果</h3><p>提交的交付物会出现在这里。可在进展记录中查看本轮回复。</p></section>;
  const {delivery,record,author,agentId,state,sourceTitles,version}=report;
  const title=inboxHeading(record.title)??branch.title;
  const agent=snapshot.agents.find(entry=>entry.id===agentId);
  const files=record.attachments??[];
  const pictures=record.outputId ? files.filter(file=>/\.(png|jpe?g|gif|webp)$/i.test(file.name)) : [];
  const pictureScope=record.outputId ? {projectId,outputId:record.outputId,files} : undefined;
  const inlinePictures=new Set(Array.from(record.text.matchAll(/!\[[^\]]*\]\((?:<([^>]+)>|([^\s)]+))[^)]*\)/g),
    match=>outputPicture(pictureScope,match[1]||match[2])?.id));
  const displayPictures=pictures.filter(file=>!inlinePictures.has(file.id));
  const figure=(file:typeof files[number])=><figure key={file.id} className="qps-report-picture">
    <StoredPicture projectId={projectId} outputId={record.outputId!} file={file} alt={file.name} inline/>
    <figcaption>{file.name}</figcaption></figure>;
  const previews=record.outputId ? files.filter(file=>!pictures.includes(file)&&isVisualDocument(file)) : [];
  const downloads=files.filter(file=>!previews.includes(file));
  const source=delivery.result?.sessionId ? {sessionId:delivery.result.sessionId,runId:delivery.result.runId} : undefined;
  return <TaskReportAnnotationThread branch={branch} resultId={delivery.artifact?.id ?? delivery.result?.artifactId ?? record.id} source={source}><div className="qps-report-page">
    <div className="qps-report-tools">
      {reports.length>1 && <label>交付记录<select aria-label="选择任务交付" value={delivery.id} onChange={e=>select(e.target.value)}>{reports.map(row=>
        <option key={row.delivery.id} value={row.delivery.id}>{inboxHeading(row.record.title)??branch.title} · {row.state}{row.version?' · v'+row.version:''}</option>)}</select></label>}
      {toggle && <button type="button" onClick={toggle} aria-pressed={expanded}><Icon name={expanded?'contract':'expand'} size={14}/>{expanded?'收起阅读':'展开阅读'}</button>}
    </div>
    <article key={delivery.id} className="qps-report" aria-label={'任务成果报告 · '+title}>
      <div className="qps-report-front" data-illustrated={displayPictures.length>0}><header className="qps-report-mast">
        <div className="qps-report-byline"><span className="qps-report-status" data-accepted={state==='已验收'}>{state}</span>
          {version!==undefined && <span>v{version}</span>}<time dateTime={delivery.at}>{formatInboxTime(delivery.at)}</time></div>
        <h3>{title}</h3>
        <p>{snapshot.project.name} <span aria-hidden="true"> / </span> {branch.title}</p>
        <span className="qps-report-author">{agent && <AgentLogo agent={agent} tool={agentId} size={18}/>} {author}</span>
      </header>{displayPictures[0] && figure(displayPictures[0])}</div>
      {displayPictures.slice(1).map(figure)}
      <TaskResultRouteMap key={delivery.id} text={record.text} links={record.links}
        onInsert={routes=>insertProjectRouteInNote(snapshot,taskId,itemId,routes)}/>
      {record.text && <ReportBody text={taskOutputMarkdown(record.text)} pictures={pictureScope} runId={source?.runId}/>}
      {!!files.length && <section className="qps-report-resources qps-report-files"><h4><Icon name="attachment" size={15}/>交付附件 <small>{files.length}</small></h4>
        {!!downloads.length && <OutputAssets projectId={projectId} fileIcon={file=><FormatGlyph format={attachmentFormat(file)}/>} report={{...record,links:[],attachments:downloads}}/>}
        {previews.map(file=><OutputPreview key={file.id} projectId={projectId} outputId={record.outputId!} file={file}
          fileIcon={<FormatGlyph format={attachmentFormat(file)}/>}/>)}
      </section>}
      {(!!record.links?.length||sourceTitles.length>0) && <section className="qps-report-resources"><h4>参考资料</h4>
        {!!record.links?.length&&<OutputAssets projectId={projectId} report={{...record,attachments:[]}}/>}
        {!!sourceTitles.length&&<ul>{sourceTitles.map(title=><li key={title}>{title}</li>)}</ul>}</section>}
      <div className="qps-report-provenance">
        <button type="button" onClick={()=>openRecord(delivery.id)}><Icon name="clock" size={13}/>定位进展记录</button>
        <ResultReviewEntry snapshot={snapshot} taskId={taskId} itemId={itemId} result={delivery.result} artifactId={delivery.artifact?.id}>
          查看原始交付<Icon name="arrow-right" size={14}/></ResultReviewEntry>
      </div>
    </article>
  </div></TaskReportAnnotationThread>;
}
