import { deferredDialog } from '../layout/PageRenderBoundary';
import './card-button.css';

export const SentenceMaker = deferredDialog('一句话成卡', () => import('./SentenceMaker').then(m => m.SentenceMaker));

export function CardGlyph() {
  return (
    <svg
      className="qsentence-glyph"
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="m16 17-.4 2a2.2 2.2 0 0 1-2.6 1.8l-9-1.7a2.3 2.3 0 0 1-1.7-2.7l1.1-6.2A2.4 2.4 0 0 1 6 8.4" />
      <g>
        <rect x="6.8" y="4.2" width="14.9" height="12.2" rx="2.7" />
        <path d="M10.4 8.5h7.4m-7.4 3.6h4" />
      </g>
    </svg>
  );
}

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
