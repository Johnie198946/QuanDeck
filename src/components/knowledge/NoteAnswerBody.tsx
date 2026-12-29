import {noteExpansionTravelFields} from '../../data/noteTravelContext';
import {TravelReceiptContent} from './TravelReceiptContent';
import { HtmlPreview } from '../runtime/HtmlPreview';
import { standaloneHtml } from '../runtime/htmlAnnotation';
import { InlineAttachmentPreview } from '../runtime/AttachmentPreview';
import { ReplyResourceImage } from '../results/ReplyResourcePreview';
import {ReceiptNote,useReplyMarkdownPlugins} from '../results/receiptMarkdownSections';
import { createContext, useContext, isValidElement, memo, useState } from "react";
import type { KnowledgeLibrary, NoteExpansion } from "../../data/knowledgeNotes";
import type { OutputAttachment } from "../../data/types";
import { DeferredNoteImage } from "./NoteThumbnail";
import { NoteAnswerChart, readNoteChart } from "./NoteAnswerChart";
import { FigureCode } from "../runtime/FigureCode";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";

import { answerEmphasis } from "./answerEmphasis";
import { Icon, type IconName } from "../ui/Icon";

const answerSections = new Map<string, IconName>([
  ['路线选择','map'], ['乘车步骤','transit'], ['下车后步行','walking'], ['步行路线','walking'],
  ['行程依据', 'calendar'], ['接驳安排', 'map'], ['住宿建议', 'bed'], ['待核实', 'alert'],
]);

export function NoteAnswerFigure({children, expansion}: {children?: React.ReactNode; expansion?: NoteExpansion}) {
  if (
    isValidElement<{ className?: string; children?: unknown }>(children) &&
    children.props.className === "language-quandeck-chart" &&
    typeof children.props.children === "string"
  ) {
    const chart = readNoteChart(children.props.children);
    if (
      chart &&
      expansion?.workspace?.noteList &&
      chart.series.length === 1 &&
      chart.labels.length === 3
    ) {
      const states = chart.labels.map((label) => {
        if (/部分|半|partial/i.test(label)) return "partial";
        if (/未划|未画|没划|没画|未完成|open/i.test(label)) return "open";
        if (/已划|已画|全部划|完全划|已完成|struck/i.test(label)) return "struck";
        return "";
      });
      // The source card already plots these three verified categories.
      if (
        states.includes("open") &&
        states.includes("partial") &&
        states.includes("struck")
      )
        return null;
    }
    if (chart) return <NoteAnswerChart chart={chart} />;
  }
  return <FigureCode>{children}</FigureCode>;
}

// Resolve route suppression inside TravelReceiptContent, where the parsed cards are known.
function AnswerMarkdown(props:React.ComponentProps<typeof ReactMarkdown>) {
  return <ReactMarkdown {...props} rehypePlugins={useReplyMarkdownPlugins(true)}/>;
}

// Convert only complete top-level HTML cards to the sandboxed reader. Inline
// HTML and unsupported markup continue through skipHtml, never the app DOM.
function htmlCardBlocks(){
  return (tree:{children?:{type:string;value?:string;lang?:string}[]})=>{
    for(const node of tree.children??[]) {
      if(node.type==='html' && /^\s*(?:<!doctype html\b[^>]*>\s*)?<(html|article|section|main|div|table|figure)\b[\s\S]*<\/\1>\s*$/i.test(node.value??'')){
        node.type='code';
        node.lang='html';
      }
    }
  };
}

const FigureExpansion = createContext<NoteExpansion|undefined>(undefined);
function AnswerCode({children}:{children?:React.ReactNode}) {
  return <NoteAnswerFigure expansion={useContext(FigureExpansion)}>{children}</NoteAnswerFigure>;
}

export const NoteAnswerBody = memo(function NoteAnswerBody({
  text,
  imageUrls,
  noteId,
  runId,
  files,
  full = false,
  richCards = false,
  expansion,
  library,
}: {
  text: string;
  noteId?: string;
  runId?: string;
  files?: OutputAttachment[];
  full?: boolean;
  richCards?: boolean;
  expansion?: NoteExpansion;
  library?: KnowledgeLibrary;
  imageUrls: ReadonlyMap<string, string>;
}) {
  const [expanded, setExpanded] = useState(false);
  const note=useContext(ReceiptNote);
  const html = standaloneHtml(text);
  if (html !== undefined) return <HtmlPreview html={html} name="HTML 回复" runId={runId}/>;
  // Keep the original Markdown (including tables and fenced code) intact in the full view.
  const paragraphs = text.trim().split(/\n\s*\n/);
  const first = paragraphs.find((p) => p.trim() && !/^\s*(?:[#|>\x60~]|[-*+] |\d+[.)] )/u.test(p));
  const preview =
    !full &&
    !/(?:!\[[^\]]*\]\(|^`{3,}quandeck-(?:chart|flow|route(?:-map)?)\b)/m.test(text) &&
    text.length > 600 &&
    first &&
    first.length <= 380 &&
    paragraphs.length > 1
      ? first
      : undefined;
  const original=(
    <div className="qd-answer-reading">
      <div className="qd-answer-content" data-experience-note={expansion ? noteId : undefined} data-experience-answer={expansion?.id}>
        <FigureExpansion.Provider value={expansion}><AnswerMarkdown
          skipHtml
          remarkPlugins={richCards?[remarkGfm,answerEmphasis,htmlCardBlocks]:[remarkGfm, answerEmphasis]}
          urlTransform={(url, key) =>
            (key === "src" || key === "href") && /^attachment:[a-z0-9-]+$/i.test(url) ? url :
              (key === 'href' || richCards && key==='src') && runId && /^file:\/\/\//i.test(url) ? url : defaultUrlTransform(url)
          }
          components={{
            a: ({ href, children }) => {
              const isHtml = (file:OutputAttachment) => /\.html?$/i.test(file.name);
              const file = files?.find(file => isHtml(file) && href === 'attachment:' + file.id);
              if (file && noteId) return <InlineAttachmentPreview noteFile={{noteId,file}} attachment={{name:file.name,path:href!}}/>;
              if (href && runId && !href.startsWith('//') && /\.html?$/i.test(href) &&
                (!/^[a-z][\w+.-]*:/i.test(href) || /^file:\/\/\//i.test(href)))
                return <InlineAttachmentPreview runId={runId} attachment={{name:href.split('/').at(-1) || 'HTML 回复',path:href}}/>;
              return <a href={defaultUrlTransform(href || '') || undefined} target="_blank" rel="noreferrer">{children}</a>;
            },
            h2: ({node, children, ...attrs}) => {
              const heading = node?.children.length === 1 ? node.children[0] : undefined;
              const icon = heading?.type === 'text' && answerSections.get(heading.value.trim());
              return <h2 {...attrs} data-answer-section={icon || undefined}>
                {icon && <Icon name={icon} size={16}/>}{children}
              </h2>;
            },
            pre: richCards ? ({children})=>{
              if(isValidElement<{className?:string;children?:unknown}>(children) &&
                children.props.className?.toLowerCase()==='language-html' && typeof children.props.children==='string')
                return <HtmlPreview html={children.props.children} name="HTML 卡片" runId={runId}/>;
              return <AnswerCode>{children}</AnswerCode>;
            } : AnswerCode,
            img: ({ src, alt }) => {
              const label = alt || "笔记插图";
              if (typeof src === "string" && /^https:\/\//i.test(src))
                return <ReplyResourceImage key={src} src={src} alt={label} />;
              const id =
                typeof src === "string" && src.startsWith("attachment:") ? src.slice(11) : "";
              if(richCards && runId && src && !id && !src.startsWith('//') &&
                (!/^[a-z][\w+.-]*:/i.test(src) || /^file:\/\/\//i.test(src)) &&
                /\.(png|jpe?g|webp|gif|svg)$/i.test(src))
                return <InlineAttachmentPreview featured runId={runId}
                  attachment={{name:alt||src.split('/').at(-1)||'图片',path:src}}/>;
              const url = imageUrls.get(id);
              if (url) return <img src={url} alt={label} loading="lazy" decoding="async" />;
              const local = files?.find(
                (file) => file.id === id && file.type?.startsWith("image/"),
              );
              if (local && noteId)
                return <DeferredNoteImage key={id} noteId={noteId} file={local} alt={label} />;
              if (expansion && library && id) {
                const reads = [expansion.workspace, ...(expansion.additionalReads ?? [])];
                const entry = reads
                  .flatMap((read) => read?.noteList?.items ?? [])
                  .find((item) => item.images.some((img) => img.id === id));
                const candidates = entry
                  ? library.notes.filter((note) => note.id === entry.noteId)
                  : expansion.sourceIds?.includes("attachment:" + id)
                    ? library.notes.filter((note) =>
                        note.attachments.some((file) => file.id === id),
                      )
                    : [];
                const source = candidates.length === 1 ? candidates[0] : undefined;
                const picture =
                  source &&
                  source.attachments.find((f) => f.id === id && f.type?.startsWith("image/"));
                if (source && picture)
                  return (
                    <DeferredNoteImage
                      key={source.id + id}
                      noteId={source.id}
                      file={picture}
                      alt={label}
                    />
                  );
              }
              return <span>{label}（图片不可用）</span>;
            },
            table: ({ children }) => (
              <div className="qd-answer-table" tabIndex={0} role="region" aria-label="回答表格">
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {preview && !expanded ? preview : text}
        </AnswerMarkdown></FigureExpansion.Provider>
      </div>
      {preview && (
        <button
          type="button"
          className="qd-link qd-answer-fold"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "收起回答" : "展开完整回答"}
        </button>
      )}
    </div>
  );
  if(!expansion)return original;
  const history=library?.notes.find(n=>n.id===noteId)?.expansions ?? (note?.id===noteId ? note?.expansions : undefined);
  return <TravelReceiptContent reply={{id:expansion.id,at:expansion.at,title:expansion.question,projectId:expansion.discussionProjectId,
    ...noteExpansionTravelFields(expansion,history)
  }} body={text} answerFirst>{original}</TravelReceiptContent>;
});
