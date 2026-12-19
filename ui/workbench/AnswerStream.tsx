import type {ReactNode} from 'react';
import { InlineAiStatus } from '../../src/components/ui/ai/InlineAiStatus';
import { Icon } from '../../src/components/ui/Icon';
import './answer-review.css';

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
      <InlineAiStatus className="qd-note-question-status" label={responseLabels[phase]}
        state={phase==='streaming'||phase==='saving'?'writing':phase==='done'?'done':'thinking'}/>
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
