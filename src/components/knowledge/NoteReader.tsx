import {AnswerSources} from './AnswerSources';
import type { NoteTableSizes } from '../../data/noteTableSizes';
import { restoreTableSizes } from './noteTableLayout';
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import ReactMarkdown, { type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { locateSelection, type KnowledgeLibrary, type NoteExpansion } from '../../data/knowledgeNotes';
import { previewAnswerSelection } from '../../data/answerAnchor';
import {FlightItineraryCard} from '../../../ui/workbench/CheckFlight';
import {NoteRoutePreview} from '../../../ui/workbench/NoteRouteBlock';
import { findIdeaPassage, readableBlocks } from '../../data/noteBlocks';
import { isCardCode } from '../../../ui/workbench/NoteBlocks';
import type { OutputAttachment } from '../../data/types';
import { Icon } from '../ui/Icon';
import { LinkCard, NoteFileCard } from './NoteInlineCards';
import { safeNoteUrl } from '../../data/noteUrl';
import { DeferredNoteImage } from './NoteThumbnail';
import { NoteResultTray } from './NoteResultTray';
import { NoteAnswerFigure } from './NoteAnswerBody';
import { answerEmphasis, noteBlankLines } from './answerEmphasis';
import { NoteAnswerCopyButton } from './NoteAnswerCopyButton';
import { NoteCompletionChart } from './NoteWorkspaceAnswer';
import { NotePictureTools } from './NotePictureTools';
import './note-reader.css';

interface ReaderProps {
  library: KnowledgeLibrary;
  tableSizes?: NoteTableSizes;
  noteId: string;
  title: string;
  body: string;
  files: OutputAttachment[];
  incoming: OutputAttachment[];
  imageUrls: ReadonlyMap<string, string>;
  expansions?: NoteExpansion[];
}

const fileId = (url?: string) => url?.match(/^attachment:([a-z0-9-]+)$/i)?.[1];

type MarkdownElement = NonNullable<ExtraProps['node']>;
type MarkdownParent = Pick<MarkdownElement, 'children'>;
const ReaderContent = createContext<ReaderProps | null>(null);
function useReader() {
  const reader = useContext(ReaderContent);
  if (!reader) throw new Error('无法读取当前笔记');
  return reader;
}

function ReaderParagraph({children}:{children?:ReactNode}) {
  return <div className="qn-reader-paragraph">{children}</div>;
}

function ReaderSlot({node, children}:ExtraProps & {children?:ReactNode}) {
  const {expansions,noteId,files,library,imageUrls} = useReader();
  const index = node?.properties.readerAnswerIndex;
  if (typeof index !== 'number') return <div>{children}</div>;
  const item = expansions?.[index];
  if (!item) return null;
  return <section className="qn-reader-answer"><NoteResultTray key={item.id} noteId={noteId} answer={item} files={files} library={library} imageUrls={imageUrls}
    answerTools={<>{item.workspace && <NoteCompletionChart result={item.workspace}/>}
      {!!item.sources?.length && <AnswerSources sources={item.sources}/>}
      <NoteAnswerCopyButton answer={item.answer} noteId={noteId} files={files}/></>}/></section>;
}

// A paragraph may cover several soft lines, even inside an emphasis span or link.
// Split only at the source newline where a result belongs, keeping markup on either side.
function splitReaderLine(children:MarkdownElement['children'], line:number, endOffset:number):
  [MarkdownElement['children'], MarkdownElement['children']] | undefined {
  for (const [i, child] of children.entries()) {
    const pos = child.position;
    if (!pos) continue;
    if (pos.start.line > line) return [children.slice(0,i), children.slice(i)];
    if (pos.end.line <= line) continue;
    const before = children.slice(0,i), after = children.slice(i+1);
    const boundary = {line:line+1, column:1, offset:endOffset+1};
    if (child.type === 'element') {
      if (child.tagName === 'br') return [before, after];
      const parts = splitReaderLine(child.children, line, endOffset);
      if (!parts) continue;
      if (parts[0].length) before.push({...child, children:parts[0]});
      if (parts[1].length) after.unshift({...child, children:parts[1], position:{start:boundary,end:pos.end}});
    } else if (child.type === 'text') {
      const lines = child.value.split(/\r?\n/);
      const count = line - pos.start.line + 1;
      if (lines.length <= count) continue;
      before.push({...child, value:lines.slice(0,count).join('\n')});
      after.unshift({...child, value:lines.slice(count).join('\n'), position:{start:boundary,end:pos.end}});
    } else continue;
    return [before, after];
  }
}

function answerPlacement(body:string, answers:NoteExpansion[]) {
  return () => (tree:MarkdownParent) => {
    // Find the innermost Markdown block containing the end of the selection.
    // Place list/table results inside their item/cell so the document stays valid.
    function attach(parent:MarkdownParent, at:number, slot:MarkdownElement):boolean {
      for (const [i, node] of parent.children.entries()) {
        if (node.type !== 'element' || node.position?.start.offset === undefined ||
          node.position.end.offset === undefined || at < node.position.start.offset || at >= node.position.end.offset) continue;
        if (attach(node, at, slot)) return true;
        if (['p','li','td','th','blockquote'].includes(node.tagName)) {
          const lineEnd = body.indexOf('\n', at);
          const split = lineEnd >= 0 && lineEnd < node.position.end.offset
            ? splitReaderLine(node.children, body.slice(0,lineEnd).split('\n').length, lineEnd)
            : undefined;
          if (split) node.children = [...split[0], slot, ...split[1]];
          else node.children.push(slot);
          return true;
        }
        if (/^(h[1-6]|pre|hr|table)$/.test(node.tagName)) {
          // Add after earlier results sharing this heading or code block.
          let after = i + 1;
          while (after < parent.children.length) {
            const sibling = parent.children[after];
            if (sibling.type !== 'element' || sibling.properties.readerAnswerIndex === undefined) break;
            after++;
          }
          parent.children.splice(after, 0, slot);
          return true;
        }
      }
      return false;
    }
    const detached:MarkdownElement[] = [];
    for (const [index, item] of answers.entries()) {
      if (!item.answer.trim() || (item as NoteExpansion & {insertedIntoBodyAt?:string}).insertedIntoBodyAt) continue;
      const slot:MarkdownElement = {type:'element', tagName:'div', properties:{readerAnswerIndex:index}, children:[]};
      let at:number | undefined;
      if (item.sourceIdeaId) {
        const idea = findIdeaPassage(body, item.sourceIdeaId);
        if (idea) at = idea.offset + idea.markdown.trimEnd().length - 1;
      } else {
        const selection = previewAnswerSelection(body, item);
        const start = selection && locateSelection(body, selection);
        if (selection && start !== undefined) at = start + selection.quote.trimEnd().length - 1;
      }
      if (at === undefined || !attach(tree, at, slot)) detached.push(slot);
    }
    if (detached.length) tree.children.push({type:'element', tagName:'aside',
      properties:{className:['qn-reader-detached']}, children:[{type:'element',tagName:'small',properties:{},children:[{type:'text',value:'原文位置已变化'}]}, ...detached]});
  };
}

function attachmentKey(file?:OutputAttachment, pending=false) {
  return file && JSON.stringify([file.id,file.sha256,file.name,file.type,file.size,pending]);
}

// The parser can run again when an answer arrives. Component identity must
// survive a refresh so the current attachment and its dialog stay mounted.
const readerComponents: ComponentProps<typeof ReactMarkdown>['components'] = {
  div: ReaderSlot,
  pre: function ReaderBlock({node,children}) {
    const {library,noteId} = useReader();
    const code=node?.children[0];
    if(code?.type==='element' && code.tagName==='code' && Array.isArray(code.properties.className)
        && code.properties.className.includes('language-quandeck') && code.children[0]?.type==='text') {
      try {
        const block=JSON.parse(code.children[0].value);
        if((block?.kind==='flight' || (block?.kind==='booking' && block.fields?.category==='航班')) &&
          isCardCode(code.children[0].value,code.properties.className))return <FlightItineraryCard fields={block.fields}/>;
        const versions=library.notes.find(note=>note.id===noteId)?.routeCards;
        const card=block?.kind==='route' && versions?.[block.fields?.versionId];
        if(card) return <NoteRoutePreview key={block.fields.versionId} card={card}/>;
      } catch { /* Other code fences render with the standard note reader. */ }
    }
    return <NoteAnswerFigure>{children}</NoteAnswerFigure>;
  },
  code: function ReaderCode({node, children, className}) {
    const {body} = useReader();
    const raw = String(children).replace(/\n$/, '');
    const start = node?.position?.start.offset, end = node?.position?.end.offset;
    if (start !== undefined && end !== undefined && isCardCode(raw, node?.properties.className))
      return <span className="qn-reader-component">{readableBlocks(body.slice(start,end))}</span>;
    return <code className={className}>{children}</code>;
  },
  p: ReaderParagraph,
  a: function ReaderLink({ href, title: label, children }) {
    const {noteId,files,incoming} = useReader();
    const id = fileId(href);
    if (id) {
      const file = files.find(item=>item.id===id);
      const pending = id.startsWith('pending-') || incoming.some(item=>item.id===id);
      return <NoteFileCard key={attachmentKey(file,pending)} noteId={noteId} file={file} label={String(children)} pending={pending}/>;
    }
    if (label === '预览卡片' && href) return <LinkCard key={href} url={href} label={String(children)} />;
    return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
  },
  img: function ReaderImage({ src, alt }) {
    const {noteId,files,imageUrls} = useReader();
    const id = fileId(typeof src === 'string' ? src : undefined);
    const file = files.find(value=>value.id===id);
    if (file) return <DeferredNoteImage key={attachmentKey(file)} noteId={noteId} file={file} alt={alt || '笔记插图'}/>;
    const url = imageUrls.get(id ?? '');
    return url ? <img src={url} data-note-image={id} alt={alt || '笔记插图'} /> : <span>{alt || '图片'}</span>;
  },
};

export function NoteReader(props: ReaderProps) {
  const {tableSizes,noteId,title,body,expansions} = props;
  const [isReading, setReading] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const page = useRef<HTMLElement>(null);
  const article = useRef<HTMLElement>(null);
  const entry = useRef<HTMLButtonElement>(null);
  const origin = useRef<{ x: number; y: number; focus: HTMLElement | null; range?: Range } | null>(null);

  useLayoutEffect(() => {
    const surface = page.current;
    if (!isReading || !surface) return;
    const changed = () => {
      if (document.fullscreenElement !== surface) dialog.current?.close();
    };
    surface.addEventListener('fullscreenchange', changed);
    return () => surface.removeEventListener('fullscreenchange', changed);
  }, [isReading]);

  useLayoutEffect(() => {
    if (isReading && article.current) restoreTableSizes(article.current, tableSizes);
  }, [isReading, tableSizes, body]);

  function open() {
    const focus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const selection = window.getSelection();
    const range = focus?.isContentEditable && selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined;
    origin.current = { x: scrollX, y: scrollY, focus, range };
    // Mount within this click so the native fullscreen request retains its user gesture.
    flushSync(() => setReading(true));
    dialog.current?.showModal();
    if (document.fullscreenEnabled && page.current) {
      // The modal also fills the window when the host cannot grant fullscreen.
      void page.current.requestFullscreen().catch(() => {});
    }
  }

  function close() {
    if (document.fullscreenElement === page.current && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => dialog.current?.close());
    } else dialog.current?.close();
  }

  function restore() {
    const previous = origin.current;
    origin.current = null;
    setReading(false);
    if (!previous) return;
    const focus = previous.focus?.isConnected && previous.focus !== document.body ? previous.focus : entry.current;
    focus?.focus({ preventScroll: true });
    if (previous.range?.commonAncestorContainer.isConnected) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(previous.range);
    }
    window.scrollTo({ left: previous.x, top: previous.y, behavior: 'instant' });
  }

  const markdown = useMemo(() => isReading && <ReactMarkdown skipHtml
    remarkPlugins={[remarkGfm,noteBlankLines,[answerEmphasis,{starts:new Set(expansions?.map(a=>a.answer.trim().split('\n',1)[0]))}]]}
    rehypePlugins={[answerPlacement(body,expansions ?? [])]} components={readerComponents}
    urlTransform={url => fileId(url) ? url : safeNoteUrl(url)}>{body}</ReactMarkdown>,
  [isReading,body,expansions]);

  return <>
    <button type="button" ref={entry} className="qd-note-share" aria-label="全屏阅读" title="全屏阅读"
      aria-haspopup="dialog" onMouseDown={e => e.preventDefault()} onClick={open}><Icon name="expand" size={19} /></button>
    {isReading && createPortal(<dialog ref={dialog} className="qn-reader-dialog" aria-label="笔记全屏阅读"
      onClose={event => { if (event.target === event.currentTarget) restore(); }}
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}>
      <section ref={page} className="qn-reader-page" tabIndex={0}>
        <button data-qd-dismiss type="button" className="qn-reader-close" aria-label="退出全屏阅读" title="退出全屏阅读（Esc）" onClick={close}>
          <Icon name="close" size={22} />
        </button>
        <article className="qn-reader-copy qd-answer-content" ref={article} tabIndex={-1}>
          {title && <h1>{title}</h1>}
          <ReaderContent.Provider key={noteId} value={props}>{markdown}</ReaderContent.Provider>
        </article>
        <NotePictureTools root={article}/>
      </section>
    </dialog>, document.body)}
  </>;
}
