import {taskInputClipboardFiles} from '../../data/taskInput';
import {linkPassage} from './sharedLinks';
import {clipboardShare} from './notePaste';
import {ClearFormatGlyph} from './NoteFormatChoice';
import {formatNoteText} from '../../data/noteFormatting';
import {effectsReduced} from '../ui/useReducedEffects';
import { observeSelectionGesture } from '../ui/selectionGesture';
import { receiptPassage } from './receiptPassage';
import { answerEmphasis, noteBlankLines } from './answerEmphasis';
import { NoteWriterFigures, isAnswerFigure } from './NoteWriterFigures';
import { legacyAnswerRoutes, itineraryKey } from '../../data/maps/noteRoutePins';
import { noteIdeaCards, findIdeaPassage } from '../../data/noteBlocks';
import { BlockMenu, blockMarkdown, blockNode, hydrateBlocks, isCardCode, NoteBlocks, type BlockKind, type IdeaCardActions } from '../../../ui/workbench/NoteBlocks';
import { removeOutputFile } from '../../data/outputFiles';
import { KNOWLEDGE_FILES } from '../../data/knowledgeNotes';
import { desktopHost } from '../../integration/desktop';
import {readableDocument} from '../../data/documentText';
import {HeadingMenu} from './HeadingMenu';
import {CardButton} from './CardButton';
import {useWriterSentence} from './WriterSentence';
import { ReviewFormatBar } from '../../../ui/workbench/ReviewFormatBar';
import { useDoubleEnter } from '../../../ui/workbench/useDoubleEnter';
import { useReadingDetail, ReadingCover } from '../../../ui/workbench/ReadingDetailContext';
import { usePlaceWriter } from '../../../ui/workbench/usePlaceWriter';
import { itineraryMarkdown, ReadingItineraryInline } from '../../../ui/workbench/ReadingItineraryInline';
import { parseItinerary } from '../../data/maps/readingPlace';
import { sameTableSizes, type NoteTableSizes } from '../../data/noteTableSizes';
import { documentTableSizes, restoreTableSizes } from './noteTableLayout';
import { NoteTableTools } from './NoteTableTools';
import { memo, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { markNoteSource, notePassage, resolveNoteRange, type SelectedPassage } from './noteSelectionRange';
import { type NoteExpansion, type NoteSelection } from '../../data/knowledgeNotes';
import { writerLines } from './noteEditorLines';
import { todoLineText } from '../../data/noteTodos';
import { NoteProgressMarks } from './NoteProgressMarks';
import type { ProgressRow } from './noteProgressRows';
import { NoteLineActions, type NoteLineActionProps } from './NoteLineActions';
import { NoteInlineCards, safeNoteUrl } from './NoteInlineCards';
import type { OutputAttachment,Snapshot } from '../../data/types';
import { clipboardPictures, clipboardTables, insertClipboardTable, noteSelectionFormats } from './noteClipboard';
import { acquireNotePicture, isPreviewableNotePicture } from './NoteThumbnail';
import { NotePictureTools } from './NotePictureTools';
import { NoteInsertMenu } from './NoteInsertMenu';
import { Icon } from '../ui/Icon';
import { expandListMarker, paintFormat, sampleFormat, selectedParagraphStyle, type BrushFormat } from './writerFormatting';

type PictureLayout = (images: string[]) => string;

type WriterOptions = NoteLineActionProps & {
  unifiedToolbar?:boolean;
  onSendCard?:(selection:NoteSelection,body:string)=>Promise<string|undefined>;
  insertedAnswers: NoteExpansion[];
  ideaActions?: IdeaCardActions;
  projects:Snapshot[];uploadBlockImage:(files:File[])=>Promise<OutputAttachment[]>;
  progressRows:ProgressRow[];
  uploadedIds: ReadonlyMap<string, string>;
  noteId: string; files: OutputAttachment[]; incoming: OutputAttachment[];
  focusOnMount: boolean; targetLine?: number; targetQuote?: string; targetSelection?: NoteSelection;
  text: string; indexedText: string; refreshIndex: () => void; disabled: boolean; imageUrls: ReadonlyMap<string, string>;
  draftFiles: (files: File[], range: Range | undefined, imported?: ReadonlyMap<File,OutputAttachment>, layout?: PictureLayout) => void;
  onCardSaved?:()=>Promise<unknown>;
  tableSizes?: NoteTableSizes; onEdit: (text: string, sizes?: NoteTableSizes, mode?: 'typing') => void; onSelection: (selection?: SelectedPassage) => void;
  revisionHistory?: {undone?:boolean;toggle:()=>Promise<void>};
  editor: (value: WriterHandle) => void;
  onAttach: () => void; onChoosePicture: () => void; onTranscript: () => void;
};
export interface WriterHandle {
  rangeFor: (source:NoteSelection)=>Range|undefined;
  appendWorkBlock: (labels?:string[])=>void;
  openBlocks?: (range:Range, trigger:HTMLElement, selectedText:string, receiptAction?:(kind:BlockKind)=>void)=>void;
  insertFiles: (files: {file:File;url:string;id:string}[],range?:Range,layout?:PictureLayout)=>void;
  replaceFile: (from: string, to: string) => boolean;
  insertText: (text: string) => void;
}

const inlineId = (src?: string) => src?.match(/^attachment:([0-9a-z-]{1,80})$/i)?.[1];
const allowLink = safeNoteUrl;
const allowNoteHref = (href:string) => href.startsWith('#note-idea?card=') ? href : allowLink(href);
const escapePictureLabel = (value: string) => value.replace(/[\[\]\r\n]/g, ' ');
const escapeText = (value: string) => value.replace(/\u200b/g, '').replace(/\u00a0/g, ' ').replace(/[\\*`_~[\]]/g, '\\$&');

// Inline code and code fences normally serialize from textContent. When a selected
// word inside code becomes an idea, serialize the untouched code on each side.
function codeWithIdeas(node:HTMLElement) {
  const output:string[]=[];
  let text='';
  const block=node.tagName==='PRE';
  function flush() {
    if (!text) return;
    const longest=Math.max(0,...(text.match(/`+/g) ?? []).map(run=>run.length));
    const fence='`'.repeat(Math.max(block ? 3 : 1,longest+1));
    output.push(block ? '\n\n'+fence+'\n'+text.replace(/\n$/,'')+'\n'+fence+'\n\n'
      : fence+' '+text+' '+fence);
    text='';
  }
  function visit(child:Node) {
    if (child.nodeType===Node.TEXT_NODE) text+=child.textContent ?? '';
    else if (child instanceof HTMLElement && child.dataset.qdBlock) {
      flush(); output.push(blockMarkdown(child));
    } else child.childNodes.forEach(visit);
  }
  node.childNodes.forEach(visit);
  flush();
  // Empty HTML comments separate adjacent code spans without adding visible spaces.
  return output.join(block ? '\n\n' : '<!-- -->');
}

// Native edits can leave separate formatting runs touching after a deletion.
// Keep their delimiters distinct without adding any selectable characters.
function joinMarkdown(left: string, right: string) {
  const marker = right[0];
  const separate = (marker === '*' || marker === '~' || marker === '`') &&
    left.endsWith(marker) && !left.endsWith('\\' + marker);
  return separate ? left + '<!-- -->' + right : left + right;
}

function markdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeText(node.textContent ?? '');
  if (!(node instanceof HTMLElement) && !(node instanceof DocumentFragment)) return '';
  const content = () => Array.from(node.childNodes).map(markdown).reduce(joinMarkdown, '');
  if (node instanceof DocumentFragment) return content();
  if(node.hasAttribute('data-note-result-tray'))return '';
  if(node.dataset.noteFigure)return '\n\n' + (node.dataset.figureOriginal ?? node.dataset.noteFigure) + '\n\n';
  if(node.dataset.qdBlock)return blockMarkdown(node);
  if(node.dataset.readingItinerary)return itineraryMarkdown(node);
  const label = escapePictureLabel(node.dataset.label ?? '');
  if (node.dataset.noteFile) return `[${label}](attachment:${node.dataset.noteFile})`;
  if (node.dataset.noteLink && allowLink(node.dataset.noteLink)) return `[${label}](<${node.dataset.noteLink}> "预览卡片")`;
  const remote = node.dataset.noteRemoteImage;
  if (remote && allowLink(remote)) return `![${escapePictureLabel(node.dataset.alt ?? '')}](<${remote}>)`;
  const tag = node.tagName;
  if ((tag==='CODE' || tag==='PRE') && node.querySelector('[data-note-result-tray]')) {
    const clean=node.cloneNode(true) as HTMLElement;
    clean.querySelectorAll('[data-note-result-tray]').forEach(tray=>tray.remove());
    return markdown(clean);
  }
  if ((tag==='CODE' || tag==='PRE') && node.querySelector('[data-qd-block]')) return codeWithIdeas(node);
  switch (tag) {
    case 'IMG': {
      const id = node.dataset.noteImage;
      return id ? `![${escapePictureLabel(node.getAttribute('alt') || '图片')}](attachment:${id})` : '';
    }
    case 'BR': return '\n';
    case 'P': case 'DIV': return '\n\n' + content().trimEnd() + '\n\n';
    case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': return '\n\n' + '#'.repeat(Number(tag.slice(1))) + ' ' + content().trim() + '\n\n';
    case 'B': case 'STRONG': case 'EM': case 'I': case 'S': case 'STRIKE': case 'DEL': {
      // Chromium keeps the typing style around a <br> on Enter. Markdown
      // delimiters need real text at both ends or the index counts them as text.
      const value = content();
      const text = value.trim();
      if (!text) return value;
      const mark = tag === 'B' || tag === 'STRONG' ? '**' : tag === 'EM' || tag === 'I' ? '*' : '~~';
      const start = value.length - value.trimStart().length;
      return value.slice(0,start) + mark + text + mark + value.slice(start + text.length);
    }
    case 'BLOCKQUOTE': return '\n\n' + content().trim().split('\n').map(line => '> ' + line).join('\n') + '\n\n';
    case 'OL': case 'UL': return '\n\n' + Array.from(node.children).filter(item => item.tagName === 'LI').map((item, index) => {
      const bullet = tag === 'OL' ? (Number(node.getAttribute('start') ?? 1) + index) + '. ' : '- ';
      return bullet + markdown(item).trim().split('\n').join('\n' + ' '.repeat(bullet.length));
    }).join('\n') + '\n\n';
    case 'PRE': {
      const source = (node.textContent ?? '').replace(/\n$/, '');
      const language = node.querySelector(':scope > code')?.className.match(/(?:^|\s)language-([\w.+-]+)/)?.[1] ?? '';
      const fence = '`'.repeat(Math.max(3, ...(source.match(/`+/g) ?? []).map(run => run.length + 1)));
      return '\n\n' + fence + language + '\n' + source + '\n' + fence + '\n\n';
    }
    case 'CODE': return '`' + (node.textContent ?? '').replace(/`/g, '\\`') + '`';
    case 'A': {
      const href = allowNoteHref(node.getAttribute('href') ?? '');
      return href ? '[' + content() + '](<' + href + '>)' : content();
    }
    case 'HR': return '\n\n---\n\n';
    case 'TABLE': {
      const rows = Array.from(node.querySelectorAll('tr')).filter(row=>!row.closest('[data-note-result-tray]')).map(row =>
        '| ' + Array.from(row.children).map(cell => markdown(cell).trim().replace(/\|/g, '\\|').replace(/\n/g, ' ')).join(' | ') + ' |');
      const divider = '| ' + Array.from(node.querySelector('tr')?.children ?? []).map(() => '---').join(' | ') + ' |';
      return '\n\n' + [rows[0], divider, ...rows.slice(1)].join('\n') + '\n\n';
    }
    case 'INPUT': return node instanceof HTMLInputElement && node.type === 'checkbox' ? (node.checked ? '[x] ' : '[ ] ') : '';
    default: return content();
  }
}
const normalizeBody = (body: string) => body.replace(/\n{3,}/g, '\n\n').trim();
export const writerBody = (editor: HTMLElement) => normalizeBody(markdown(editor));

/** A long document can contain thousands of inline runs. Reuse only unchanged
 * paragraphs and headings. Native undo, IME and paste can replace arbitrary
 * nodes, including before a MutationObserver has delivered its callback. */
export function observeWriterBody(editor: HTMLDivElement) {
  const blocks = new WeakMap<Node, string>();
  function invalidate(changes: MutationRecord[]) {
    for (const change of changes) {
      let block = change.target;
      if (block === editor) {
        // A reinserted paragraph could have been edited while detached.
        change.addedNodes.forEach(node => blocks.delete(node));
        continue;
      }
      while (block.parentNode && block.parentNode !== editor) block = block.parentNode;
      blocks.delete(block);
    }
  }
  const observer = new MutationObserver(invalidate);
  observer.observe(editor, {childList:true, subtree:true, characterData:true, attributes:true});
  function readBlock(node: Node) {
    const cached = blocks.get(node);
    if (cached !== undefined) return cached;
    const value = markdown(node);
    // A checkbox's checked property can change without a DOM mutation.
    if (node instanceof HTMLElement && /^(?:P|H[1-6])$/.test(node.tagName) && !node.querySelector('input')) {
      blocks.set(node, value);
    }
    return value;
  }
  return {
    editor,
    read() {
      invalidate(observer.takeRecords());
      return normalizeBody(Array.from(editor.childNodes, readBlock).reduce(joinMarkdown, ''));
    },
    disconnect: () => observer.disconnect(),
  };
}

export const plainNoteBody = (value: string) => readableDocument(value)
  .replace(/(?<=[*~])<!-- -->(?=[*~])/gu, '')
  .replace(/\[([^\]]*)\]\(<(https?:\/\/[^>]+)> "预览卡片"\)/g, '$1（$2）')
  .replace(/(?<!!)\[([^\]]*)\]\(attachment:[^)]+\)/g, '[附件 $1]')
  .replace(/!\[([^\]]*)\]\(attachment:[^)]+\)/g, (_, title: string) => '[图片 ' + title + ']')
  .replace(/\[([^\]]*)\]\(<?(https?:\/\/[^>)]+)>?\)/g, (_, title: string, url: string) => title + '（' + url + '）')
  .replace(/^#{1,6}\s+/gm, '').replace(/\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~]+)~~/g, (_, b, i, s) => b ?? i ?? s)
  .replace(/\\([\\*`_~[\]])/g, '$1');

// The editor already contains the live text. Parse its Markdown only when the source index changes.
const NoteSource = memo(function NoteSource({ text, legacyRoutes, answerStarts }: { text: string; legacyRoutes: ReadonlyMap<string,string>; answerStarts:ReadonlySet<string> }) {
  return (<ReactMarkdown skipHtml remarkPlugins={[remarkGfm, noteBlankLines, [answerEmphasis, {starts:answerStarts}]]} rehypePlugins={[[markNoteSource,{isCardCode}]]} urlTransform={(url, key) => (key === 'src' || key === 'href') && inlineId(url) ? url : key==='href' ? allowNoteHref(url) : allowLink(url)}
        components={{
          table: ({children,node,...props}) => <div className="qd-answer-table" data-note-block-end={node?.position?.end.offset}><table {...props}>{children}</table></div>,
          pre: ({children,node,...props}) => {
            const code=node?.children[0];
            if (code?.type==='element' && code.tagName==='code' && isAnswerFigure(code.properties.className)) {
              const raw=text.slice(node?.position?.start.offset,node?.position?.end.offset);
              return <div contentEditable={false} data-note-line={(node?.position?.start.line ?? 1)-1}
                data-note-block-end={node?.position?.end.offset} data-note-figure={raw}/>;
            }
            return <pre {...props}>{children}</pre>;
          },
          a: ({href,title,children,node}) => {
          const itinerary = href ? parseItinerary(href) : undefined;
          const legacy=itinerary && legacyRoutes.get(itineraryKey(itinerary));
          if(legacy) return <span contentEditable={false} data-note-figure={legacy}
            data-figure-original={text.slice(node?.position?.start.offset,node?.position?.end.offset)}/>;
          if(itinerary && href)return <ReadingItineraryInline href={href} route={itinerary}/>;
          const id = inlineId(href);
          if (id || (href && title === '预览卡片')) return <span contentEditable={false} data-note-line={(node?.position?.start.line ?? 1) - 1}
            data-note-file={id} data-note-link={id ? undefined : href}>{children}</span>;
          return <a href={href} title={title || (href && !href.startsWith('#') ? '按住 ⌘ 或 Ctrl 点击打开网页' : undefined)}>{children}</a>;
        }, img: ({ src, alt, node }) => {
          const source = typeof src === 'string' ? src : '';
          const id = inlineId(source);
          if (id) return <img decoding="async" data-note-line={(node?.position?.start.line ?? 1) - 1} data-note-image={id}
            data-note-image-start={node?.position?.start.offset} data-note-image-end={node?.position?.end.offset} alt={alt ?? '图片'} />;
          if (source) return <span data-note-line={(node?.position?.start.line ?? 1) - 1} contentEditable={false} className="qd-writer-remote-picture" data-note-remote-image={source} data-alt={alt}>外部图片 · {alt || '图片'}</span>;
          return <span>{alt}</span>;
        } }}>
        {text}
      </ReactMarkdown>);
});

function ensureTrailingCaret(root: HTMLElement) {
  const last = root.lastElementChild;
  if (!last || root.lastChild !== last) return;
  const media = '[data-note-figure],[data-qd-block],[data-note-file],[data-note-link],[data-note-image],[data-note-remote-image],img';
  if (last.tagName !== 'HR' && !last.matches(media)) {
    if (!last.querySelector(media)) return;
    const copy = last.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(media).forEach(node => node.remove());
    if (copy.textContent?.trim()) return;
  }
  const paragraph = document.createElement('p');
  paragraph.append(document.createElement('br'));
  root.append(paragraph);
  return paragraph;
}

// Below the document, the editable sheet has a page of empty writing space.
// Borrow that space for one typing line. Never insert a sequence of newlines
// or dispatch an edit just because someone moved the caret.
function blankWritingLine(root: HTMLElement, y: number) {
  const tail = root.lastChild;
  const blank = tail instanceof HTMLParagraphElement &&
    (tail.innerHTML === '<br>' || tail.innerHTML === '');
  const edge = document.createRange();
  if (tail) {
    edge.selectNode(tail);
    const bottom = edge.getBoundingClientRect().bottom;
    const lineTop = blank ? tail.getBoundingClientRect().top : bottom;
    if (y < lineTop) return;
  }
  const line = blank ? tail : document.createElement('p');
  if (!blank) {
    line.append(document.createElement('br'));
    root.append(line);
  }
  // Keep native editing and IME, including after a list, a card or a heading.
  root.querySelectorAll(':scope > [data-writing-line]').forEach(el => el.removeAttribute('data-writing-line'));
  const scale = root.getBoundingClientRect().width / root.offsetWidth || 1;
  const distance = (y - line.getBoundingClientRect().top) / scale;
  const height = parseFloat(getComputedStyle(line).lineHeight);
  root.style.setProperty('--qd-writing-offset', Math.max(0, distance - height / 2) + 'px');
  line.setAttribute('data-writing-line', '');
  edge.setStart(line, 0);
  edge.collapse(true);
  return edge;
}

export function NoteWriter({ unifiedToolbar, onCardSaved,onSendCard,revisionHistory, insertedAnswers, ideaActions, projects,uploadBlockImage,tableSizes, progressRows, noteId, uploadedIds, files, incoming, focusOnMount, text, indexedText, refreshIndex, disabled, imageUrls, draftFiles, onEdit, onSelection, editor, onAttach, onChoosePicture, onTranscript, todos, targetTodo, targetLine, targetQuote, targetSelection, onEditTodo, onRemoveTodo, onCompleteTodo, onSendLine }: WriterOptions) {
  const readingDetail = useReadingDetail();
  const answerStarts = useMemo(() => new Set(insertedAnswers.map(answer=>answer.answer.trim().split('\n',1)[0])), [insertedAnswers]);
  const legacyRoutes = useMemo(() => legacyAnswerRoutes(insertedAnswers), [insertedAnswers]);
  const content = useRef<HTMLDivElement>(null);
  const insertRule = () => format('insertHTML', '<hr><p><br></p>');
  const doubleEnter = useDoubleEnter(!disabled, insertRule);
  const pinnedHeader = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The studio keeps the header in its own grid row. Only the standalone
    // page needs a document scroll inset and a measured column height.
    if (pinnedHeader.current?.closest('.qds-format-pane')) return;
    const header = pinnedHeader.current?.closest('.qr-reading-layout')?.querySelector<HTMLElement>('.qr-reading-page-head') ?? pinnedHeader.current;
    if (!header) return;
    // Keep caret and quote navigation clear of wrapped toolbar controls.
    const root = document.documentElement;
    const measure = () => root.style.setProperty('--qd-note-header-height', header.offsetHeight + 'px');
    measure();
    // The variable also sizes ancestors of the toolbar. Wait for the next
    // frame to avoid re-entering ResizeObserver as the controls wrap.
    let frame=0;
    const observer = new ResizeObserver(()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(measure);
    });
    observer.observe(header);
    return () => {cancelAnimationFrame(frame);observer.disconnect();root.style.removeProperty('--qd-note-header-height');};
  }, []);
  const initialFocus = useRef(focusOnMount);
  const seed = useRef<HTMLDivElement>(null);
  const paragraphs = useRef<ReturnType<typeof observeWriterBody> | undefined>(undefined);
  useLayoutEffect(() => () => {
    paragraphs.current?.disconnect();
    paragraphs.current = undefined;
  }, []);
  const lastSizes = useRef<NoteTableSizes | undefined>(undefined);
  const lastBody = useRef<string | undefined>(undefined);
  const lastRange = useRef<Range | undefined>(undefined);
  const blockMenu=useRef<HTMLDivElement>(null);
  const blockRange=useRef<Range|undefined>(undefined);
  const blockText=useRef<string|undefined>(undefined);
  const receiptBlockAction=useRef<((kind:BlockKind)=>void) | undefined>(undefined);
  function showBlocks(range:Range|undefined,source:HTMLElement,selectedText?:string,receiptAction?:(kind:BlockKind)=>void){
    receiptBlockAction.current=receiptAction;
    const menu=blockMenu.current;if(!menu)return;
    blockRange.current=range?.cloneRange();
    blockText.current=selectedText;
    const rect=source.getBoundingClientRect();
    menu.style.left=Math.max(8,Math.min(innerWidth-166,rect.left))+'px';
    menu.showPopover();
    menu.style.top=Math.max(8,Math.min(innerHeight-menu.offsetHeight-8,rect.bottom+4))+'px';
    menu.querySelector('button')?.focus();
  }
  function addBlock(kind:BlockKind){
    blockMenu.current?.hidePopover();
    if(disabled || !content.current)return;
    if (receiptBlockAction.current) {
      const apply=receiptBlockAction.current; receiptBlockAction.current=undefined; apply(kind); return;
    }
    const editor=content.current;
    const saved=blockRange.current;
    const selectedText=blockText.current;
    if (kind==='idea' && selectedText!==undefined) {
      if (!saved || saved.collapsed || !editor.contains(saved.commonAncestorContainer)) {
        setClipboardMessage('选段位置已变化，请重新选择。');
        return;
      }
      if (saved.cloneContents().querySelector('[contenteditable=false],img,hr')) {
        setClipboardMessage('请选择文字，选区中包含其他组件或图片。');
        return;
      }
      const idea=blockNode('idea',selectedText);
      setRange(saved);
      // One native edit preserves the original DOM and inline formatting for Cmd/Ctrl+Z.
      document.execCommand('insertHTML',false,idea.outerHTML);
      capture();
      return;
    }
    const range=saved && editor.contains(saved.endContainer)?saved.cloneRange():document.createRange();
    if(!saved || !editor.contains(saved.endContainer))range.selectNodeContents(editor);
    range.collapse(false);
    const element=range.startContainer instanceof Element?range.startContainer:range.startContainer.parentElement;
    const enclosing=element?.closest('[data-qd-block]');
    if(enclosing)range.setStartAfter(enclosing);
    range.collapse(true);
    const node=blockNode(kind);
    // A fenced route belongs between Markdown blocks. Split the surrounding paragraph
    // at the caret, preserving strong/emphasis, links and the text on both sides.
    if ((kind==='route' || kind==='flight') && range.startContainer!==editor) {
      let parent:Node=range.startContainer;
      while(parent.parentNode && parent.parentNode!==editor)parent=parent.parentNode;
      if(parent instanceof HTMLElement && parent.parentNode===editor){
        if(parent.matches('p,div,h1,h2,h3,h4,h5,h6,blockquote,ol,ul') && parent.contentEditable!=='false') {
          const tail=range.cloneRange();
          tail.setEnd(parent,parent.childNodes.length);
          const suffix=parent.cloneNode(false) as HTMLElement;
          suffix.append(tail.extractContents());
          parent.after(node);
          const meaningful=(block:HTMLElement)=>Boolean(block.textContent?.replace(/\u200b/g,'').trim() || block.querySelector('img,hr,[contenteditable=false]'));
          if(!meaningful(parent))parent.remove();
          const after=meaningful(suffix)?suffix:document.createElement('p');
          if(!after.hasChildNodes())after.append(document.createElement('br'));
          node.after(after);
          range.selectNodeContents(after);
          range.collapse(true);
          setRange(range);
          capture();
          return;
        }
        // Tables and verbatim blocks stay intact.
        range.setStartAfter(parent);range.collapse(true);
      }
    }
    const after=document.createElement('p');
    after.append(document.createElement('br'));
    const fragment=document.createDocumentFragment();
    fragment.append(node,after);
    range.insertNode(fragment);
    range.setStart(after,0);
    range.collapse(true);
    setRange(range);
    capture();
  }
  // A portal can contain a full table. Chromium may refuse a selection spanning
  // a non-editable table, silently leaving the old block after insertHTML.
  // Commit changes by stable node identity with no selection or focus dependency.
  async function writeSentence(node:HTMLElement,expected:string,next?:string,plain?:string){
    const root=content.current;
    if(disabled||!root?.contains(node)||node.dataset.qdBlock!==expected)
      throw Error('正文已变化，请重新打开卡片。');
    const paragraph=document.createElement('p');
    if(next)node.dataset.qdBlock=next;
    else{
      if(plain)plain.split('\n').forEach((line,i)=>{if(i)paragraph.append(document.createElement('br'));paragraph.append(line)});
      else paragraph.append(document.createElement('br'));
      node.replaceWith(paragraph);
    }
    if(writerBody(root).length>50000){
      if(next)node.dataset.qdBlock=expected;
      else paragraph.replaceWith(node);
      throw Error('笔记长度不足，请先缩短正文。');
    }
    capture();
    await onCardSaved?.();
  }
  function replaceBlock(node:HTMLElement, replacement?:string,plain?:string) {
    if (disabled || !content.current?.contains(node)) return;
    const selection=document.createRange();
    // Chromium needs editable endpoints to delete a non-editable block via the native undo stack.
    const before=document.createTextNode('\u200b');
    const after=document.createTextNode('\u200b');
    node.before(before);
    node.after(after);
    selection.setStart(before,0);
    selection.setEnd(after,after.length);
    setRange(selection);
    if (plain!==undefined) document.execCommand('insertText',false,plain);
    else if (replacement) {
      const next=node.cloneNode(false) as HTMLElement;
      delete next.dataset.instance;
      next.dataset.qdBlock=replacement;
      next.textContent='\u200b';
      document.execCommand('insertHTML',false,next.outerHTML);
    } else {
      document.execCommand('delete');
    }
    capture();
  }
  const placeWriter = usePlaceWriter({content,lastRange,disabled:disabled || !readingDetail,restore:setRange,save:capture,components:showBlocks,commit:readingDetail?.commitPlace});
  const [link, setLink] = useState<string>();
  const [paragraphStyle,setParagraphStyle]=useState("p");
  const [formatState, setFormatState] = useState({ bold: false, italic: false, strikeThrough: false });
  const [linkError, setLinkError] = useState(false);
  const [clipboardMessage, setClipboardMessage] = useState('');
  // Native navigation is suppressed in contenteditable. A plain click is
  // still an edit, and an explicit gesture uses the existing preview window.
  function openWriterLink(node: Node | null) {
    const link=(node instanceof Element ? node : node?.parentElement)?.closest('a[href]');
    if (!link || !content.current?.contains(link)) return false;
    const href=allowLink(link.getAttribute('href') || '');
    if (!href) return false;
    const open=desktopHost()?.openTaskWebPreview;
    if (open) void open(href,true).catch(()=>setClipboardMessage('暂时打不开原文，请稍后重试。'));
    else window.open(href,'_blank','noopener,noreferrer');
    return true;
  }
  const cards=useWriterSentence({root:content,lastRange,disabled,restore:setRange,capture:async()=>{capture();await onCardSaved?.()},body:()=>writerBody(content.current!)});
  const textStyles=()=> <HeadingMenu style={paragraphStyle} change={tag=>format('formatBlock',tag)} disabled={disabled}/>;
  useEffect(() => {
    if (!clipboardMessage) return;
    const timer = setTimeout(() => setClipboardMessage(''),3500);
    return () => clearTimeout(timer);
  }, [clipboardMessage]);
  const [brush, setBrush] = useState<BrushFormat>();
  const linkField = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (lastBody.current !== text && content.current && seed.current) {
      const hydrated = seed.current.cloneNode(true) as HTMLElement;
      hydrated.querySelectorAll('[data-source-start]').forEach(span => span.replaceWith(...span.childNodes));
      // Chromium can toggle <s> inside an editor, but treats <del> as an
      // immutable deletion. The persisted Markdown represents a text style.
      for (const deletion of hydrated.querySelectorAll('del')) {
        const strike = document.createElement('s');
        strike.append(...deletion.childNodes);
        deletion.replaceWith(strike);
      }
      hydrated.querySelectorAll<HTMLElement>('[data-note-file],[data-note-link]').forEach(card => {
        card.dataset.label = card.textContent ?? '';
      });
      // Markdown omits trailing empty paragraphs. Restore a typing line after terminal media and dividers.
      hydrateBlocks(hydrated);
      ensureTrailingCaret(hydrated);
      restoreTableSizes(hydrated, tableSizes);
      content.current.replaceChildren(...hydrated.childNodes);
      lastSizes.current = tableSizes;
      lastBody.current = text;
    }
    if (content.current && !sameTableSizes(lastSizes.current, tableSizes)) {
      restoreTableSizes(content.current, tableSizes);
      lastSizes.current = tableSizes;
    }
    content.current?.querySelectorAll<HTMLImageElement>('img[data-note-image]').forEach(image => {
      if (image.closest('[data-note-file]')) return;
      const url = imageUrls.get(image.dataset.noteImage ?? '');
      if (url && image.getAttribute('src') !== url) image.src = url;
      if (!url) image.removeAttribute('src');
    });
  }, [text, imageUrls, tableSizes]);
  useLayoutEffect(() => {
    if (initialFocus.current) content.current?.focus({ preventScroll: true });
  }, []);

  // A search result points at the original words, even after another paragraph moves.
  // Scrolling and painting a range keeps the writing caret and autosave untouched.
  useEffect(() => {
    if ((targetLine === undefined && !targetSelection) || !content.current || !seed.current) return;
    const root = content.current;
    const body = lastBody.current ?? '';
    // Never cache glyphs for new text against the previous Markdown index.
    if(body!==indexedText)return;
    const lines = targetSelection ? [] : writerLines(root, seed.current, body);
    const quote = targetQuote && todoLineText(targetQuote);
    let found = lines.find(line => line.lineIndex === targetLine && (!quote || line.text === quote));
    if (!found && quote) {
      const matches = lines.filter(line => line.text === quote);
      if (matches.length === 1) found = matches[0];
    }
    // The contents of an idea live in a textarea, not in the writer's text
    // glyphs. Only reveal an exact, unambiguous card from the saved selection.
    if(targetSelection?.quote.includes('quandeck')){
      const [idea]=noteIdeaCards(targetSelection.quote).keys();
      const passage=idea&&findIdeaPassage(body,idea);
      if(passage&&passage.markdown===targetSelection.quote){
        const field=Array.from(root.querySelectorAll<HTMLElement>('[data-idea-select]')).find(node=>node.dataset.ideaSelect===idea);
        const card=field?.closest<HTMLElement>('.qnb-idea');
        if(!card)return;
        const clear=()=>{delete card.dataset.recalled;};
        card.dataset.recalled='true';
        card.scrollIntoView({block:'nearest'});
        root.addEventListener('pointerdown',clear,{once:true});
        root.addEventListener('keydown',clear,{once:true});
        return ()=>{clear();root.removeEventListener('pointerdown',clear);root.removeEventListener('keydown',clear);};
      }
    }
    const range = targetSelection ? resolveNoteRange(root,seed.current,body,targetSelection) : found?.range;
    if (!range) return;
    const clear = () => globalThis.CSS?.highlights?.delete('qd-recalled-passage');
    if (typeof Highlight === 'function') CSS.highlights.set('qd-recalled-passage', new Highlight(range));
    const frame = requestAnimationFrame(() => {
      const sticky = (root.closest('.qr-reading-layout')?.querySelector('.qr-reading-page-head') ?? root.closest('.qd-note-edit')?.querySelector('.qd-note-sticky-header'))?.getBoundingClientRect().height ?? 0;
      const rect = range.getBoundingClientRect();
      const column=root.closest<HTMLElement>('.qr-editor-columns > .qr-reading-main');
      const viewport=column?.getBoundingClientRect();
      const top=viewport?.top ?? sticky, bottom=viewport?.bottom ?? innerHeight;
      if (rect.top < top || rect.bottom > bottom) (column ?? window).scrollBy(0,rect.top-(top+bottom)/2);
    });
    root.addEventListener('pointerdown', clear, {once:true});
    root.addEventListener('keydown', clear, {once:true});
    return () => {
      cancelAnimationFrame(frame);
      clear();
      root.removeEventListener('pointerdown', clear);
      root.removeEventListener('keydown', clear);
    };
  }, [noteId, targetLine, targetQuote, targetSelection]);

  function capture(notify = true, mode?: 'typing') {
    if (!content.current) return;
    // Native redo may restore the original insertion, including its temporary id.
    if (uploadedIds.size) for (const inline of content.current.querySelectorAll<HTMLElement>('[data-note-file^="pending-"],[data-note-image^="pending-"]')) {
      const key = inline.dataset.noteFile ? 'noteFile' : 'noteImage';
      const id = uploadedIds.get(inline.dataset[key]!);
      if (id) inline.dataset[key] = id;
    }
    if (paragraphs.current?.editor !== content.current) {
      paragraphs.current?.disconnect();
      paragraphs.current = content.current.childElementCount >= 12 ? observeWriterBody(content.current) : undefined;
    }
    const body = paragraphs.current?.read() ?? writerBody(content.current);
    const sizes = documentTableSizes(content.current);
    if (body === lastBody.current && sameTableSizes(lastSizes.current,sizes)) return;
    lastBody.current = body;
    lastSizes.current = sizes;
    if (notify) onEdit(body, sizes, mode);
  }

  function setRange(range?: Range) {
    const node = content.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (!selection) return;
    if (!range || !node.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(node);
      range.collapse(false);
    }
    const container = range.startContainer;
    const card = (container instanceof Element ? container : container.parentElement)?.closest('[data-note-file],[data-note-link]');
    if (card) {
      range = document.createRange();
      range.setStartAfter(card);
      range.collapse(true);
    }
    selection.removeAllRanges();
    selection.addRange(range);
  }

  useLayoutEffect(() => {
    editor({
      openBlocks:readingDetail && !disabled ? showBlocks : undefined,
      insertFiles(files,range,layout) {
        if(!files.length)return;
        setRange(range ?? lastRange.current);
        const insertions = files.map(({file,url,id})=>{
          if(!url && (!desktopHost()?.readKnowledgePicturePreview || !isPreviewableNotePicture(file)))
            return cardElement('noteFile',id,file.name).outerHTML;
          const picture=document.createElement('img');
          picture.dataset.noteImage=id;
          picture.alt=escapePictureLabel(file.name);
          if (url) picture.src=url;
          if (readingDetail) {
            picture.setAttribute('role','button');
            picture.setAttribute('aria-label','放大图片，'+file.name);
            picture.tabIndex=0;
          }
          return picture.outerHTML;
        });
        const html=insertions.join('<br>');
        const collage=files.length>1 && files.every(({file})=>isPreviewableNotePicture(file));
        document.execCommand('insertHTML',false,layout ? layout(insertions) : collage ? '<div><br></div><div>'+html+'</div><div><br></div>' : html+'<br>');
        const tail = content.current && ensureTrailingCaret(content.current);
        if (tail) {
          const caret = document.createRange();
          caret.setStart(tail, 0);
          caret.collapse(true);
          setRange(caret);
        }
        capture();
      },
      replaceFile(from, to) {
        const key = CSS.escape(from);
        const object = content.current?.querySelector<HTMLElement>(`[data-note-image="${key}"],[data-note-file="${key}"]`);
        if (!object) return false;
        if (to) object.dataset[object.dataset.noteFile ? 'noteFile' : 'noteImage'] = to;
        else object.remove();
        capture(false);
        return true;
      },
      rangeFor:source=>content.current&&seed.current
        ?resolveNoteRange(content.current,seed.current,lastBody.current??'',source):undefined,
      appendWorkBlock(labels) {
        const root=content.current;
        if(disabled||!root)return;
        // Append at the end, never over the last selection. Keep this a single
        // native undo operation and let the existing Markdown writer save it.
        const element=labels?document.createElement('ul'):blockNode('idea');
        if(labels)for(const label of labels){
          const item=document.createElement('li');
          item.textContent=label+'：';element.append(item);
        }
        const ideaId=!labels&&JSON.parse(element.dataset.qdBlock!).id;
        setRange();
        if(!document.execCommand('insertHTML',false,element.outerHTML+'<p><br></p>')){
          setClipboardMessage('插入失败，请在正文中重试。');return;
        }
        capture();
        requestAnimationFrame(()=>{
          if(!root.isConnected)return;
          if(ideaId){
            const input=root.querySelector<HTMLTextAreaElement>('[data-idea-select="'+ideaId+'"]');
            input?.focus({preventScroll:true});input?.scrollIntoView({block:'center'});
          }else{
            const list=Array.from(root.querySelectorAll('ul')).filter(ul=>!ul.closest('[contenteditable=false]')).at(-1);
            const line=list?.querySelector('li');
            if(!line)return;
            const range=document.createRange();
            range.selectNodeContents(line);range.collapse(false);setRange(range);
            line.scrollIntoView({block:'center'});
          }
        });
      },
      insertText(value) { setRange(lastRange.current); document.execCommand('insertText', false, value); capture(); },
    });
  });

  const inspectSelection = useEffectEvent(() => {
    const selection = window.getSelection(), node = content.current;
    if (document.activeElement?.closest('[data-note-prompt]')) return;
    if (!selection?.rangeCount || !node || node.dataset.formatBrush === 'true') { onSelection(undefined); return; }
    const range = selection.getRangeAt(0);
    const receipt=receiptPassage(noteId,range);
    if (receipt) { onSelection(receipt); return; }
    const endpoint=(edge:Node)=>edge instanceof Element ? edge : edge.parentElement;
    if (endpoint(range.startContainer)?.closest('[data-note-result-tray]') || endpoint(range.endContainer)?.closest('[data-note-result-tray]')) { onSelection(undefined); return; }
    if (!node.contains(range.commonAncestorContainer)) { onSelection(undefined); return; }
    lastRange.current = range.cloneRange();
    setParagraphStyle(selectedParagraphStyle(node));
    const next = { bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), strikeThrough: document.queryCommandState('strikeThrough') };
    setFormatState(old => old.bold === next.bold && old.italic === next.italic && old.strikeThrough === next.strikeThrough ? old : next);
    if (range.collapsed || !seed.current) { onSelection(undefined); return; }
    refreshIndex();
    onSelection(notePassage(node, seed.current, text, range));
  });
  const clearSelectionActions = useEffectEvent(() => onSelection(undefined));
  useEffect(() => {
    const drag=observeSelectionGesture({
      owns:target=>!target.closest('button,summary,input,textarea,select') &&
        (!!content.current?.contains(target) || target.closest<HTMLElement>('[data-clip-receipt]')?.dataset.clipNote===noteId),
      onStart:clearSelectionActions,
      onSettle:inspectSelection,
    });
    const changed=()=>{if(!drag.active())inspectSelection();};
    document.addEventListener('selectionchange',changed);
    return ()=>{
      drag.dispose();
      document.removeEventListener('selectionchange',changed);
    };
  }, [noteId]);

  function format(command: string, value?: string) {
    if (disabled) return;
    if (revisionHistory && command === (revisionHistory.undone ? 'redo' : 'undo')) {
      void revisionHistory.toggle();
      return;
    }
    const node = content.current;
    const selection = window.getSelection();
    // Recreating an identical collapsed selection discards pending typing styles.
    if (!node || document.activeElement !== node || !selection?.anchorNode || !node.contains(selection.anchorNode)) setRange(lastRange.current);
    document.execCommand(command, false, value);
    if(node)setParagraphStyle(selectedParagraphStyle(node));
    capture();
    setFormatState({ bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), strikeThrough: document.queryCommandState('strikeThrough') });
  }

  useEffect(() => {
    const node = content.current;
    if (!node || disabled) return;
    function handleMarker(event: InputEvent) {
      if (node && expandListMarker(node, event)) capture();
    }
    node.addEventListener('beforeinput', handleMarker);
    return () => node.removeEventListener('beforeinput', handleMarker);
  }, [disabled, onEdit]);

  function insertTable(rows: number, columns: number) {
    setRange(lastRange.current);
    const table = document.createElement('table');
    table.dataset.inserted = 'true';
    const header = table.createTHead().insertRow();
    const tbody = table.createTBody();
    for (let r = 0; r < rows; r++) {
      const row = r === 0 ? header : tbody.insertRow();
      for (let c = 0; c < columns; c++) {
        const cell = row.appendChild(document.createElement(r === 0 ? 'th' : 'td'));
        cell.appendChild(document.createElement('br'));
      }
    }
    document.execCommand('insertHTML', false, table.outerHTML + '<p><br></p>');
    const inserted = content.current?.querySelector<HTMLTableElement>('table[data-inserted]');
    if (inserted) {
      delete inserted.dataset.inserted;
      const caret = document.createRange();
      caret.setStart(inserted.rows[0].cells[0], 0);
      caret.collapse(true);
      setRange(caret);
    }
    capture();
  }

  function clearTextStyle() {
    const node=content.current;
    if(!node||disabled)return;
    const selection=getSelection();
    if(!selection?.rangeCount||!node.contains(selection.anchorNode))setRange(lastRange.current);
    const picked=getSelection();
    const range=picked?.rangeCount?picked.getRangeAt(0):undefined;
    if(!range||!node.contains(range.commonAncestorContainer)||range.collapsed||!range.toString().trim()){
      setClipboardMessage('请先选中要清除格式的文字。');return;
    }
    const target=range.startContainer instanceof HTMLElement?range.startContainer:range.startContainer.parentElement;
    if(target?.closest('pre,code,[contenteditable=false]')||range.cloneContents().querySelector('pre,code,img,[contenteditable=false]')){
      setClipboardMessage('请选择代码和组件以外的文字。');return;
    }
    setBrush(undefined);
    const paragraph=target?.closest('p,h1,h2,h3,h4,h5,h6,blockquote');
    if(paintFormat(node,{paragraph:'p',inline:{bold:false,italic:false,strikeThrough:false}})){
      capture();
      if(!effectsReduced())paragraph?.animate([{backgroundColor:'var(--qd-violet-soft)'},{backgroundColor:'transparent'}],{duration:620});
    }
  }

  function toggleBrush() {
    if (brush || disabled) { setBrush(undefined); return; }
    const node = content.current;
    if (!node) return;
    setRange(lastRange.current);
    setBrush(sampleFormat(node));
  }

  function finishBrush() {
    if (brush && !disabled && content.current && paintFormat(content.current, brush)) {
      setBrush(undefined);
      capture();
    }
  }

  function cardElement(key: 'noteLink' | 'noteFile', value: string, label: string) {
    const element = document.createElement('span');
    element.contentEditable = 'false';
    element.dataset[key] = value;
    element.dataset.label = escapePictureLabel(label);
    element.textContent = element.dataset.label;
    return element;
  }
  function insertLinkCard(url: string, range = lastRange.current,shareLabel?:string) {
    setRange(range);
    const label = shareLabel || window.getSelection()?.toString().trim() || url;
    const element = cardElement('noteLink', url, label);
    document.execCommand('insertHTML', false, element.outerHTML + ' ');
    capture();
  }

  async function loadClipboardPicture(id:string,src:string) {
    const saved = files.find(file => file.id === id);
    if (saved) {
      const handle = acquireNotePicture(noteId, saved);
      try { return await (await fetch(await handle.url)).blob(); } finally { handle.release(); }
    }
    if (src.startsWith('blob:')) {
      try { return await (await fetch(src)).blob(); } catch { /* Draft preview is no longer available. */ }
    }
    throw Error('请等图片保存后再复制。');
  }

  function copySelection(event: ClipboardEvent<HTMLDivElement>) {
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!content.current?.contains(range.commonAncestorContainer)) return;
    // A selection made inside a reply is ordinary copyable content. A selection
    // across the writer instead owns only the user's note, excluding linked receipts.
    const common = range.commonAncestorContainer;
    const element = common instanceof Element ? common : common.parentElement;
    if (element?.closest('[data-note-result-tray]')) return;
    const fragment = range.cloneContents();
    const trays = fragment.querySelectorAll('[data-note-result-tray]');
    trays.forEach(tray => tray.remove());
    const clean = document.createElement('div');
    if (trays.length) clean.append(fragment.cloneNode(true));
    const text = trays.length ? plainNoteBody(writerBody(clean)) : range.toString();
    const images = fragment.querySelectorAll('img[data-note-image]');
    if (!images.length || (images.length===1 && !text.trim()) || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      if (trays.length) {
        event.preventDefault();
        event.clipboardData.setData('text/plain',text);
        event.clipboardData.setData('text/html',clean.innerHTML);
      }
      return;
    }
    event.preventDefault();
    const plain = new Blob([text],{type:'text/plain'});
    const {html,png} = noteSelectionFormats(fragment,loadClipboardPicture);
    void navigator.clipboard.write([new ClipboardItem({'text/plain':plain,'text/html':html,'image/png':png.then(value=>{if(!value)throw Error('未找到图片');return value;})})])
      .catch(()=>setClipboardMessage('图文未复制。请等图片加载完成后重试。'));
  }

  function paste(event: ClipboardEvent<HTMLDivElement>) {
    if (disabled) return;
    event.preventDefault();
    try {
      const clipboard=event.clipboardData;
      const pictures=taskInputClipboardFiles(clipboard);
      const share=clipboardShare(clipboard,pictures);
      if(share){
        const s=window.getSelection();
        const range=s?.rangeCount && content.current?.contains(s.anchorNode)?s.getRangeAt(0).cloneRange():lastRange.current;
        insertLinkCard(share.url,range,share.label);
        return;
      }
      const rich = clipboardPictures(event.clipboardData.getData('text/html'));
      if (rich) {
        const selection = getSelection();
        const range = selection?.rangeCount && content.current?.contains(selection.anchorNode)
          ? selection.getRangeAt(0).cloneRange() : lastRange.current;
        draftFiles(rich.files,range,undefined,rich.render);
        return;
      }
      const table = clipboardTables(event.clipboardData);
      if (table) {
        const range = window.getSelection();
        if (!range?.rangeCount || !content.current?.contains(range.anchorNode)) setRange(lastRange.current);
        if (content.current) insertClipboardTable(content.current, table);
        capture(); return;
      }
    } catch (error) { setClipboardMessage(error instanceof Error ? error.message : '无法粘贴表格'); return; }
    const files = taskInputClipboardFiles(event.clipboardData);
    if (files.length) {
      const selection=getSelection();
      const range=selection?.rangeCount&&content.current?.contains(selection.anchorNode)?selection.getRangeAt(0).cloneRange():lastRange.current;
      draftFiles(files,range);return;
    }
    const plain = event.clipboardData.getData('text/plain');
    const host = desktopHost();
    if ((!plain || plain.startsWith('file:')) && host?.pasteKnowledgePictures) {
      const root = content.current;
      const selection = window.getSelection();
      const range = selection?.rangeCount && root?.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : lastRange.current;
      void host.pasteKnowledgePictures().then(saved=>{
        if (!saved.length) return;
        if (!root?.isConnected || content.current !== root || root.contentEditable !== 'true') {
          void Promise.allSettled(saved.map(file=>removeOutputFile(KNOWLEDGE_FILES,file.id)));
          return;
        }
        const imported = new Map(saved.map(file=>[new File([],file.name,{type:file.type}),file]));
        draftFiles([...imported.keys()],range,imported);
      }).catch(()=>setClipboardMessage('无法读取剪贴板里的图片，请从 Finder 拖入原文件。'));
      return;
    }
    const uri = allowLink(plain.trim());
    if (uri && !/\s/u.test(plain.trim())) insertLinkCard(uri, getSelection()?.rangeCount ? getSelection()!.getRangeAt(0).cloneRange() : undefined);
    else if (plain) {
      const anchor=getSelection()?.anchorNode;
      const target=anchor instanceof Element?anchor:anchor?.parentElement;
      const raw=event.clipboardData.getData('text/markdown')||plain;
      const prose=!target?.closest('pre,code')&&/(?:^|\n)#{1,6}[ \t]+|\*\*[^*\n]+\*\*|~~[^~\n]+~~/u.test(raw);
      document.execCommand('insertText', false, prose?formatNoteText(raw,'body'):plain);
      capture();
    }
  }

  const componentButton=<button type="button" className="qdh-add-component" disabled={disabled} title="添加组件" aria-label="添加组件"
    onMouseDown={e=>e.preventDefault()} onClick={e=>showBlocks(lastRange.current,e.currentTarget)}>
    <Icon name="plus" size={14}/>添加组件</button>;
  return <>
    <div className="qd-note-sticky-header" ref={pinnedHeader}>
      <ReviewFormatBar>
        <div className="qd-writer-tools">
          <button type="button" aria-label="撤销" title="撤销" onMouseDown={event => event.preventDefault()} onClick={() => format('undo')}><Icon name="undo" size={17} /></button>
          <button type="button" aria-label="重做" title="重做" onMouseDown={event => event.preventDefault()} onClick={() => format('redo')}><Icon name="undo" size={17} className="qd-writer-redo" /></button>
          <button type="button" aria-label="清除格式" title={'清除格式 · ⌘ / Ctrl + \\'} disabled={disabled}
            onMouseDown={e=>e.preventDefault()} onClick={clearTextStyle}><ClearFormatGlyph/></button>
          <button type="button" aria-label="格式刷" title="格式刷 · 复制文字格式" aria-pressed={!!brush} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={toggleBrush}><Icon name="paintbrush" size={17} /></button>
        </div>
        <div className="qd-writer-tools">
          {textStyles()}
          <CardButton open={cards.open} disabled={disabled} compact={!unifiedToolbar}/>
          {([['bold', '加粗', 'B'], ['italic', '斜体', 'I'], ['strikeThrough', '删除线', 'S']] as const).map(([command, label, glyph]) =>
            <button key={command} type="button" aria-pressed={formatState[command]} className={'qd-writer-' + command} aria-label={label} title={label} onMouseDown={event => event.preventDefault()} onClick={() => format(command)}>{glyph}</button>)}
        </div>
        <div className="qd-writer-tools">
          <button type="button" aria-label="项目符号" title="项目符号" onMouseDown={event => event.preventDefault()} onClick={() => format('insertUnorderedList')}><Icon name="list-bullets" size={19}/></button>
          <button type="button" aria-label="编号列表" title="编号列表" onMouseDown={event => event.preventDefault()} onClick={() => format('insertOrderedList')}><Icon name="list-numbers" size={19}/></button>
        </div>
        <NoteInsertMenu onPlace={readingDetail ? placeWriter.open : undefined} disabled={disabled} onPicture={onChoosePicture} onAttach={onAttach} onTranscript={onTranscript}
          onLink={() => { setLink(''); setLinkError(false); requestAnimationFrame(() => linkField.current?.focus()); }}
          onTable={insertTable} onRule={insertRule}/>
        {readingDetail&&unifiedToolbar&&componentButton}
        <NoteTableTools root={content} disabled={disabled} save={capture}/>
      </ReviewFormatBar>
      {link !== undefined && <form className="qd-writer-link" onSubmit={event => {
        event.preventDefault();
        const url = allowLink(link.trim());
        if (!url) { setLinkError(true); return; }
        insertLinkCard(url);
        setLink(undefined);
      }}><input ref={linkField} aria-label="链接地址" value={link} placeholder="https://" onChange={event => setLink(event.target.value)} />
        <button className="qd-btn primary" type="submit">插入</button><button className="qd-btn ghost" type="button" onClick={() => setLink(undefined)}>取消</button>
        {linkError && <small role="alert">请输入完整的网址</small>}
      </form>}
      {clipboardMessage && <p role="status" className="qd-writer-brush-hint">{clipboardMessage}</p>}
      {brush && <p className="qd-writer-brush-hint" role="status">选中要套用格式的文字，按 Esc 取消。</p>}
    </div>
    <ReadingCover/>
    <div ref={seed} data-note-source hidden aria-hidden="true">
      <NoteSource text={indexedText} legacyRoutes={legacyRoutes} answerStarts={answerStarts} />
    </div>
    {cards.maker}
    {readingDetail && placeWriter.dialog}
    <div className="qd-writer-sheet qd-answer-reading"
      onDragOver={event => { if (!disabled && event.dataTransfer.types.some(type => type === 'Files' || type === 'text/uri-list' || type === 'text/plain')) event.preventDefault(); }}
      onDrop={event => {
        const dropped = Array.from(event.dataTransfer.files);
        const location = event.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(line => line && !line.startsWith('#'))
          || event.dataTransfer.getData('text/plain').trim();
        const url = /\s/u.test(location) ? '' : allowLink(location);
        if (!dropped.length && !url) return;
        event.preventDefault();
        if (disabled) return;
        const point = document.caretRangeFromPoint(event.clientX,event.clientY);
        const root = content.current;
        let range = point && root?.contains(point.commonAncestorContainer) ? point : lastRange.current;
        if (root && (!point || !root.contains(point.commonAncestorContainer) ||
            event.clientY >= (root.lastElementChild?.getBoundingClientRect().bottom ?? Infinity))) {
          range = document.createRange();
          range.selectNodeContents(root);
          range.collapse(false);
        }
        if (dropped.length) draftFiles(dropped,range);
        else insertLinkCard(url,range);
      }}>
    {readingDetail&&!unifiedToolbar&&<div className="qdh-writer-actions" role="toolbar" aria-label="文档工具栏">
      {textStyles()}<CardButton open={cards.open} disabled={disabled}/>
      {componentButton}
    </div>}
    <div ref={content} className="qd-writer-content qd-answer-content" role="textbox" aria-label="笔记正文" aria-multiline="true"
      aria-readonly={disabled} tabIndex={0} contentEditable={!disabled} suppressContentEditableWarning
      {...doubleEnter}
      data-format-brush={!!brush} onMouseUp={finishBrush}
      onBlurCapture={event => {
        // Refocusing an existing paragraph must not reintroduce an old gap.
        if (event.target === event.currentTarget) event.currentTarget.style.removeProperty('--qd-writing-offset');
      }}
      onClickCapture={event => {
        const root = event.currentTarget;
        if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey &&
            event.button===0 && event.target instanceof Node && openWriterLink(event.target)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (!disabled && !readingDetail && event.target === root && root.lastElementChild &&
            event.clientY > root.lastElementChild.getBoundingClientRect().bottom) setRange();
        if (!disabled && readingDetail && event.button === 0 && event.detail === 1 &&
            !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey &&
            (event.target === root || (event.target instanceof HTMLParagraphElement && event.target.hasAttribute('data-writing-line'))) &&
            window.getSelection()?.isCollapsed) {
          const line = blankWritingLine(root, event.clientY);
          if (line) setRange(line);
        }
        if (!readingDetail || !(event.target instanceof HTMLImageElement)) return;
        const id = event.target.dataset.noteImage;
        if (!id || id.startsWith('pending-')) return;
        event.preventDefault();
        event.stopPropagation();
        if (disabled || event.detail > 1) readingDetail.open({kind:'image',id},event.target);
        else {
          const range = document.createRange();
          range.selectNode(event.target);
          setRange(range);
        }
      }}
      onKeyDownCapture={event => {
        if((event.metaKey||event.ctrlKey)&&!event.shiftKey&&!event.altKey&&event.code==='Backslash'&&
            !event.nativeEvent.isComposing&&event.target===event.currentTarget){
          event.preventDefault();event.stopPropagation();clearTextStyle();return;
        }
        if (event.key==='Enter' && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey &&
            !event.repeat && !event.nativeEvent.isComposing && event.target===event.currentTarget) {
          const selection=window.getSelection();
          if (selection?.isCollapsed && openWriterLink(selection.anchorNode)) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
        }
        if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof HTMLImageElement &&
            event.target.dataset.noteImage) {
          event.preventDefault();
          if (event.key === 'Enter' && readingDetail) {
            readingDetail.open({kind:'image',id:event.target.dataset.noteImage},event.target);
          } else event.target.click();
        }
      }}
      onKeyUp={event => {
        if (event.key === 'Escape') setBrush(undefined);
        else if (event.key === 'Shift' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a')) finishBrush();
      }}
      data-placeholder="开始记录，或直接粘贴截图。"
      onBeforeInput={event => {
        if (event.nativeEvent instanceof InputEvent && event.nativeEvent.inputType.startsWith('insert') &&
            (lastBody.current?.length ?? 0) + (event.nativeEvent.data?.length ?? 1) > 50_000) event.preventDefault();
      }}
      onInput={event => {
        const kind = event.nativeEvent instanceof InputEvent ? event.nativeEvent.inputType : '';
        capture(true, /^(insertText|insertCompositionText|deleteContentBackward|deleteContentForward)$/.test(kind) ? 'typing' : undefined);
      }} onCopy={copySelection} onPaste={paste}
      />
    {readingDetail && <>{placeWriter.button}<div className="qnb-popover" ref={blockMenu} popover="auto"><BlockMenu choose={addBlock}/></div></>}
    <NoteBlocks sentenceOnly={!readingDetail} readOnly={disabled} noteId={noteId} root={content} ideaActions={ideaActions} urls={imageUrls} projects={projects} upload={uploadBlockImage} save={capture} writeSentence={writeSentence} replaceBlock={replaceBlock}/>
    <NotePictureTools root={content}/>
    {!readingDetail && !!progressRows.length && <NoteProgressMarks content={content} seed={seed} body={text} rows={progressRows}/>}
    <NoteWriterFigures content={content}/>
    <NoteInlineCards content={content} noteId={noteId} files={files} incoming={incoming}
      analyzeLink={onSendCard?async node=>{
        const passage=content.current && linkPassage(content.current,text,node);
        if(!passage)throw Error('原文有变动，请重新选择卡片。');
        const message=await onSendCard(passage.selection,text);
        if(message)throw Error(message);
      }:undefined}/>
    <NoteLineActions content={content} seed={seed} body={text} disabled={disabled} todos={todos} targetTodo={targetTodo}
      onEditTodo={onEditTodo} onRemoveTodo={onRemoveTodo} onCompleteTodo={onCompleteTodo} onSendLine={onSendLine} />
    </div>
  </>;
}
