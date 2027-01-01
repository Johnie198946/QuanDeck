import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import type { RuntimeRequest } from '../../src/integration/desktop';
import { redactRuntimeText } from '../../src/data/runtimePresentation';
import { MarkdownMessage } from '../../src/components/runtime/RichMessage';
import './runtime-choice.css';

type Replies = Record<string, { selected: string[]; text: string }>;
type Question = NonNullable<RuntimeRequest['questions']>[number] & {multiSelect?: boolean};
interface Props {
  request: RuntimeRequest;
  runId: string;
  source: string;
  busy: boolean;
  autoOpen: boolean;
  answers: Replies;
  setAnswers: Dispatch<SetStateAction<Replies>>;
  submit: () => Promise<boolean | undefined>;
}
const textOf = (q: Question) => q.question || q.title || q.header || '你的回答';
const dialogSelector = 'dialog[open], [role="dialog"][aria-modal="true"]';

// Two task surfaces can present the same pending request. Show it automatically once,
// and only on a visible surface. The user can reopen it explicitly after going back.
const presented = new Set<string>();
function acknowledge(key: string) {
  presented.add(key);
  if (presented.size > 200) presented.delete(presented.values().next().value!);
}

export function RuntimeChoice({ request, runId, source, autoOpen, busy, answers, setAnswers, submit }: Props) {
  const questions: Question[] = request.questions ?? [];
  const identity = JSON.stringify([runId, request.targetSessionId, request.token || request.id]);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [custom, setCustom] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const lock = useRef(false);
  const title = questions.length === 1 ? questions[0].header || questions[0].title || source+' 需要你的回答' : source+' 需要你的回答';
  const disabled = busy || sending;
  const complete = questions.length > 0 && questions.every(q => {
    const response = answers[q.id];
    if (!response) return false;
    if (custom[q.id]) return !!response.text.trim();
    return response.selected.length > 0 || !!response.text.trim();
  });
  function open() {
    const el = dialog.current;
    if (el && !el.open) {
      acknowledge(identity);
      el.showModal();
    }
  }
  useEffect(() => {
    const d = dialog.current;
    return () => { if (d?.open) d.close(); };
  }, [identity, sent]);
  useEffect(() => {
    // An unanswered tool permission must not be covered by another request.
    // Explicitly opening a question remains possible.
    const opener = trigger.current;
    if (!autoOpen || !opener || !questions.length || sent || presented.has(identity)) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      if (presented.has(identity)) return stop();
      if (document.hidden || !opener.isConnected || !opener.getClientRects().length) return;
      const other = Array.from(document.querySelectorAll(dialogSelector)).some(modal => modal.getClientRects().length && !modal.contains(opener));
      if (!other) { open(); stop(); }
    };
    const queue = () => {
      if (presented.has(identity)) return stop();
      if (!frame) frame = requestAnimationFrame(check);
    };
    const visibility = new ResizeObserver(queue);
    visibility.observe(opener);
    // Includes native dialogs and the product's custom overlay when it unmounts.
    const layers = new MutationObserver(records => {
      if (records.some(r=>r.type==='attributes' || r.removedNodes.length)) queue();
    });
    layers.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-modal','open']});
    document.addEventListener('visibilitychange',queue);
    function stop() {
      cancelAnimationFrame(frame); visibility.disconnect(); layers.disconnect();
      document.removeEventListener('visibilitychange',queue);
    }
    queue();
    return stop;
  }, [autoOpen, identity, questions.length, sent]);
  async function send() {
    if (!complete || disabled || lock.current) return;
    lock.current = true; setSending(true); setError('');
    try {
      if (await submit()) { dialog.current?.close(); setSent(true); }
      else setError('回答未送达，可重新发送。');
    } catch (e) { setError(e instanceof Error ? e.message : '回答未送达，可重新发送。'); }
    finally { lock.current = false; setSending(false); }
  }
  return <section className="qr-runtime-choice-card" aria-label="Agent 提问">
    <strong>{questions.length===1 ? textOf(questions[0]) : title}</strong>
    {sent ? <span role="status">已发送回答</span> : <button ref={trigger} type="button" aria-haspopup="dialog" aria-controls={id} onClick={open}>回答问题</button>}
    {createPortal(<dialog ref={dialog} id={id} className="qr-runtime-choice" aria-labelledby={id+'-title'}
      onCancel={e=>{if (sending) e.preventDefault();}} onClose={()=>{if(trigger.current?.isConnected)trigger.current.focus({preventScroll:true});}}>
      <form onSubmit={e=>{e.preventDefault();void send();}}>
        <div className="qr-choice-content">
          <h2 id={id+'-title'}>{title}</h2>
          {!!request.prompt.trim() && request.prompt.trim()!==title && !questions.some(q=>textOf(q)===request.prompt.trim()) &&
            <div className="qr-choice-prompt"><MarkdownMessage text={request.prompt} runId={runId}/></div>}
          {request.details && <details><summary>查看详情</summary><pre>{redactRuntimeText(request.details)}</pre></details>}
          {questions.map((q,index)=>{
            const group=id+'-q'+index, label=textOf(q), multi=!!q.multiSelect;
            const response=answers[q.id] ?? {selected:[],text:''};
            const options=q.options ?? [];
            const other=!!custom[q.id] || !!response.text;
            const explicitOther=options.find(o=>/^(其他|其它|other)$/i.test(o.label.trim()));
            function choose(value: string, checked: boolean) {
              setError('');
              if (!multi) setCustom(old=>({...old,[q.id]:false}));
              setAnswers(old => {
                const prev=old[q.id] ?? {selected:[],text:''};
                return {...old,[q.id]:{selected:multi ? checked ? [...prev.selected,value] : prev.selected.filter(s=>s!==value) : [value],text:multi?prev.text:''}};
              });
            }
            return <fieldset key={q.id} disabled={disabled}>
              <legend>{label===title ? <span className="qr-choice-sr">{label}</span> : label}</legend>
              {options.map(o=><label className="qr-choice-option" key={o.label}>
                <input type={multi?'checkbox':'radio'} name={group} checked={response.selected.includes(o.label) || (!multi && o === explicitOther && !!response.text)} onChange={e=>choose(o.label,e.target.checked)}/>
                <span>{o.label}{o.description && <small>{o.description}</small>}</span>
              </label>)}
              {!!options.length && !explicitOther && <label className="qr-choice-option">
                <input type={multi?'checkbox':'radio'} name={group} checked={other} onChange={e=>{
                  const on=e.target.checked;
                  setCustom(old=>({...old,[q.id]:on}));
                  if (!multi || !on) setAnswers(old=>({...old,[q.id]:{selected:multi?old[q.id]?.selected??[]:[],text:''}}));
                  if(on) document.getElementById(group+'-text')?.focus();
                }}/><span>其他</span>
              </label>}
              <textarea id={group+'-text'} aria-label={label+'：补充回答'} rows={3} value={response.text}
                placeholder={options.length?'填写其他回答':'填写你的回答'}
                onChange={e=>{
                  const text=e.target.value;
                  setError('');
                  setCustom(old=>({...old,[q.id]:!!text}));
                  setAnswers(old=>({...old,[q.id]:{text,selected:multi?old[q.id]?.selected??[]:[]}}));
                }}/>
            </fieldset>;
          })}
          {error && <p className="qr-choice-error" role="alert">{error}</p>}
        </div>
        <footer><button type="button" disabled={sending} onClick={()=>dialog.current?.close()}>返回</button>
          <button type="submit" disabled={!complete || disabled}>{sending?'正在发送…':'发送回答'}</button></footer>
      </form>
    </dialog>,document.body)}
  </section>;
}
