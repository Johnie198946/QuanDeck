import {DocumentCode,documentParagraphs} from '../knowledge/DocumentTools';
import {HtmlAnnotationScope,resultAnnotationScope} from '../runtime/HtmlAnnotationContext';
import type {OutcomeNoteTemplate} from '../../data/outcomeNoteTemplate';
import {HtmlPreview} from '../runtime/HtmlPreview';
import {standaloneHtml} from '../runtime/htmlAnnotation';
import { useReplyMarkdownPlugins } from './receiptMarkdownSections';
import { createContext, useContext, useMemo } from 'react';
import {NoteImage,type PictureOwner} from '../knowledge/NoteMedia';
import {isPreviewableNotePicture} from '../knowledge/NoteThumbnail';
import {LinkCard} from '../knowledge/NoteInlineCards';
import { ItineraryMention, ItineraryPlaceContext, itineraryPlaceMentions, type ItineraryPlaces } from './itineraryPlaceMentions';
import { ReplyResourceImage, ReplyResourceLink, safeResourceUrl, TaskResourcePreviews } from './ReplyResourcePreview';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { remarkChineseLabels } from '../runtime/remarkChineseLabels';
import { resultTime, reportMarkdown } from '../../data/results';
import { type PresentedResult } from '../../data/resultPresentation';
import { parseDiscussionResponse } from '../../data/discussionPresentation';
import { readRuntimeSubmission } from '../../data/runtimeSubmission';
import { OutputPictures, outputPicture, StoredPicture } from '../outputs/ArtifactThumbnail';
import { FigureCode } from '../runtime/FigureCode';
import { DiscussionCanvas } from '../discussion/DiscussionCanvas';
import { VisualPhoto } from '../discussion/VisualMedia';
import { ReplyAttachment } from '../runtime/RichMessage';
import { DiscussionChart } from '../runtime/DiscussionChart';
import { saveProjectDocument } from '../../integration/projectDocuments';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { MarkdownMessage, RichMessage } from '../runtime/RichMessage';
import { EditOutputButton, OutputAssets } from '../outputs/OutputAssets';
import { Icon } from '../ui/Icon';
import './results-focus.css';
import { OutputPreview, isHtmlDocument, isVisualDocument, type PublishedAttachmentPreview } from './OutputPreview';
import { useResultResize } from './useResultResize';
import { ResultReply } from './ResultReply';

const PictureNote=createContext<PictureOwner|undefined>(undefined);
function notePicture(note:PictureOwner|undefined,src:string){
  if(!note||!src.startsWith('attachment:'))return;
  const id=src.slice('attachment:'.length);
  return note.draftImages?.get(id)??note.attachments.find(f=>f.id===id&&isPreviewableNotePicture(f));
}
function ResultBodyImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  const scope = useContext(OutputPictures);
  const note=useContext(PictureNote);
  const picture=typeof src==='string'&&notePicture(note,src);
  if(note&&picture)return <NoteImage key={String(src)} noteId={note.id} file={picture}/>;
  const file = typeof src === 'string' && outputPicture(scope, src);
  if (scope && file) return <StoredPicture {...scope} file={file} alt={alt} inline />;
  return typeof src === 'string' && src ? <ReplyResourceImage key={src} src={src} alt={alt || ''} /> : <span>{alt || '图片'}（请从来源会话查看）</span>;
}

// Keep image and dialog state intact when a new project activity snapshot arrives.
const resultComponents: Components = {
  pre: ({node,children})=>{
    const code=node?.children[0];
    const first=code?.type==='element'&&code.tagName==='code'&&Array.isArray(code.properties.className)&&
      code.properties.className.includes('language-quandeck')?code.children[0]:undefined;
    const fallback=<FigureCode>{children}</FigureCode>;
    return first?.type==='text'?<DocumentCode node={node} source={first.value}>{fallback}</DocumentCode>:fallback;
  },
  a: ReplyResourceLink,
  p: ({ children }) => <div className="qd-markdown-paragraph">{children}</div>,
  img: ResultBodyImage,
  table: ({ children }) => <div className="qd-table-scroll" tabIndex={0} role="region" aria-label="成果表格"><table>{children}</table></div>,
};

const documentComponents: Components = {...resultComponents,...documentParagraphs};
const noteComponents: Components = {...documentComponents,
  // A plain URL in a note is not consent to fetch an image on reopen.
  // Explicit Markdown images and preview cards still have their own renderers.
  a: props=>props.href&&props.title==='预览卡片'?<LinkCard url={props.href} label={String(props.children)}/>:<ReplyResourceLink {...props} image={false}/>,
};
const itineraryComponents: Components = {...resultComponents, button: ItineraryMention};

// The single-page response stays text in the original conversation. Never
// mount model markup in the DOM or follow links from a drawing.
export function slideReply(answer:string,stage?:string){
  if(stage!=='presentation-outline'||answer.length>9000)return;
  const svg=/^\s*\x60{3}svg[ \t]*\r?\n\s*(<svg\b[\s\S]*<\/svg>)\s*\n\x60{3}\s*$/i.exec(answer)?.[1];
  if(!svg||/<[!?]|\\|url\s*\(|[\ud800-\udfff]/iu.test(svg))return;
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
  const root=doc.documentElement;
  const box=root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if(root.localName!=='svg'||box?.length!==4||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0)return;
  for(const node of doc.querySelectorAll('*')){
    if(node.namespaceURI!=='http://www.w3.org/2000/svg'||
       !/^(svg|g|title|desc|rect|path|circle|ellipse|line|polyline|polygon|text|tspan)$/.test(node.tagName)||
       [...node.attributes].some(a=>/^(on|style|href|src|base)/i.test(a.localName)||/url\s*\(|\\/i.test(a.value)))return;
  }
  return {source:svg,image:<div className="qd-artifact-thumbnail is-inline">
    <VisualPhoto alt="单页 SVG 预览" localUrl={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)}/></div>};
}

export function ResultMarkdown({ text, runId,documentBody,note }: { text: string; runId?: string;documentBody?:boolean;note?:PictureOwner }) {
  const scope = useContext(OutputPictures);
  const basePlugins=useReplyMarkdownPlugins(true);
  const stops=useContext(ItineraryPlaceContext)?.stops;
  const plugins=useMemo(()=>stops?.length ? [...basePlugins,itineraryPlaceMentions(stops)] : basePlugins,[basePlugins,stops]);
  if (runId) return <div className="qd-result-prose"><TaskResourcePreviews.Provider value><MarkdownMessage text={text} runId={runId} /></TaskResourcePreviews.Provider></div>;
  return <PictureNote.Provider value={note}><div className="qd-result-prose"><ReactMarkdown remarkPlugins={[remarkGfm, remarkChineseLabels]} rehypePlugins={plugins} skipHtml
    urlTransform={(value, key) => safeResourceUrl(value) || (key === 'src' && (notePicture(note,value)||outputPicture(scope, value)) ? value : '')}
    components={note?noteComponents:documentBody?documentComponents:stops?.length ? itineraryComponents : resultComponents}>{text}</ReactMarkdown></div></PictureNote.Provider>;
}

interface ResultContentProps { text: string; runId?: string; template?:OutcomeNoteTemplate; title?:string; itineraryPlaces?:ItineraryPlaces }
export function ResultContent({itineraryPlaces,...props}:ResultContentProps) {
  return <ItineraryPlaceContext.Provider value={itineraryPlaces}><ResultBody {...props}/></ItineraryPlaceContext.Provider>;
}

function ResultBody({ text, runId, template, title }:ResultContentProps) {
  const submission = readRuntimeSubmission(text);
  const body = submission && 'envelope' in submission ? submission.envelope.payload.body : undefined;
  const content = typeof body==='string' ? body : text;
  const htmlSource = standaloneHtml(content);
  const html = htmlSource !== undefined
    ? <HtmlPreview html={htmlSource} runId={runId} name={title || (template==='briefing' ? '成果笔记' : 'HTML 回复')}/> : undefined;
  if (typeof body==='string') return <>
    {html ?? <ResultMarkdown text={body} runId={runId}/>}
    <details className="qd-delivery-provenance"><summary>原始交付记录</summary><pre>{text}</pre></details>
  </>;
  if (html) return html;
  const reply = parseDiscussionResponse(text);
  if (runId) return <div className="qd-result-prose"><TaskResourcePreviews.Provider value><RichMessage text={text} runId={runId} /></TaskResourcePreviews.Provider></div>;
  const value = reply.conclusion;
  return <>
    {value && <>
      <ResultMarkdown text={value.summary} />
      {!!value.proposals.length && <section className="qd-result-method-section"><h3>建议确认</h3>{value.proposals.map((item, index) => <ResultMarkdown key={index} text={item} />)}</section>}
      {!!value.questions.length && <section className="qd-result-method-section"><h3>还需补充</h3><ol>{value.questions.map((item, index) => <li key={index}><ResultMarkdown text={item} /></li>)}</ol></section>}
      {value.cards.map((card, index) => <section className="qd-result-method-section" key={index}><h3>{card.title}</h3><ResultMarkdown text={card.body} /></section>)}
      {value.visualBlocks && <DiscussionCanvas compact readOnly blocks={value.visualBlocks} />}
      {value.charts.map((chart, index) => <DiscussionChart key={index} chart={chart} />)}
      {value.attachments.map((attachment, index) => <ReplyAttachment key={index} attachment={attachment} runId="" />)}
    </>}
    {reply.content && <ResultMarkdown text={reply.content} />}
    {reply.malformed && <p className="qd-delivery-notice">回复格式不完整，请查看原始记录。</p>}
    {(value || reply.malformed) && <details className="qd-delivery-provenance"><summary>原始回复</summary><pre>{text}</pre></details>}
  </>;
}

export function ResultDocument({ entry, taskId, onTask, statusLabel, allowEdit = true, publishedAttachment, reviewEntry,projectReview,sourceAction,template }: { template?:OutcomeNoteTemplate; entry: PresentedResult; taskId: string; onTask?: () => void; statusLabel?: string; allowEdit?: boolean; publishedAttachment?: PublishedAttachmentPreview; projectReview?:boolean; sourceAction?:()=>void; reviewEntry?: React.ReactNode }) {
  const resizeRef = useResultResize();
  const { snap, openSourceSession, openAttemptSource, toast } = useWorkdeck();
  const { record, status, sessionId, runId } = entry;
  const bodyRunId = entry.inlineAttachments?.length ? undefined : runId;
  const previews = record.outputId ? (record.attachments ?? []).filter(isVisualDocument) : [];
  const supportingFiles = (record.attachments ?? []).filter(file => !previews.some(preview => preview.id === file.id));
  const htmlFile = previews.find(isHtmlDocument);
  const preferred = htmlFile ?? previews.find(file => /\.(png|jpe?g|webp|gif)$/i.test(file.name)) ?? previews[0];
  const immersive = !!htmlFile && template!=='research';
  const documents = previews.length > 0 && <div className="qd-delivery-previews">{previews.map((file) => <OutputPreview key={file.id} projectId={snap.project.id} outputId={record.outputId!} file={file} initialOpen={template!=='research' && file.id===preferred?.id} publishedAttachment={publishedAttachment} />)}</div>;
  const source = sourceAction ?? (() => sessionId ? openSourceSession(sessionId) : record.attemptId && openAttemptSource(taskId, record.attemptId));
  const download = async () => {
    try {
      const path=await saveProjectDocument({projectId:snap.project.id,title:record.title,format:'md',text:reportMarkdown(record)});
      if(path)toast('已保存到 '+path);
    } catch(reason) { toast(reason instanceof Error?reason.message:'导出失败。','error'); }
  };
  const scope=taskId && !projectReview && !snap.tasks[taskId]?.manualClosure ?
    resultAnnotationScope(snap.project.id,taskId,record.itemId,entry.artifactId ?? record.id) : undefined;
  return <HtmlAnnotationScope scope={scope}><article ref={resizeRef} className={`qd-delivery-document ${immersive ? 'has-visual-document' : ''}`} aria-label={`成果：${record.title}`}>
    <header className="qd-delivery-head">
      <div className="qd-delivery-meta"><span className={`qd-delivery-status ${(statusLabel === '已认可' || statusLabel === '已验收') || !statusLabel && status === '已确认' ? 'is-confirmed' : status.includes('核对') ? 'is-pending' : ''}`}>{statusLabel ?? status}</span><time>{resultTime(record.at)}</time></div>
      <h2>{record.title}</h2>
      {reviewEntry}
      <div className="qd-delivery-actions">
        <button type="button" className="qd-link" onClick={download}><Icon name="external" size={14} />导出全文</button>
        {(sessionId || record.attemptId) && <button type="button" className="qd-link" onClick={source}>来源会话<Icon name="external" size={14} /></button>}
        {record.outputId && allowEdit && <EditOutputButton outputId={record.outputId} />}
        {onTask && <button type="button" className="qd-link" onClick={onTask}>展开阅读<Icon name="arrow-right" size={14} /></button>}
      </div>
      {!reviewEntry && !statusLabel && status.includes('核对') && <p className="qd-delivery-notice">{status === '需重新核对' ? '任务要求或来源已变化，请重新核对这份成果。' : '这是候选交付，核对内容后再确认完成。'}</p>}
    </header>
    {template!=='research' && documents}
    <OutputPictures.Provider value={record.outputId ? { projectId: snap.project.id, outputId: record.outputId, files: entry.inlineAttachments ?? record.attachments ?? [], publishedAttachment } : undefined}>
    {immersive ? <details className="qd-result-text-details"><summary>交付摘要与说明</summary><div className="qd-delivery-body"><ResultContent text={record.text} runId={bodyRunId} template={template} title={record.title} /></div></details> : <div className="qd-delivery-body"><ResultContent text={record.text} runId={bodyRunId} template={template} title={record.title} /></div>}
    </OutputPictures.Provider>
    {template==='research' && documents}
    {!!(record.links?.length || supportingFiles.length) && <section className="qd-delivery-files"><h3>文件与参考资料</h3><OutputAssets report={{ ...record, attachments: supportingFiles }} /></section>}
    {!projectReview && taskId && <ResultReply key={record.id} snapshot={snap} taskId={taskId} entry={entry} />}
    <details className="qd-delivery-provenance"><summary>交付记录</summary><p>{record.origin === 'human' ? '人工提交' : snap.agents.find(agent => agent.id === record.agentId)?.name ?? 'Agent 提交'} · {resultTime(record.at)}</p><dl><div><dt>结果</dt><dd>{record.id}</dd></div>{sessionId && <div><dt>来源会话</dt><dd>{sessionId}</dd></div>}</dl></details>
  </article></HtmlAnnotationScope>;
}
