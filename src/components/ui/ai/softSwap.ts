import type {Transition} from 'motion/react';

// Spring overshoot is useful for movement, but a negative blur is invalid CSS.
export function softSwap(duration: number, bounce: number, delay = 0): Transition {
  const fade: Transition = {type: 'tween', ease: 'easeOut', duration: Math.min(duration, 0.23), delay};
  return {
    default: {type: 'spring', duration, bounce, delay},
    filter: fade,
    opacity: fade,
  };
}
