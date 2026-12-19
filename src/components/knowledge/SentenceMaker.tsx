import { useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { flipCheck, sentenceFields, sentenceLimit, type SentenceFields } from '../../data/sentenceCards';
import { cardGroups, templates, templateIds, type CardGroup, type TemplateId } from '../../data/sentenceTemplates';
import { DialogCloseButton, ModalDialog } from '../ui/ModalDialog';
import { Icon } from '../ui/Icon';
import { SentenceCard, CardGlyph, patternIcon } from './SentenceCard';
import './sentence-maker.css';

export type CardEdit = (next: SentenceFields | string | undefined) => void | Promise<void>;
export function CardButton({
  open,
  disabled,
  compact = false,
}: {
  open: () => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className="qsentence-trigger"
      disabled={disabled}
      aria-label="一句话成卡"
      title="一句话成卡 · 可选中正文再点"
      onMouseDown={(e) => e.preventDefault()}
      onClick={open}
    >
      <CardGlyph />
      <span>{compact ? '成卡' : '一句话成卡'}</span>
    </button>
  );
}

export function SavedSentence({
  fields,
  change,
  disabled,
  hint,
}: {
  fields: SentenceFields;
  change?: CardEdit;
  disabled?: boolean;
  hint?: string;
}) {
  const [editing, set] = useState<SentenceFields>();
  const [pending, wait] = useState(false);
  const [error, warn] = useState('');
  const available = change && !disabled && !pending;
  async function toggle(i: number) {
    if (!available) return;
    warn('');
    wait(true);
    try {
      await change(flipCheck(fields, i));
    } catch (e) {
      warn(e instanceof Error ? e.message : '更新失败，请重试。');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <SentenceCard
        fields={fields}
        edit={available ? () => set(fields) : undefined}
        toggle={available ? toggle : undefined}
      />
      {error && <span role="alert">{error}</span>}
      {editing && change && (
        <SentenceMaker
          previous={editing}
          close={() => set(undefined)}
          hint={hint}
          update={(value) => {
            if (
              fields !== editing &&
              (fields.text !== editing.text || fields.template !== editing.template || fields.checks !== editing.checks)
            )
              throw Error('这张卡片刚刚变动，请重新打开。');
            if (disabled) throw Error('请稍后再保存。');
            return change(value);
          }}
        />
      )}
    </>
  );
}

type MakerOptions = { close: () => void; hint?: string; example?: TemplateId } & (
  | { previous: SentenceFields; update: CardEdit; selection?: never; replaceable?: never; insert?: never }
  | {
      previous?: never;
      update?: never;
      selection?: string;
      replaceable?: boolean;
      insert: (fields: SentenceFields, replace: boolean) => void | Promise<void>;
    }
);
const samples: TemplateId[] = ['day', 'measure', 'accept', 'todo'];
function Gallery({ id, manual, pick }: { id: TemplateId; manual?: TemplateId; pick: (value?: TemplateId) => void }) {
  const [group, go] = useState<CardGroup>(templates[id].group);
  return (
    <div className="qsentence-gallery">
      <div data-segment-control="" className="qsentence-groups" aria-label="版式分组" role="group">
        {(Object.keys(cardGroups) as CardGroup[]).map((key) => (
          <button key={key} type="button" aria-pressed={group === key} onClick={() => go(key)}>
            {cardGroups[key]}
          </button>
        ))}
      </div>
      <div className="qsentence-layouts">
        <button type="button" aria-pressed={!manual} onClick={() => pick()}>
          <CardGlyph />
          <span>
            自动匹配<small>随原句变化</small>
          </span>
        </button>
        {templateIds
          .filter((key) => templates[key].group === group)
          .map((key) => {
            const item = templates[key];
            return (
              <button
                key={key}
                type="button"
                className={'qsentence-' + item.tone}
                aria-pressed={key === manual}
                onClick={() => pick(key)}
              >
                <Icon name={patternIcon[key]} size={18} />
                <span>
                  {item.name}
                  <small>{item.hint}</small>
                </span>
              </button>
            );
          })}
      </div>
    </div>
  );
}

export function SentenceMaker(props: MakerOptions) {
  const { previous, selection, close, hint, example = 'measure' } = props;
  const original = previous?.text ?? selection ?? '';
  const [source, write] = useState(original);
  const [manual, choose] = useState(previous?.template);
  const [sample, show] = useState<TemplateId>(example);
  const [replace, setReplace] = useState(!!selection && !!props.replaceable);
  const [gallery, open] = useState(false),
    [pending, wait] = useState(false),
    [error, warn] = useState(''),
    [removing, remove] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const [ticks, setTicks] = useState<SentenceFields>();
  const valid = !!source.trim() && source.length <= sentenceLimit;
  const exampleId = manual ?? sample;
  const preview = valid ? source : templates[exampleId].example;
  const fields = useMemo(() => sentenceFields(preview, manual, ticks ?? previous), [preview, manual, ticks, previous]);
  const id = fields.template,
    pattern = templates[id];
  const dirty = source !== original || manual !== previous?.template || !!ticks;
  function type(value: string) {
    write(value);
    warn('');
    remove(false);
    if (!value.trim()) setTicks(undefined);
  }
  function focus() {
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }
  function pick(value?: TemplateId) {
    choose(value);
    open(false);
    focus();
  }
  function trySample(key: TemplateId) {
    choose(undefined);
    show(key);
    type(templates[key].example);
    open(false);
    focus();
  }
  async function save(action: 'write' | 'remove' | 'restore' = 'write') {
    if (pending || (action !== 'remove' && !valid)) return;
    wait(true);
    warn('');
    try {
      if (props.previous)
        await props.update(action === 'write' ? fields : action === 'restore' ? source.trim() : undefined);
      else await props.insert(fields, replace);
      close();
    } catch (e) {
      warn(e instanceof Error ? e.message : '无法保存，请重试。');
      wait(false);
    }
  }
  let body: ReactNode;
  if (gallery) body = <Gallery id={id} manual={manual} pick={pick} />;
  else if (source.length > sentenceLimit) body = null;
  else
    body = (
      <SentenceCard
        key={id}
        fields={fields}
        preview
        toggle={valid ? (i) => setTicks(flipCheck(fields, i)) : undefined}
      />
    );
  return createPortal(
    <ModalDialog
      className="qsentence-maker"
      aria-label={previous ? '编辑卡片' : '一句话成卡'}
      onDismiss={close}
      busy={pending}
      initialFocus="textarea"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape' && (gallery || removing)) {
          e.preventDefault();
          open(false);
          remove(false);
          focus();
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !gallery && !removing) {
          e.preventDefault();
          void save();
        }
      }}
    >
      <header>
        <strong>
          <CardGlyph />
          {previous ? '编辑卡片' : '一句话成卡'}
        </strong>
        <DialogCloseButton label="关闭卡片编辑" onClick={close} disabled={pending} />
      </header>
      <div className="qsentence-body" onClick={(e) => e.stopPropagation()}>
        <div className="qsentence-input">
          <textarea
            rows={2}
            aria-label="卡片原句"
            value={source}
            ref={input}
            disabled={pending}
            placeholder={'写一句话，比如「' + templates[exampleId].example + '」'}
            onChange={(e) => type(e.target.value)}
          />
          <div>
            {original && dirty && (
              <button
                type="button"
                onClick={() => {
                  type(original);
                  choose(previous?.template);
                  setTicks(undefined);
                  focus();
                }}
              >
                <Icon name="undo" size={13} />
                恢复原句
              </button>
            )}
            {!valid && !source && (
              <>
                <span>试一试</span>
                {samples.map((key) => (
                  <button type="button" key={key} onClick={() => trySample(key)}>
                    {templates[key].name}
                  </button>
                ))}
              </>
            )}
            {valid && (
              <span>
                {source === selection ? '已带入所选文字' : previous ? '修改原句，预览随之更新' : '在本机即时预览'}
              </span>
            )}
            {source.length > sentenceLimit - 150 && (
              <span role="status">
                {source.length} / {sentenceLimit}
              </span>
            )}
          </div>
        </div>
        <div className="qsentence-match">
          <span aria-live="polite">
            {gallery
              ? '选择版式'
              : source.length > sentenceLimit
                ? '缩短原句后可预览'
                : valid
                  ? manual
                    ? '已指定版式'
                    : '自动匹配'
                  : '例句预览'}
            {!gallery && source.length <= sentenceLimit && <b>{pattern.name}</b>}
          </span>
          {manual && !gallery && (
            <button type="button" onClick={() => pick()}>
              恢复自动
            </button>
          )}
          <button type="button" aria-expanded={gallery} onClick={() => open(!gallery)}>
            <Icon name={gallery ? 'chevron-left' : 'grid'} size={14} />
            {gallery ? '返回预览' : '换版式'}
          </button>
        </div>
        {body}
        {!gallery && !source && (
          <button
            type="button"
            className="qsentence-try"
            onClick={() => {
              type(templates[exampleId].example);
              focus();
            }}
          >
            使用这条例句 <Icon name="arrow-right" size={13} />
          </button>
        )}
        {hint && <small>{hint}</small>}
        {source.length > sentenceLimit && <small role="alert">原句过长，请缩短到 {sentenceLimit} 字以内。</small>}
        {error && <small role="alert">{error}</small>}
      </div>
      <footer>
        {removing ? (
          <>
            <span>移除整张卡片？</span>
            <button type="button" onClick={() => remove(false)}>
              取消
            </button>
            <button type="button" className="qsentence-danger" disabled={pending} onClick={() => void save('remove')}>
              确认移除
            </button>
          </>
        ) : (
          <>
            {previous ? (
              <>
                <button type="button" title="移除卡片" aria-label="移除卡片" onClick={() => remove(true)}>
                  <Icon name="trash" size={15} />
                </button>
                <button type="button" disabled={!valid || pending} onClick={() => void save('restore')}>
                  转回文字
                </button>
              </>
            ) : selection && props.replaceable ? (
              <div data-segment-control="" className="qsentence-groups" role="group" aria-label="插入方式">
                <button type="button" aria-pressed={replace} onClick={() => setReplace(true)}>
                  替换选段
                </button>
                <button type="button" aria-pressed={!replace} onClick={() => setReplace(false)}>
                  保留原文
                </button>
              </div>
            ) : (
              <span>{selection ? '将保留所选原文' : ''}</span>
            )}
            <button type="button" onClick={close} disabled={pending}>
              取消
            </button>
            <button
              type="button"
              className="qsentence-submit"
              disabled={!valid || pending || gallery}
              onClick={() => void save()}
              aria-keyshortcuts="Control+Enter Meta+Enter"
            >
              {previous ? '保存修改' : replace ? '替换为卡片' : '插入卡片'}
              <Icon name="arrow-right" size={15} />
            </button>
          </>
        )}
      </footer>
    </ModalDialog>,
    document.body,
  );
}
