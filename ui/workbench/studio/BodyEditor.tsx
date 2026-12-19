import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HeadingMenu } from '../../../src/components/knowledge/HeadingMenu';
import { CardButton, SavedSentence, SentenceMaker } from '../../../src/components/knowledge/SentenceMaker';
import { Icon } from '../../../src/components/ui/Icon';
import { ResultMarkdown } from '../../../src/components/results/ResultDocument';
import {
  amendCard,
  cardDocumentContext,
  editableParts,
  lineAt,
  protectRange,
  putCard,
  styleText,
  textStyle,
  type TextChange,
  type TextRange,
  type TextStyle,
} from '../../../src/data/documentText';
import { sentenceBlock } from '../../../src/data/sentenceCards';
import './body-editor.css';

type Draft = { part: number; position: TextRange; text: string; replaceable: boolean };
type Area = { start: number; end: number; value: string };
const caret = { part: 0, start: 0, end: 0 };

export function BodyEditor({
  body,
  change,
  append,
  disabled,
  travel,
}: {
  body: string;
  change: (s: string) => void;
  append: boolean;
  disabled: boolean;
  travel: boolean;
}) {
  const [mode, preview] = useState(false);
  const [issue, warn] = useState('');
  const [draft, pick] = useState<Draft>();
  const [style, mark] = useState<TextStyle>('p');
  const container = useRef<HTMLDivElement>(null);
  const current = useRef(caret);
  const focus = useRef<typeof caret | undefined>(undefined);
  const [history, setHistory] = useState<{ was: string; now: string; at: typeof caret }>();
  // The separators belong to the fence, not to the neighboring text fields.
  // Editing a paragraph must not expose or accidentally truncate card JSON.
  const pieces = useMemo(
    () =>
      editableParts(body).map((part, i, parts) => {
        if (part.card) return part;
        const raw = body.slice(part.start, part.end);
        const value = raw.slice(i ? (raw.match(/^\r?\n(?:\r?\n)?/)?.[0].length ?? 0) : 0);
        return { ...part, value: i === parts.length - 1 ? value : value.replace(/(?:\r?\n){1,2}$/, '') };
      }),
    [body],
  );
  const last = pieces.length - 1;
  const partAt = (i: number) => pieces[i] as Area;
  useLayoutEffect(() => {
    if (append) {
      const value = partAt(last).value;
      focus.current = { part: last, start: value.length, end: value.length };
    }
  }, [append]);
  useLayoutEffect(() => {
    if (!focus.current || mode) return;
    const { part, start, end } = focus.current;
    focus.current = undefined;
    const node = container.current?.querySelector<HTMLTextAreaElement>('textarea[data-slot-index="' + part + '"]');
    if (!node) return;
    node.focus({ preventScroll: true });
    node.setSelectionRange(start, end);
    node.scrollIntoView({ block: 'nearest' });
    current.current = { part, start, end };
    mark(textStyle(node.value.slice(lineAt(node.value, start).start)));
  }, [body, mode]);
  function record(part: number, node: HTMLTextAreaElement) {
    const { selectionStart: start, selectionEnd: end } = node;
    current.current = { part, start, end };
    mark(textStyle(node.value.slice(lineAt(node.value, start).start)));
  }
  function save(next: string, where?: typeof caret, command = true) {
    warn('');
    if (command) setHistory({ was: body, now: next, at: current.current });
    else setHistory(undefined);
    if (where) {
      focus.current = where;
      current.current = where;
    }
    change(next);
  }
  function update(part: number, value: string) {
    const { start, end } = pieces[part];
    const raw = body.slice(start, end);
    const left = part === 0 ? '' : '\n\n';
    const right = part === last || (!value && part !== 0) ? '' : '\n\n';
    const next = value ? left + value + right : part === 0 || part === last ? '' : '\n\n';
    return raw === next ? body : body.slice(0, start) + next + body.slice(end);
  }
  function setStyle(tag: TextStyle) {
    const { part, start, end } = current.current;
    try {
      const res: TextChange = styleText(partAt(part).value, { start, end }, tag);
      save(update(part, res.body), { part, start: res.start, end: res.end });
      mark(tag);
    } catch (e) {
      warn(e instanceof Error ? e.message : '请选择普通段落。');
    }
  }
  function open() {
    const { part, start, end } = current.current;
    const text = partAt(part).value.slice(start, end).trim();
    let replaceable = !!text;
    try {
      protectRange(partAt(part).value, { start, end });
    } catch {
      replaceable = false;
    }
    pick({ part, position: { start, end }, text, replaceable });
  }
  function switchTo(value: boolean) {
    if (!value) focus.current = current.current;
    preview(value);
  }
  return (
    <>
      <div className="qdh-writing-actions" role="toolbar" aria-label="编辑正文工具栏">
        <HeadingMenu style={style} change={setStyle} disabled={disabled || mode} />
        <CardButton open={open} disabled={disabled || mode} />
        <button
          type="button"
          className="qds-icon"
          aria-label="撤销格式或卡片修改"
          title="撤销格式或卡片修改"
          disabled={disabled || mode || !history || history.now !== body}
          onClick={() => {
            if (history) {
              focus.current = history.at;
              change(history.was);
              setHistory(undefined);
            }
          }}
        >
          <Icon name="undo" size={15} />
        </button>
        <div data-segment-control="" className="qdh-mode" role="group" aria-label="正文视图">
          <button type="button" aria-pressed={!mode} onClick={() => switchTo(false)}>
            编辑
          </button>
          <button type="button" aria-pressed={mode} onClick={() => switchTo(true)}>
            预览
          </button>
        </div>
      </div>
      {issue && <p role="alert">{issue}</p>}
      <div className="qdh-edit-body" ref={container} data-preview={mode || undefined}>
        {mode ? (
          <ResultMarkdown text={body} documentBody />
        ) : (
          pieces.map((part, i) => {
            if (part.card) {
              const card = part.card;
              return (
                <SavedSentence
                  key={card.id + '-' + i}
                  fields={card.fields}
                  disabled={disabled}
                  change={(next) => {
                    const result = amendCard(
                      body,
                      part,
                      typeof next === 'object' ? sentenceBlock(next, card.id) : next,
                    );
                    if (typeof next !== 'object') {
                      const at = partAt(i - 1).value.length;
                      save(result, { part: i - 1, start: at, end: at });
                    } else save(result);
                  }}
                />
              );
            }
            return (
              <textarea
                data-slot-index={i}
                key={i}
                aria-label={i ? '正文内容 · ' + (1 + i / 2) : '正文内容'}
                rows={1}
                value={partAt(i).value}
                disabled={disabled}
                placeholder={!body ? '从这里开始写…' : i === last ? '接着写…' : ''}
                onChange={(e) => {
                  record(i, e.target);
                  save(update(i, e.target.value), undefined, false);
                }}
                onFocus={(e) => record(i, e.currentTarget)}
                onSelect={(e) => record(i, e.currentTarget)}
              />
            );
          })
        )}
      </div>
      {draft && (
        <SentenceMaker
          selection={draft.text}
          reference={cardDocumentContext(body,draft.text)}
          replaceable={draft.replaceable}
          example={travel ? 'day' : 'measure'}
          close={() => pick(undefined)}
          insert={(fields, replace) => {
            const { part, position } = draft;
            const next = putCard(partAt(part).value, position, sentenceBlock(fields), replace);
            save(update(part, next.body.trimEnd()), { part: part + 2, start: 0, end: 0 });
          }}
        />
      )}
    </>
  );
}
