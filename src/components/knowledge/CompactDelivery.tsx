import { useState, type ReactNode } from 'react';
import { parseDiscussionResponse } from '../../data/discussionPresentation';
import { receiptNarrative } from '../../data/receiptNarrative';
import { resultExcerpt, type PresentedResult } from '../../data/resultPresentation';
import { resultReplyTarget } from '../../data/resultReply';
import type { Snapshot } from '../../data/types';
import { lastResultReply } from '../results/ResultReply';
import { Icon } from '../ui/Icon';
import './compact-delivery.css';

function briefText(body: string, title: string): string {
  const parsed = parseDiscussionResponse(body);
  const narrative = receiptNarrative(parsed.conclusion?.summary || parsed.content).body;
  let fence = '';
  for (const raw of narrative.split(/\r?\n/)) {
    const line = raw.trim().replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim();
    const marker = /^(?:`{3,}|~{3,})/.exec(line)?.[0];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence)) fence = '';
      continue;
    }
    if (fence || !line || /^(?:#{1,6}\s|[|<]|(?:[-*_]\s*){3,}$)/.test(line)) continue;
    const excerpt = resultExcerpt(line, line.length);
    const sentence = excerpt.match(/^.+?[。！？](?:[”」])?/u)?.[0] || excerpt;
    if (sentence && sentence !== title) return resultExcerpt(sentence, 180);
  }
  return '';
}

interface CompactProps {
  project: Snapshot;
  entry: PresentedResult;
  taskId: string;
  body: string;
  hasEvidence: boolean;
  actions: ReactNode;
  showReply: boolean;
  fullReview?: ReactNode;
  children: ReactNode;
}

export function CompactDelivery({ project, entry, taskId, body, hasEvidence, actions, fullReview, showReply, children }: CompactProps) {
  const [seen, setSeen] = useState(false);
  const { record } = entry;
  const brief = briefText(body, record.title);
  const priorNote = lastResultReply(project, entry);
  const reason = showReply && resultReplyTarget(project, taskId, entry).reason;
  const assetCounts = [
    record.attachments?.length && record.attachments.length + ' 个文件',
    record.links?.length && record.links.length + ' 个链接',
  ].filter(Boolean).join(' · ');
  const hasDetails = !!(assetCounts || hasEvidence || reason ||
    (body && body.trim() !== brief && body.trim() !== record.title));

  return <div className="qi-delivery-brief">
    {brief && <p className="qi-delivery-summary">{brief}</p>}
    {priorNote && <details className="qi-previous-long"><summary>上次要求</summary><p>{priorNote}</p></details>}
    <div className="qi-brief-actions">{actions}</div>
    {fullReview ?? (hasDetails && <details className="qi-full-delivery" onToggle={event => { if (event.currentTarget.open) setSeen(true); }}>
      <summary><Icon name="chevron-right" size={14}/><span>查看完整成果</span>{assetCounts && <small>{assetCounts}</small>}</summary>
      {seen && <div className="qi-full-document">
        {children}
        {reason && <p className="qd-result-reply-note">{reason}</p>}
      </div>}
    </details>)}
  </div>;
}
