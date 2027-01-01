import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import type { Components } from 'react-markdown';
import {
  amendCard,
  headingName,
  headingPrefix,
  insertBlockText,
  putCard,
  styleText,
  textStyle,
  type Heading,
  type TextRange,
  type TextStyle,
} from '../../data/documentText';
import { readSentence, sentenceBlock, type SentenceBlock } from '../../data/sentenceCards';
import { DialogCloseButton, ModalDialog } from '../ui/ModalDialog';
import { cardDocumentContext } from '../../data/documentText';
import { CardButton, SentenceMaker } from './CardButton';
import type { CardEdit } from './SentenceMaker';
import { deferredView } from '../layout/PageRenderBoundary';
import { HeadingMenu } from './HeadingMenu';

const SavedSentence = deferredView('卡片', () => import('./SentenceMaker').then(m => m.SavedSentence), 'inline');

type CardLocation = TextRange & { card: SentenceBlock };
type CardController = { change?: (pos: CardLocation) => CardEdit; busy?: boolean };
const MarkupContext = createContext<CardController>({});
type Positioned = { position?: { start: { offset?: number }; end: { offset?: number } } };
const position = (node?: Positioned) => ({
  'data-qd-from': node?.position?.start.offset,
  'data-qd-to': node?.position?.end.offset,
});
export const documentParagraphs: Components = {
  p: ({ node, children }) => (
    <div {...position(node)} className="qd-markdown-paragraph">
      {children}
    </div>
  ),
  h1: ({ node, children }) => <h1 {...position(node)}>{children}</h1>,
  h2: ({ node, children }) => <h2 {...position(node)}>{children}</h2>,
  h3: ({ node, children }) => <h3 {...position(node)}>{children}</h3>,
  h4: ({ node, children }) => <h4 {...position(node)}>{children}</h4>,
  h5: ({ node, children }) => <h5 {...position(node)}>{children}</h5>,
  h6: ({ node, children }) => <h6 {...position(node)}>{children}</h6>,
};
export function DocumentCode({ source, node, children }: { source: string; node?: Positioned; children: ReactNode }) {
  const { change, busy } = useContext(MarkupContext);
  const card = readSentence(source);
  if (!card) return children;
  const start = node?.position?.start.offset,
    end = node?.position?.end.offset;
  return (
    <div data-qd-sentence={card.id}>
      <SavedSentence
        fields={card.fields}
        disabled={busy}
        change={start !== undefined && end !== undefined ? change?.({ card, start, end }) : undefined}
      />
    </div>
  );
}

type Choice = { source: string; range?: TextRange; paragraph?: TextRange; after?: number };
function currentChoice(body: string, root: HTMLElement): Choice | undefined {
  const selection = getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return;
  const source = selection.toString().trim();
  if (!source) return;
  const el = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>('[data-qd-from]');
  const startElement = el(range.startContainer),
    endElement = el(range.endContainer);
  if (!startElement || startElement !== endElement || !startElement.parentElement?.matches('.qd-result-prose'))
    return { source };
  const start = Number(startElement.dataset.qdFrom),
    end = Number(startElement.dataset.qdTo);
  if (!(start >= 0 && end <= body.length && end > start)) return { source };
  const raw = body.slice(start, end),
    result: Choice = { source, after: end };
  if (!raw.includes('\n')) result.paragraph = { start, end };
  // Exact Markdown offsets disambiguate repeated words. A whole formatted
  // paragraph may be replaced; partial emphasis or links are preserved.
  const visible = startElement.textContent ?? '';
  if (source === visible.trim() && !startElement.querySelector('img,video,button,code,a')) {
    result.range = { start, end };
  } else if (raw === visible) {
    const before = range.cloneRange();
    before.selectNodeContents(startElement);
    before.setEnd(range.startContainer, range.startOffset);
    const trimmed = range.toString();
    const at = start + before.toString().length + trimmed.length - trimmed.trimStart().length;
    if (body.slice(at, at + source.length) === source) result.range = { start: at, end: at + source.length };
  }
  return result;
}

type Options = {
  body: string;
  busy: boolean;
  write: (body: string) => Promise<void>;
  travel?: boolean;
  hint?: string;
  warn: (msg: string) => void;
};
export function useDocumentTools({ body, write, busy, travel, hint, warn }: Options) {
  const [picked, select] = useState<{ body: string; value?: Choice }>();
  const choice = picked?.body === body ? picked.value : undefined;
  const [draft, pick] = useState<{ base: string; choice?: Choice }>();
  const [heading, set] = useState<{ base: string; tag: Heading }>();
  const [title, name] = useState(''),
    [error, fail] = useState('');
  const [pending, wait] = useState(false);
  const locked = useRef(false);
  const disabled = busy || pending;
  function clear() {
    select(undefined);
    window.getSelection()?.removeAllRanges();
  }
  async function apply(base: string, next: string, locate?: string) {
    if (base !== body) throw Error('正文已变化，请重新选择。');
    if (locked.current || busy) throw Error('上一项修改仍在保存。');
    if (next.length > 50000 && next.length > base.length) throw Error('文档较长，请先缩短原文。');
    locked.current = true;
    wait(true);
    try {
      if (next !== base) await write(next);
      clear();
      if (locate)
        requestAnimationFrame(() => {
          const node = document.querySelector<HTMLElement>('.qds-doc>.qd-result-prose>' + locate);
          node?.scrollIntoView({ block: 'nearest' });
        });
    } finally {
      locked.current = false;
      wait(false);
    }
  }
  function report(e: unknown) {
    return e instanceof Error ? e.message : '修改未保存，请稍后再试。';
  }
  function style(tag: TextStyle) {
    const selected = choice?.paragraph;
    if (!selected) {
      if (tag !== 'p' && tag !== 'blockquote') {
        name('');
        fail('');
        set({ tag, base: body });
      }
      return;
    }
    try {
      void apply(body, styleText(body, selected, tag).body).catch((e) => warn(report(e)));
    } catch (e) {
      warn(report(e));
    }
  }
  const addHeading = async () => {
    if (!title.trim() || !heading) return;
    const end = heading.base.length;
    try {
      const next = insertBlockText(heading.base, { start: end, end }, headingPrefix(heading.tag) + title.trim());
      await apply(heading.base, next.body.trimEnd(), heading.tag + ':last-of-type');
      set(undefined);
    } catch (e) {
      fail(report(e));
    }
  };
  const controller: CardController = {
    busy: disabled,
    change: (pos) => (value) => {
      const next = typeof value === 'object' ? sentenceBlock(value, pos.card.id) : value;
      return apply(body, amendCard(body, pos, next));
    },
  };
  const open = () => pick({ base: body, choice });
  const selection = choice?.source || '';
  return {
    selection,
    clear,
    select: (root: HTMLElement) => select({ body, value: currentChoice(body, root) }),
    provider: (children: ReactNode) => <MarkupContext.Provider value={controller}>{children}</MarkupContext.Provider>,
    controls: (
      <>
        <HeadingMenu
          insert={!choice?.paragraph}
          style={choice?.paragraph ? textStyle(body.slice(choice.paragraph.start, choice.paragraph.end)) : ''}
          disabled={disabled}
          change={style}
        />
        <CardButton open={open} disabled={disabled} />
      </>
    ),
    selectionButton: <CardButton open={open} compact disabled={disabled} />,
    dialogs: (
      <>
        {draft && (
          <SentenceMaker
            selection={draft.choice?.source}
            reference={cardDocumentContext(draft.base,draft.choice?.source)}
            replaceable={!!draft.choice?.range}
            example={travel ? 'day' : 'measure'}
            close={() => pick(undefined)}
            hint={hint}
            insert={async (fields, replace) => {
              const card = sentenceBlock(fields);
              const at = draft.choice?.after ?? draft.base.length;
              const r = draft.choice?.range ?? { start: at, end: at };
              const next = putCard(draft.base, r, card, replace).body.trimEnd();
              await apply(draft.base, next, '[data-qd-sentence="' + card.id + '"]');
            }}
          />
        )}
        {heading && (
          <ModalDialog
            aria-label={'添加' + headingName(heading.tag)}
            className="qsentence-add"
            onDismiss={() => set(undefined)}
            busy={disabled}
            initialFocus="input"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void addHeading();
              }
            }}
          >
            <header>
              <strong>
                {heading.tag.toUpperCase()}　{headingName(heading.tag)}
              </strong>
              <DialogCloseButton label="取消添加标题" disabled={disabled} onClick={() => set(undefined)} />
            </header>
            <div className="qsentence-body">
              <input
                aria-label="新标题"
                value={title}
                placeholder="在正文末尾添加标题"
                onChange={(e) => name(e.target.value)}
              />
              <small>{hint || '选中已有段落，再选标题等级，可以直接修改这段文字。'}</small>
              {error && <small role="alert">{error}</small>}
            </div>
            <footer>
              <button type="button" onClick={() => set(undefined)}>
                取消
              </button>
              <button
                type="button"
                className="qsentence-submit"
                disabled={disabled || !title.trim()}
                onClick={() => void addHeading()}
              >
                添加标题
              </button>
            </footer>
          </ModalDialog>
        )}
      </>
    ),
  };
}
