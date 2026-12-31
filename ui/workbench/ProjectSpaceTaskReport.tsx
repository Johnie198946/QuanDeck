import {ChatAgent} from '../../src/components/chat/ChatAgent';
import { HtmlAnnotationScope } from '../../src/components/runtime/HtmlAnnotationContext';
import {inboxHeading} from '../../src/data/taskDisplayTitle';
import { TaskReportAnnotationThread } from './TaskReportAnnotationThread';
import { ParallelResultReader,type ReadingSources } from './ParallelResultReader';
import type {TaskReplyEdition} from '../../src/data/projections/taskReplyHistory';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import { insertProjectRouteInNote } from './projectNoteWriteback';
import { TaskResultRouteMap } from './TaskResultRouteMap';
import { FormatGlyph, attachmentFormat } from './collectionPresentation';
import { taskOutputMarkdown } from './taskOutputMarkdown';
import { useLayoutEffect, useRef, useState } from 'react';
import { ReplyAgent,replyIdentity } from '../../src/components/ui/ReplyAgent';
import { Icon } from '../../src/components/ui/Icon';
import { formatInboxTime } from '../../src/data/projections/agentInboxData';
import { OutputPictures, outputPicture, StoredPicture, type OutputPictureScope } from '../../src/components/outputs/ArtifactThumbnail';
import { OutputAssets } from '../../src/components/outputs/OutputAssets';
import { isVisualDocument, OutputPreview } from '../../src/components/results/OutputPreview';
import { ResultContent } from '../../src/components/results/ResultDocument';
import { ResultReviewEntry } from './ResultReviewEntry';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { type TaskReport, selectedTaskReport } from './projectSpaceTaskReports';
import './project-space-task-report.css';

function ReportBody({text,pictures,runId}:{text:string;pictures?:OutputPictureScope;runId?:string}) {
  const body=useRef<HTMLDivElement>(null);
  const [headings,setHeadings]=useState<HTMLElement[]>([]);
  useLayoutEffect(()=>{
    const article=body.current;
    if(!article)return;
    const nodes=Array.from(article.querySelectorAll<HTMLElement>('.qd-result-prose h1,.qd-result-prose h2,.qd-result-prose h3'))
      .filter(node=>node.textContent?.trim());
    const reader=article.closest('.qps-source-content');
    const panel=reader?.closest('.qps-task-drawer-body');
    if(!panel || nodes.length<2){setHeadings(nodes);return;}
    // Do not put a table of contents in front of an answer that fits on one screen.
    const measure=()=>{
      const top=(panel.querySelector('.qps-sources')?.clientHeight??0)+(reader?.querySelector('header')?.clientHeight??0);
      setHeadings(current=>article.scrollHeight+top>panel.clientHeight ? nodes : current.length?[]:current);
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(article);
    return ()=>observer.disconnect();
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
  expanded:boolean; toggle?:()=>void; openRecord:(activityId:string)=>void;
  reports:TaskReport[]; replies:TaskReplyEdition[]; replyId?:string;
  selectReply:(id?:string)=>void; running:boolean; showProgress:()=>void;
  follow:(reply:TaskReplyEdition)=>void; team?:ReadingSources;
}

export function ProjectSpaceTaskReport(props:Props) {
  const {branch,replies,reports,replyId,selectReply,running,showProgress,follow,openRecord,toggle,expanded,team}=props;
  const reply=replyId ? replies.find(row=>row.id===replyId) : !reports.length ? replies.at(-1) : undefined;
  const agent=reply && branch.row.snapshot.agents.find(a=>a.id===reply.agentId);
  const who=(row:TaskReplyEdition)=>replyIdentity({agent:branch.row.snapshot.agents.find(a=>a.id===row.agentId),provider:row.tool})?.agent.name||row.agentId;
  const body=reply && <article key={reply.id} className="qps-report qps-answer" aria-label="任务回复">
    <header>
      <ChatAgent author={who(reply)}><ReplyAgent agent={agent} provider={reply.tool} size={23}/></ChatAgent>
      <strong>{who(reply)}</strong>
      {(!branch.task.parallel || reply.confirmed || !reply.current) && <span>{reply.confirmed?'已确认回复':reply.current?'回复待确认':'历史回复'}</span>}
      <time dateTime={reply.at}>{formatInboxTime(reply.at)}</time>
    </header>
    {reply.request && <blockquote>{reply.request}</blockquote>}
    <ReportBody text={taskOutputMarkdown(reply.text)} runId={reply.runId}/>
    {team && /<[a-z][^>]*>/i.test(reply.text) && <details><summary>回复原文</summary><pre>{reply.text}</pre></details>}
    <div className="qps-report-provenance">
      <button type="button" onClick={()=>openRecord(reply.activityId)}><Icon name="clock" size={14}/>定位进展记录</button>
      <button type="button" onClick={()=>follow(reply)}><Icon name="merge" size={14}/>基于这版派新任务</button>
    </div>
  </article>;
  const answer=reply && (reply.current ? <TaskReportAnnotationThread key={reply.id} branch={branch} resultId={reply.roundId}
    source={{sessionId:reply.sessionId,runId:reply.runId}}>{body}</TaskReportAnnotationThread> : body);
  const label=expanded?'收起阅读':'展开阅读';
  const expand=reply && toggle && <button type="button" className="qps-read-wide" onClick={toggle}
    aria-pressed={expanded} aria-label={label} title={label}>
    <Icon name={expanded?'contract':'expand'} size={14}/>{!team && label}
  </button>;
  return <>
    {running && <button className="qps-report-running" type="button" onClick={showProgress}>
      <Icon name="clock" size={15}/>{replies.length || reports.length ? '新一轮正在执行' : '正在执行，等待首份结果'}
      <span>查看进度 <Icon name="chevron-right" size={13}/></span>
    </button>}
    {!!replies.length && (!team || reports.length>0 || replies.length>1) && <div className="qps-editions" role="group" aria-label="成果记录">
      {!!reports.length && <button type="button" aria-pressed={!replyId} onClick={()=>selectReply(undefined)}>
        正式交付 <span>{reports.length}</span>
      </button>}
      {!!reports.length && <button type="button" aria-pressed={!!replyId} onClick={()=>selectReply(replies.at(-1)!.id)}>
        任务回复 <span>{replies.length}</span>
      </button>}
      {reply && (replies.length>1 ? <label>
        第 {reply.number} 轮回复 <Icon name="chevron-down" size={14}/>
        <select aria-label="选择回复轮次" value={reply.id} onChange={e=>selectReply(e.target.value)}>
          {[...replies].reverse().map(item=><option key={item.id} value={item.id}>
            第 {item.number} 轮 · {who(item)} · {resultExcerpt(item.request||item.text,42)}
          </option>)}
        </select>
      </label> : !team && <strong>第 {reply.number} 轮回复</strong>)}
      {reply && replies.length>1 && <span className="qps-edition-step">
        <button type="button" aria-label="上一轮回复" disabled={reply.number===1} onClick={()=>selectReply(replies[reply.number-2].id)}><Icon name="chevron-left" size={15}/></button>
        <button type="button" aria-label="下一轮回复" disabled={reply.number===replies.length} onClick={()=>selectReply(replies[reply.number].id)}><Icon name="chevron-right" size={15}/></button>
      </span>}
      {reply && reply.number<replies.length && <button type="button" className="qps-show-latest"
        onClick={()=>selectReply(replies.at(-1)!.id)}>最新 · 第 {replies.length} 轮</button>}
      {!team && expand}
    </div>}
    {reply ? (team ? <ParallelResultReader key={reply.id} team={team} expand={expand} snapshot={branch.row.snapshot}
      task={branch.task} render={(text,runId)=><HtmlAnnotationScope key={runId}>
        <ReportBody text={taskOutputMarkdown(text)} runId={runId}/>
      </HtmlAnnotationScope>}>
      {answer}
    </ParallelResultReader> : answer)
    : replyId ? <p role="status">这轮回复已不可用。<button type="button" onClick={()=>selectReply(undefined)}>返回当前成果</button></p>
    : reports.length ? <DeliveryReport {...props}/> : !running && <section className="qps-report-empty">
      <Icon name="box" size={25}/><h3>还没有回复或交付</h3><p>公开回复会按轮次保留，正式交付可以逐版验收。</p>
      <button type="button" onClick={showProgress}>查看进展记录 <Icon name="arrow-right" size={14}/></button>
    </section>}
  </>;
}

function DeliveryReport({branch,reports,reportId,select,expanded,toggle,openRecord}:Props) {
  const {taskId,itemId,projectId}=branch,snapshot=branch.row.snapshot;
  const report=selectedTaskReport(reports,reportId)!;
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
        <span className="qps-report-author">{agentId&&<ChatAgent author={author}><ReplyAgent agent={agent} provider={report.tool} size={18}/></ChatAgent>} {replyIdentity({agent,provider:report.tool})?.agent.name||author}</span>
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
        <button type="button" onClick={()=>openRecord('result:'+delivery.id)}><Icon name="clock" size={13}/>定位进展记录</button>
        <ResultReviewEntry snapshot={snapshot} taskId={taskId} itemId={itemId} result={delivery.result} artifactId={delivery.artifact?.id}>
          查看原始交付<Icon name="arrow-right" size={14}/></ResultReviewEntry>
      </div>
    </article>
  </div></TaskReportAnnotationThread>;
}
