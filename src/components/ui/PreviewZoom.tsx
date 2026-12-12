import { useState } from 'react';
import './preview-zoom.css';

const steps = [50, 75, 100, 125, 150, 175, 200, 250, 300, 400, 600, 800];

export function usePreviewZoom(kind: '图片' | '网页') {
  const [percent, setPercent] = useState(100);
  const index = steps.indexOf(percent);
  const reset = kind === '图片' ? '适应窗口' : '恢复原始比例';
  const controls = <div className="qd-preview-zoom" role="group" aria-label={kind + '缩放'}>
    <button type="button" aria-label={'缩小' + kind} disabled={!index} onClick={() => setPercent(steps[index-1])}>−</button>
    <button type="button" title={reset} aria-label={reset} onClick={() => setPercent(100)}>
      <span aria-live="polite">{percent}%</span>
    </button>
    <button type="button" aria-label={'放大' + kind} disabled={index === steps.length-1} onClick={() => setPercent(steps[index+1])}>+</button>
  </div>;
  return { controls, scale: percent / 100 };
}
