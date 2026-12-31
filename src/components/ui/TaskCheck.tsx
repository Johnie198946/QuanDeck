import { useState, type ComponentPropsWithRef } from 'react';
import { effectsReduced } from './useReducedEffects';
import './task-check.css';

const ringDash = '1 ' + (2 * Math.PI * 11 / 13 - 1);

// A photo is already a toggle button. It can use the same mark without
// nesting a second control. A restored selection never plays the pop.
export function TaskCheckMark({checked}: {checked: boolean}) {
  const [mark, setMark] = useState({checked, pop: false});
  if (mark.checked !== checked) setMark({checked, pop: checked && !effectsReduced()});
  return <svg viewBox="0 0 24 24" className="qh-check-icon" aria-hidden="true" data-filled={checked}
    data-pop={mark.pop || undefined}
    onAnimationEnd={event => {
      if (event.animationName === 'qh-check-pop') setMark({checked, pop: false});
    }}>
    <circle className="qh-check-ring" cx="12" cy="12" r="11" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeDasharray={ringDash}/>
    <circle className="qh-check-fill" cx="12" cy="12" r="12"/>
    <path className="qh-check-tick" d="M7.4 12.4 10.6 15.5 16.6 8.9" pathLength="1"
      fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

type CheckProps = ComponentPropsWithRef<'button'> & {checked: boolean};

export function TaskCheckButton({checked, ...props}: CheckProps) {
  return <button {...props} type="button" role="checkbox" aria-checked={checked}
    className="qh-task-check" data-qd-press="off">
    <TaskCheckMark checked={checked}/>
  </button>;
}
