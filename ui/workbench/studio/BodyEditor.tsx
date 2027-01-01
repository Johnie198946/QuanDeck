import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { acceptNotePaste } from '../../../src/components/knowledge/notePaste';
import { pastedMarkdown } from '../../../src/data/notePaste';
import type { PictureOwner } from '../../../src/components/knowledge/NoteMedia';
import { HeadingMenu } from '../../../src/components/knowledge/HeadingMenu';
import { CardButton } from '../../../src/components/knowledge/CardButton';
import { SavedSentence, SentenceMaker } from '../../../src/components/knowledge/SentenceMaker';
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
  note,
  images,
  change,
  append,
  disabled,
  travel,
  page,
}: {
  page?:boolean|'slide';
  body: string;
  note: PictureOwner;
  images: Map<string,File>;
  change: (s: string) => void;
  append: boolean;
  disabled: boolean;
  travel: boolean;
}) {
  const owner={id:note.id,attachments:note.attachments,draftImages:images};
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
        if (part.card || part.media) return part;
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
  function paste(i:number,event:React.ClipboardEvent<HTMLTextAreaElement>){
    const field=event.currentTarget;
    const {selectionStart:start,selectionEnd:end,value}=field;
    const selection={start,end};
    // Keep ordinary text pastes inside fenced code, lists and tables intact.
    try{protectRange(value,selection)}catch{return}
    acceptNotePaste(event,input=>{
      if(!field.isConnected||field.value!==value||field.disabled)throw Error('正文已变化，请重新粘贴。');
      const pending=input.images.map(file=>({id:'draft-'+crypto.randomUUID(),name:file.name,file}));
      const parts=pastedMarkdown(input.links,pending);
      const before=[value.slice(0,start),input.text].filter(Boolean).join('\n\n');
      const replacement=[before,...parts,value.slice(end)].filter(Boolean).join('\n\n');
      const next=update(i,replacement);
      if(next.length>50000)throw Error('正文最多 5 万字。');
      pending.forEach(({id,file})=>images.set(id,file));
      save(next,{part:i+2*parts.length,start:0,end:0});
    },warn);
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
        {page!=='slide'&&<CardButton open={open} disabled={disabled || mode} />}
        <button
          type="button"
          className="qds-icon"
          hidden={page==='slide'&&!history}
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
          <ResultMarkdown text={body} documentBody note={owner} />
        ) : (
          pieces.map((part, i) => {
            if (part.media) {
              const text=body.slice(part.start,part.end);
              return <section className="qdh-media" key={i}>
                <ResultMarkdown text={text} documentBody note={owner}/>
                <button type="button" className="qds-icon" disabled={disabled} aria-label={text.startsWith('!')?'移除图片':'移除链接'}
                  onClick={()=>{
                    const at=partAt(i-1).value.length;
                    save(body.slice(0,part.start)+body.slice(part.end),{part:i-1,start:at,end:at});
                  }}><Icon name="close" size={15}/></button>
              </section>;
            }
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
                aria-label={i ? '正文内容 · ' + (1 + i / 2) : page?'子页正文':'正文内容'}
                rows={1}
                value={partAt(i).value}
                disabled={disabled}
                placeholder={!body ? '从这里开始写…' : i === last ? '接着写…' : ''}
                onChange={(e) => {
                  record(i, e.target);
                  save(update(i, e.target.value), undefined, false);
                }}
                onPaste={e=>{
                  if(!page){paste(i,e);return}
                  if(e.clipboardData.files.length&&!e.clipboardData.getData('text/plain')){
                    e.preventDefault();warn('可在 SVG 素材库中导入矢量图。');
                  }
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
