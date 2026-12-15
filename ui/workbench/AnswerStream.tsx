import type {ReactNode} from 'react';
import { LoadingDots } from '../../src/components/ui/LoadingDots';
import { Icon } from '../../src/components/ui/Icon';
import './answer-review.css';

function AnswerMark({done}: {done?: boolean}) {
  return <span className="qr-answer-indicator" aria-hidden="true">
    {done ? <Icon name="check" size={14}/> :
      <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0c1.1 5 3 6.9 8 8-5 1.1-6.9 3-8 8-1.1-5-3-6.9-8-8 5-1.1 6.9-3 8-8Z"/></svg>}
  </span>;
}

export function AnswerStream({generating, status, children}: {generating:boolean; status?: ReactNode; children?:ReactNode}) {
  return <div className="qr-answer-thread">
    <div className="qr-answer-activity">
      {generating ? <LoadingDots/> : <AnswerMark/>}
      {status && <small role="status">{status}</small>}
    </div>
    {children}
  </div>;
}

const responseLabels = {
  waiting: '等待回答',
  thinking: '思考中',
  streaming: '正在回答',
  reconnecting: '正在重新连接',
  saving: '正在保存回答…',
  done: '回答完成',
};

export type NoteResponsePhase = keyof typeof responseLabels;

export function NoteResponse({phase, identity, elapsed, context, hint, children}: {
  phase: NoteResponsePhase;
  identity?:ReactNode;
  elapsed?: ReactNode;
  context?: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
}) {
  return <div className="qr-note-response" data-phase={phase}>
    <div className="qr-note-response-status">
      {identity}
      {phase === 'done' ? <AnswerMark done/> : <LoadingDots/>}
      <span className="qd-note-question-status" role="status">{responseLabels[phase]}</span>
      {elapsed && <span className="qr-note-response-time">{elapsed}</span>}
    </div>
    {hint && <p className="qr-note-response-hint">{hint}</p>}
    {phase === 'thinking' && context && <details className="qr-note-response-input">
      <summary>查看本轮输入<Icon name="chevron-right" size={12}/></summary>
      <div>{context}</div>
    </details>}
    {children && <div className="qr-note-response-body">{children}</div>}
  </div>;
}
