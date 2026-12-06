import type {ReactNode} from 'react';
import './answer-review.css';

export function AnswerStream({generating, status, children}: {generating:boolean; status?: ReactNode; children?:ReactNode}) {
  return <div className="qr-answer-thread">
    <div className="qr-answer-activity">
      <span className="qr-answer-indicator" data-generating={generating || undefined} aria-hidden="true">
        <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0c1.1 5 3 6.9 8 8-5 1.1-6.9 3-8 8-1.1-5-3-6.9-8-8 5-1.1 6.9-3 8-8Z"/></svg>
      </span>
      {status && <small role="status">{status}</small>}
    </div>
    {children}
  </div>;
}
