import {ChatAgentScope,useChatRecipient} from '../../src/components/chat/ChatAgent';
import {answerAnnotationScope,HtmlAnnotationScope} from '../../src/components/runtime/HtmlAnnotationContext';
import { readableBlocks } from '../../src/data/noteBlocks';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { locateSelection, type NoteExpansion, type NoteSelection } from '../../src/data/knowledgeNotes';
import { DialogCloseButton, ModalDialog } from '../../src/components/ui/ModalDialog';
import { Icon } from '../../src/components/ui/Icon';
import { previewAnswerSelection } from '../../src/data/answerAnchor';
import { ReadingDetailContext, ReadingDialogLayer, useReadingDetail } from './ReadingDetailContext';

function AnswerPanel({ navigation, label, title, quote, composer, tools, children, onClose, turnId }: {
  navigation?:ReactNode; label: string; title: string; quote: ReactNode; composer?: ReactNode; tools?: ReactNode;
  children?: ReactNode; turnId?: string; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    const field = label === '就这段提问' ? 'textarea[aria-label="补充问题"]' : label === '追问这个回答' ? 'textarea[aria-label="追问"]' : 'h2';
    dialog?.querySelector<HTMLElement>(field)?.focus({ preventScroll: true });
  }, [label]);
  useLayoutEffect(() => {
    if (!turnId) return;
    const scroll = ref.current?.querySelector('.qr-answer-panel-scroll');
    const lastTurn = scroll?.querySelectorAll('.qr-chat-turn');
    if (lastTurn?.length && lastTurn.length > 1) lastTurn[lastTurn.length-1].scrollIntoView({block:'start'});
  }, [turnId]);
  return <ModalDialog dialogRef={ref} className="qr-answer-panel" aria-label={label} onDismiss={onClose}>
    <header className="qr-answer-panel-head">
      <DialogCloseButton label="关闭回答面板" onClick={onClose}/>
      <h2 tabIndex={-1}>{title}</h2>
      {tools}
    </header>
    {navigation}
    <section className="qr-answer-panel-scroll">
      {quote && <blockquote>{quote}</blockquote>}
      {children}
    </section>
    {composer}
  </ModalDialog>;
}

export function ReviewAnswers({ navigation,parallelComposer,noteId,renderQuote, onInsert, pendingAnswerId, items, body, renderAnswer, renderFollowUp, openRequest, openAnswer, composer, composerTitle, composerQuote, sourceSelection, onDismissComposer, requestStatus }: {
  navigation?:ReactNode; parallelComposer?:ReactNode; noteId:string; renderQuote:(quote:string)=>ReactNode;
  onInsert:(id:string)=>Promise<void>; pendingAnswerId?:string; items: NoteExpansion[]; body: string; renderAnswer: (item: NoteExpansion) => ReactNode;
  renderFollowUp: (item:NoteExpansion)=>ReactNode; openRequest?:{answerId:string; question:string; quote:string; parentAnswerId?:string}; requestStatus?:ReactNode; openAnswer?:{id:string};
  composer?: ReactNode; composerTitle: string; composerQuote: string; sourceSelection?: NoteSelection; onDismissComposer: () => void;
}) {
  const reading = useReadingDetail();
  const [historyId,setHistoryId]=useState<string>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef(false);
  const region=useRef<HTMLDivElement>(null);
  const composing=!!composer;
  const request = composing ? undefined : openRequest;
  const chosen = composing ? undefined : items.find(item => item.id === (request?.answerId ?? historyId));
  const waiting = request && !chosen;
  const parent = request?.parentAnswerId && items.find(item => item.id === request.parentAnswerId);
  const turns: NoteExpansion[] = [];
  const byId = new Map(items.map(item => [item.id, item]));
  const visited = new Set<string>();
  let turn = chosen ?? (request?.parentAnswerId ? byId.get(request.parentAnswerId) : undefined);
  while (turn && !visited.has(turn.id)) {
    visited.add(turn.id);
    turns.unshift(turn);
    turn = turn.parentAnswerId ? byId.get(turn.parentAnswerId) : undefined;
  }
  const related = sourceSelection ? items.filter(item => {
    const anchor = previewAnswerSelection(body, item);
    const at = anchor && locateSelection(body, anchor);
    return at !== undefined && at < sourceSelection.offset + sourceSelection.quote.length &&
      at + item.selection.quote.length > sourceSelection.offset;
  }) : [];
  const chatTarget = chosen || parent;
  const target=chatTarget||undefined;
  const recipient=useChatRecipient(JSON.stringify([noteId,target?.id]),target?.agentConnectionId,undefined,!!target?.discussionProjectId);
  const followInWork = !!reading && !!chosen && !chosen.sourceIdeaId && !recipient.reset && recipient.connection===target?.agentConnectionId;
  const eligible = chosen && previewAnswerSelection(body, chosen) !== undefined;
  const placed = !!chosen?.insertedIntoBodyAt;
  useLayoutEffect(()=>{if(openAnswer){setError('');setHistoryId(openAnswer.id);}},[openAnswer]);
  useLayoutEffect(()=>{if(composing){setError('');setHistoryId(undefined);}},[composing]);
  useLayoutEffect(()=>{if(openRequest){setError('');setHistoryId(undefined);}},[openRequest]);
  async function insertAnswer(item: NoteExpansion) {
    if (pending.current || item.id===pendingAnswerId) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await onInsert(item.id);
      closeDrawer();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '未能保存，请重试。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function closeDrawer() {
    const writer = region.current?.closest('.qd-note-edit')?.querySelector<HTMLElement>('.qd-writer-content');
    onDismissComposer();
    setHistoryId(undefined);
    setError('');
    requestAnimationFrame(() => {
      if(document.activeElement===document.body&&!document.querySelector('dialog[open]'))
        writer?.focus({preventScroll:true});
    });
  }
  function openWorkAnswer(id:string) {
    closeDrawer();
    reading?.open({kind:'work',id:'answer:'+id});
    requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.qn-work [data-work-current] textarea[aria-label="追问"]')?.focus());
  }
  if (!composing && !chosen && !request) return null;
  const excerpt=readableBlocks(turns[0]?.selection.quote ?? request?.quote ?? '');
  const question=turns[0]?.question ?? request?.question;
  return <ChatAgentScope value={target?recipient:undefined}><div ref={region} className="qr-answers">
    <ReadingDialogLayer><AnswerPanel navigation={!composing && navigation} label={composing ? composerTitle : '选段回答'}
      title={composing ? composerTitle : chosen?.sourceIdeaId ? '想法回答' : '选段问答'} turnId={chosen?.id ?? request?.answerId}
      quote={composing ? composerQuote : excerpt.trim() !== question?.trim() && renderQuote(excerpt)}
      composer={composer ?? parallelComposer ?? (!followInWork && chatTarget && renderFollowUp(chatTarget))} onClose={closeDrawer}
      tools={chosen && <button type="button" className="qr-answer-add" disabled={placed || busy || chosen.id===pendingAnswerId} onClick={() => void insertAnswer(chosen)}>
        <Icon name={placed ? 'check' : 'plus'} size={15}/>{placed ? '已加入正文' : '加入正文'}
      </button>}>
      {composing && related.length > 0 && <ul className="qr-passage-answers" aria-label="这段原文的问答">
        {related.map(item => <li key={item.id}><button type="button" onClick={() => {
          onDismissComposer(); setError(''); setHistoryId(item.id);
        }}>{item.question}<Icon name="chevron-right" size={13}/></button></li>)}
      </ul>}
      {/* The native dialog makes the map beneath it inert until dismissed. */}
      <ReadingDetailContext.Provider value={reading && {...reading,open:(view,trigger)=>{
        closeDrawer();
        reading.open(view,trigger);
      }}}>
        {turns.map(item => <section className="qr-chat-turn" data-arrived={item.id===request?.answerId || undefined} key={item.id}>
          <h3>{item.question}</h3>
          <HtmlAnnotationScope scope={reading && !item.sourceIdeaId ? answerAnnotationScope(noteId,item.id) : undefined}
            onAdd={()=>openWorkAnswer(item.id)}><div className="qr-answer-rich">{renderAnswer(item)}</div></HtmlAnnotationScope>
        </section>)}
      </ReadingDetailContext.Provider>
      {waiting && <section className="qr-chat-turn"><h3>{request.question}</h3>{requestStatus}</section>}
      {chosen && !eligible && !placed && <p className="qr-answer-notice" role="status">原选段位置已变化，加入正文会将回答追加到笔记末尾。</p>}
      {followInWork && <button type="button" className="qd-link qn-continue-in-comment" onClick={()=>openWorkAnswer(chosen.id)}>继续追问</button>}
      {error && <p className="qr-answer-notice" role="alert">{error}</p>}
    </AnswerPanel></ReadingDialogLayer>
  </div></ChatAgentScope>;
}
