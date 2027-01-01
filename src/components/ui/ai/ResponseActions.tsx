// Adapted from Rare UI (https://rareui.com) for QuanDeck.
// Copyright (c) 2026 Swami Malode. See RARE-UI-LICENSE.txt.
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Icon } from '../Icon';
import { useReducedEffects } from '../useReducedEffects';
import {softSwap} from './softSwap';

// The label and icon change in place. Do not move other actions under the
// pointer or replay the entrance animation when viewing a saved conversation.
export function CopyAction({ value, label = '复制回复' }: { value: () => string; label?: string }) {
  const reduced = useReducedEffects();
  const [result, setResult] = useState<{ok: boolean}>();
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(undefined), 1600);
    return () => window.clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value());
      setResult({ok: true});
    } catch { setResult({ok: false}); }
  }
  const status = result ? result.ok ? '已复制' : '复制失败，请选中文字复制' : '';
  return <button type="button" title={status || label} aria-label={status || label} onClick={copy}>
    <span className="qd-ai-swap" aria-hidden="true">
      <AnimatePresence initial={false}>
        <motion.span key={result?.ok ? 'check' : 'copy'}
          initial={{scale:.5, opacity:0, filter:'blur(3px)'}}
          animate={{scale:1, opacity:1, filter:'blur(0px)'}}
          exit={{scale:.5, opacity:0, filter:'blur(3px)'}}
          transition={reduced ? {duration:0} : softSwap(0.35, 0.2)}>
          <Icon name={result?.ok ? 'check' : 'copy'} size={14}/>
        </motion.span>
      </AnimatePresence>
    </span>
    <span className="qd-ai-copy-result" role="status" data-error={result?.ok === false || undefined}>{status}</span>
  </button>;
}

export function RetryAction({ disabled, onRetry }: { disabled: boolean; onRetry: () => void }) {
  const [spins, setSpins] = useState(0);
  const reduced = useReducedEffects();
  return <button type="button" title="重新生成" aria-label="重新生成" disabled={disabled}
    onClick={() => { setSpins(n => n + 1); onRetry(); }}>
    <motion.span className="qd-ai-swap" initial={false} animate={{rotate: -360 * spins}}
      transition={reduced ? {duration:0} : {type:'spring', duration:.7, bounce:.2}}>
      <Icon name="refresh" size={14}/>
    </motion.span>
  </button>;
}
