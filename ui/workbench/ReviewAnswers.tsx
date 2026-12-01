import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { locateSelection, type NoteExpansion, type NoteSelection } from '../../src/data/knowledgeNotes';
import { mutateKnowledge } from '../../src/data/knowledgeStore';
import { activeNoteQuestion, noteQuestionState } from '../../src/components/knowledge/noteQuestion';
import type { DraftSession } from '../../src/components/knowledge/noteDraft';
import { Icon } from '../../src/components/ui/Icon';
import { previewAnswerSelection } from './answerAnchor';
import './answer-review.css';

// Annotation placement belongs to its saved answer in this note. The product
// parser preserves optional expansion metadata during edits and revision saves.
type PlacedAnswer = NoteExpansion & { previewInBody?: boolean };
export const inPreviewBody = (item: NoteExpansion) => (item as PlacedAnswer).previewInBody === true;
type DrawerView = { kind: 'closed' | 'live' } | { kind: 'history'; id: string };

function AnswerPanel({ label, title, quote, composer, tools, children, onClose }: {
  label: string; title: string; quote: string; composer?: ReactNode; tools?: ReactNode;
  children?: ReactNode; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  useLayoutEffect(() => {
    const dialog = ref.current;
    const field = label === '就这段提问' ? 'input[aria-label="补充问题"]' : label === '追问这个回答' ? 'textarea[aria-label="追问"]' : 'h2';
    dialog?.querySelector<HTMLElement>(field)?.focus({ preventScroll: true });
  }, [label]);
  return <dialog ref={ref} className="qr-answer-panel" aria-label={label} onCancel={event => {
    event.preventDefault(); onClose();
  }}>
    <header className="qr-answer-panel-head">
      <button type="button" aria-label="关闭回答面板" title="关闭" onClick={onClose}><Icon name="close" size={18}/></button>
      {tools}
    </header>
    <section className="qr-answer-panel-scroll">
      <h2 tabIndex={-1}>{title}</h2>
      {quote && <blockquote>{quote}</blockquote>}
      {children}
    </section>
    {composer}
  </dialog>;
}

export function ReviewAnswers({ session, items, body, renderAnswer, composer, composerTitle, composerQuote, sourceSelection, onDismissComposer, pendingContent }: {
  session: DraftSession; items: NoteExpansion[]; body: string; renderAnswer: (item: NoteExpansion) => ReactNode;
  composer?: ReactNode; composerTitle: string; composerQuote: string; sourceSelection?: NoteSelection; onDismissComposer: () => void; pendingContent: ReactNode;
}) {
  const state = useSyncExternalStore(session.observe, () => noteQuestionState(session));
  const request = activeNoteQuestion(session);
  const [view, setView] = useState<DrawerView>({ kind: 'closed' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const region = useRef<HTMLDivElement>(null);
  const focusAfterUpdate = useRef<{ id: string; attached: boolean } | undefined>(undefined);
  const composing = !!composer;
  const show = composing || view.kind !== 'closed';
  const liveId = state?.status === 'answered' ? state.answerId : undefined;
  const savedId = view.kind === 'history' ? view.id : view.kind === 'live' ? liveId : undefined;
  const chosen = composing ? undefined : items.find(item => item.id === savedId);
  const pinned = items.filter(item => inPreviewBody(item) && previewAnswerSelection(body, item) !== undefined);
  const related = sourceSelection ? items.filter(item => {
    const anchor = previewAnswerSelection(body, item);
    const at = anchor && locateSelection(body, anchor);
    return at !== undefined && at < sourceSelection.offset + sourceSelection.quote.length &&
      at + item.selection.quote.length > sourceSelection.offset;
  }) : [];
  const eligible = chosen && previewAnswerSelection(body, chosen) !== undefined;
  const placed = chosen && pinned.includes(chosen);
  const waiting = !composing && !chosen && view.kind === 'live';
  useLayoutEffect(() => {
    if (composing) { setError(''); setView({ kind: 'live' }); }
  }, [composing]);
  useEffect(() => {
    if (chosen && !composing && view.kind === 'live') setView({kind:'history', id:chosen.id});
    if (chosen || composing || !savedId) return;
    // Saving and publication may be observed in consecutive renders. Only an
    // explicitly viewed history entry can have been removed from the drawer.
    if (view.kind === 'history') setView({ kind: 'closed' });
  }, [items, chosen, composing, savedId, view.kind]);
  useEffect(() => {
    const target = focusAfterUpdate.current;
    if (!target || show || !region.current) return;
    const saved = items.find(item => item.id === target.id);
    if (!saved || inPreviewBody(saved) !== target.attached) return;
    focusAfterUpdate.current = undefined;
    const card = region.current.querySelector<HTMLElement>('[data-answer-id="' + CSS.escape(target.id) + '"]');
    if (card) {
      card.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      card.querySelector<HTMLButtonElement>('.qr-answer-close')?.focus({ preventScroll: true });
    } else region.current.closest('.qd-note-edit')?.querySelector<HTMLElement>('.qd-writer-content')?.focus({ preventScroll: true });
  }, [items, show, busy]);

  async function place(item: NoteExpansion, attach: boolean) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await mutateKnowledge(library => {
        const note = library.notes.find(record => record.id === session.noteId);
        const saved = note?.expansions.find(record => record.id === item.id) as PlacedAnswer | undefined;
        if (!saved || session.discarded) throw Error('原回答已移除。');
        if (attach) {
          if (previewAnswerSelection(session.view.body, saved) === undefined) throw Error('原选段已修改，无法定位。');
          saved.previewInBody = true;
        } else {
          delete saved.previewInBody;
        }
      }, session.noteId);
      focusAfterUpdate.current = { id: item.id, attached: attach };
      setView({ kind: 'closed' });
    } catch (cause) { setError(cause instanceof Error ? cause.message : '未能保存，请重试。'); }
    finally { pending.current = false; setBusy(false); }
  }

  function closeDrawer() {
    const writer = region.current?.closest('.qd-note-edit')?.querySelector<HTMLElement>('.qd-writer-content');
    onDismissComposer();
    setView({ kind:'closed' });
    setError('');
    requestAnimationFrame(() => writer?.focus({ preventScroll: true }));
  }
  if (!show && !request && !items.length) return null;
  return <div ref={region} className="qr-answers">
    {pinned.map(item => <section className="qd-note-expansion qr-answer-card" data-answer-id={item.id} aria-label={'正文回答：' + item.question} key={item.id}>
      <header><h3>{item.question}</h3>
        <button type="button" className="qr-answer-close" aria-label="关闭正文中的回答卡片" title="关闭卡片" disabled={busy}
          onClick={() => void place(item,false)}><Icon name="close" size={16}/></button></header>
      <div className="qr-answer-rich">{renderAnswer(item)}</div>
    </section>)}
    {request && !show && <button type="button" className="qr-resume-answer" onClick={() => setView({ kind: 'live' })}>
      {state?.status === 'failed' ? '查看提问状态' : '查看进行中的回答'}
    </button>}
    {error && !show && <p className="qr-answer-notice" role="alert">{error}</p>}
    {show && <AnswerPanel label={composing ? composerTitle : '选段回答'}
      title={composing ? composerTitle : chosen?.question ?? request?.question ?? '选段回答'}
      quote={composing ? composerQuote : chosen?.selection.quote ?? request?.selection.quote ?? ''}
      composer={composer} onClose={closeDrawer}
      tools={chosen && <button type="button" className="qr-answer-add" disabled={placed || !eligible || busy || state?.status === 'saving'} onClick={() => void place(chosen, true)}>
        <Icon name={placed ? 'check' : 'plus'} size={15}/>{placed ? '已加入正文' : '加入正文'}
      </button>}>
      {composing && related.length > 0 && <ul className="qr-passage-answers" aria-label="这段原文的问答">
        {related.map(item => <li key={item.id}><button type="button" onClick={() => {
          onDismissComposer(); setError(''); setView({ kind:'history', id: item.id });
        }}>{item.question}<Icon name="chevron-right" size={13}/></button></li>)}
      </ul>}
      {(waiting || chosen) && <div className="qr-answer-thread">
        <div className="qr-answer-activity">
          <span className="qr-answer-indicator" data-generating={waiting && state?.status === 'waiting' || undefined} aria-hidden="true"><svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0c1.1 5 3 6.9 8 8-5 1.1-6.9 3-8 8-1.1-5-3-6.9-8-8 5-1.1 6.9-3 8-8Z"/></svg></span>
          {waiting && state?.status === 'saving' && <small role="status">正在保存回答</small>}
        </div>
        {waiting && <div className="qr-answer-stream">{state?.status === 'saving' ? renderAnswer(state.answer) : pendingContent}</div>}
        {chosen && <div className="qr-answer-rich">{renderAnswer(chosen)}</div>}
      </div>}
      {chosen && !eligible && <p className="qr-answer-notice" role="status">原选段已修改，无法定位。</p>}
      {error && <p className="qr-answer-notice" role="alert">{error}</p>}
    </AnswerPanel>}
  </div>;
}
