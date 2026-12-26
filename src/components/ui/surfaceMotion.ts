import { useLayoutEffect, useRef } from 'react';
import { useReducedEffects } from './useReducedEffects';

type Movement = 'page' | 'panel' | 'week' | 'step';

/** Never translate the page shell. Fixed menus, drag targets and map coordinates
 * must use the final geometry even during the very first frame of a navigation. */
export function revealSurface(node: HTMLElement, movement: Movement, direction = 0) {
  if (node.ownerDocument.hidden || !node.animate || !node.getClientRects().length) return;
  const shift = Math.sign(direction) * (movement === 'week' ? 13 : 8);
  const frames: Keyframe[] = [{opacity: movement === 'page' ? .38 : .46}, {opacity: 1}];
  if (movement === 'week') {
    // Move only the printed date. The buttons stay under the pointer.
    frames[0]['--qd-date-pan'] = shift + 'px';
    frames[1]['--qd-date-pan'] = '0px';
  } else if (movement !== 'page' && shift && !node.matches('.qr-context-story, .qds-scroll[data-view=map], .qh-panel-scroll')) {
    const vertical = node.classList.contains('qd-settings-panel');
    frames[0].translate = vertical ? '0 ' + shift + 'px' : shift + 'px 0';
    frames[1].translate = '0 0';
  }
  const animation = node.animate(frames, {
    duration: movement === 'page' ? 185 : 215,
    easing: 'cubic-bezier(.18,.8,.27,1)',
  });
  animation.id = 'qd-change-' + movement;
  return animation;
}

/** Change only with navigation, never on a data refresh, focus change or first
 * mount. The view stays mounted with its original selection and scroll state. */
export function useSurfaceChange<T extends HTMLElement>(value: string | number, movement: Movement, handledByTransition?: () => boolean) {
  const ref = useRef<T>(null);
  const previous = useRef(value);
  const reduced = useReducedEffects();
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = value;
    if (reduced || from === value || !ref.current || handledByTransition?.()) return;
    const animation = revealSurface(ref.current, movement, value > from ? 1 : -1);
    return () => animation?.cancel();
  }, [movement, reduced, handledByTransition, value]);
  return ref;
}
