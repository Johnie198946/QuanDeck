import { useSyncExternalStore } from 'react';

// One observer for the whole app, even with a long history of AI replies.
let media: MediaQueryList | undefined;
let observer: MutationObserver | undefined;
const subscribers = new Set<() => void>();
const notify = () => subscribers.forEach(update => update());
export const effectsReduced = () => typeof document === 'undefined' || document.documentElement.dataset.motion === 'reduced'
  || (media ??= window.matchMedia('(prefers-reduced-motion: reduce)')).matches;

function subscribe(update: () => void) {
  if (!subscribers.size) {
    media ??= window.matchMedia('(prefers-reduced-motion: reduce)');
    media.addEventListener('change', notify);
    observer = new MutationObserver(notify);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  }
  subscribers.add(update);
  return () => {
    subscribers.delete(update);
    if (!subscribers.size) {
      media?.removeEventListener('change', notify);
      observer?.disconnect();
    }
  };
}

export function useReducedEffects() {
  return useSyncExternalStore(subscribe, effectsReduced, () => true);
}
