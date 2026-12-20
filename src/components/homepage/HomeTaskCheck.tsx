import { useLayoutEffect, useRef, useState, type AnimationEvent } from 'react';
import { useReducedEffects } from '../ui/useReducedEffects';
import type { CheckAction } from './HomeCompletion';
import './home-task-check.css';

const ringDash = '1 ' + (2 * Math.PI * 11 / 13 - 1);
const spring = {type: 'spring', stiffness: 320, damping: 30} as const;
type Slot = {key: string; done: boolean};
type Item = Slot & {action?: CheckAction};

// Keep only the previous positions, never a copy of the task data. A changed
// filter, removal, or rapid reversal invalidates the old animation immediately.
export function useCompletionOrder<T extends Item>(rows: T[], scope: string | undefined, matches: (row: T) => boolean) {
  const reduced = useReducedEffects();
  const [previous, place] = useState<{scope?: string; slots: Slot[]}>({scope, slots: []});
  const byKey = new Map(rows.map(row => [row.key, row]));
  const moving = new Map<string, {slot: Slot; index: number}>();
  if (!reduced && scope && previous.scope === scope) {
    previous.slots.forEach((slot, index) => {
      const row = byKey.get(slot.key);
      if (row?.action && row.done !== slot.done) moving.set(row.key, {slot, index});
    });
  }
  const visible = rows.filter(row => matches(row) && !moving.has(row.key));
  for (const [key, {index}] of moving) visible.splice(index, 0, byKey.get(key)!);
  const slots = visible.map(({key, done}) => moving.get(key)?.slot ?? {key, done});
  if (previous.scope !== scope || slots.length !== previous.slots.length ||
      slots.some((s, i) => s.key !== previous.slots[i].key || s.done !== previous.slots[i].done)) {
    place({scope, slots});
  }

  function rowMotion({key, done, action}: T) {
    const changing = moving.has(key);
    return {
      layout: reduced ? false : 'position' as const,
      transition: spring,
      'data-checked': action ? done : undefined,
      'data-check-motion': changing ? (done ? 'complete' : 'reopen') : undefined,
      onAnimationEnd: (event: AnimationEvent) => {
        if (!changing || event.animationName !== (done ? 'qh-check-nudge' : 'qh-check-erase')) return;
        place(current => current.scope !== scope ? current : {
          scope, slots: current.slots.map(slot => slot.key === key ? {key, done} : slot),
        });
      },
    };
  }
  return {visible, rowMotion};
}

export function HomeTaskCheck({action, done, title, kind}: {
  action: CheckAction; done: boolean; title: string; kind: '日程' | '任务';
}) {
  const label = (done ? '重新打开' : '完成') + kind + '「' + title + '」';
  const control = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = control.current!;
    return () => {
      if (button !== document.activeElement) return;
      const row = button.parentElement;
      const adjacent = row?.nextElementSibling ?? row?.previousElementSibling;
      const panel = button.closest('.qh-panel');
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body || !panel?.isConnected) return;
        const next = adjacent?.isConnected && adjacent.querySelector<HTMLButtonElement>('button');
        (next || panel.querySelector<HTMLButtonElement>('.qh-quick-state [aria-pressed=true]'))?.focus({preventScroll:true});
      });
    };
  }, []);
  return <button ref={control} type="button" role="checkbox" className="qh-task-check" data-qd-press="off"
    aria-checked={done} aria-label={label} aria-haspopup={action.dialog ? 'dialog' : undefined}
    aria-disabled={action.busy || undefined} aria-busy={action.busy || undefined}
    title={label} onClick={action.busy ? undefined : action.toggle}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle className="qh-check-ring" cx="12" cy="12" r="11" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeDasharray={ringDash}/>
      <circle className="qh-check-fill" cx="12" cy="12" r="12"/>
      <path className="qh-check-tick" d="M7.4 12.4 10.6 15.5 16.6 8.9" pathLength="1"
        fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  </button>;
}
