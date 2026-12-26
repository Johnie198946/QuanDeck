import { useEffect, useRef } from 'react';
import { useReducedEffects } from '../../src/components/ui/useReducedEffects';
import { dockEnter, dockExit, dockLayout, type DockItem } from './dockMotion';

const items = '[data-dock],.qr-rail-line,.qd-rail-activity';
type Tile = DockItem & { node: HTMLElement; transform?: string };

/** Navigation (aria-current) belongs to the router. Hover never changes it. */
export function useDockMotion() {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedEffects();
  useEffect(() => {
    const rail = ref.current;
    if (!rail || reduced) return;
    const desktop = matchMedia('(min-width:601px) and (min-height:529px) and (any-hover:hover)');
    let tiles: Tile[] = [];
    let frame = 0, headroom = 0, room = 0;
    let x = 0, y = 0, active = false;

    function measure(root: HTMLElement) {
      const bounds = root.getBoundingClientRect();
      // Use layout coordinates even on a quick re-entry during the exit spring.
      // Reading the animated rect would feed the previous hover back into itself.
      tiles = Array.from(root.querySelectorAll<HTMLElement>(items)).flatMap(node => {
        const height = node.offsetHeight;
        if (!height) return [];
        const top = bounds.top + root.clientTop + node.offsetTop - root.scrollTop;
        const left = bounds.left + root.clientLeft + node.offsetLeft - root.scrollLeft;
        const magnify = node.hasAttribute('data-dock');
        return [{node, x:left + node.offsetWidth / 2, y:top + height / 2, height, magnify,
          end:node.dataset.dock === 'end' || node.classList.contains('qd-rail-activity')}];
      }).sort((a, b) => a.y - b.y);
      if (!tiles.length) return;
      headroom = Math.max(0, tiles[0].y - tiles[0].height / 2 - bounds.top - 2);
      const bottom = tiles.filter(t => !t.end).at(-1) ?? tiles[0];
      const footer = root.querySelector('.qd-rail-footer')?.getBoundingClientRect().top ?? bounds.bottom;
      const limit = Math.min(footer, ...tiles.filter(t => t.end).map(t => t.y - t.height / 2));
      room = Math.min(1, Math.max(0, (limit - bottom.y - bottom.height / 2 - 9) / 38));
    }

    function draw() {
      frame = 0;
      if (!rail || document.hidden || !document.hasFocus()) return;
      if (!tiles.length) measure(rail);
      if (!tiles.length || !room) return;
      const poses = dockLayout(tiles, x, y, room, headroom);
      if (!poses.some(p => p.shift)) {
        if (active) leave();
        return;
      }
      if (!active) rail.style.setProperty('--dock-transition', dockEnter);
      active = true;
      poses.forEach(({shift, offset, scale, inverse}, i) => {
        const tile = tiles[i];
        const transform = shift || offset ? `translate(${shift}px,${offset}px) scale(${scale})` : '';
        if ((tile.transform ?? '') === transform) return;
        tile.transform = transform;
        tile.node.style.transform = transform;
        if (tile.magnify) tile.node.style.setProperty('--dock-reverse', shift ? String(inverse) : '');
      });
    }
    function move(event: PointerEvent) {
      if (!desktop.matches || event.pointerType === 'touch' || event.buttons || document.hidden || !document.hasFocus()) return;
      // The drawer and account popover are DOM children of the dock.
      if (event.target instanceof Element && event.target.closest('.qr-desk-drawer,.qd-account-menu')) return leave();
      if (tiles.length && x === event.clientX && y === event.clientY) return;
      x = event.clientX; y = event.clientY;
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function reset(animate: boolean) {
      cancelAnimationFrame(frame);
      frame = 0;
      if (active || !animate) rail?.style.setProperty('--dock-transition', animate ? dockExit : '');
      active = false;
      for (const {node, transform, magnify} of tiles) {
        if (!transform) continue;
        node.style.transform = '';
        if (magnify) node.style.removeProperty('--dock-reverse');
      }
      tiles = [];
    }
    function leave() { reset(!document.hidden && document.hasFocus()); }
    function clear() { reset(false); }

    const events = new AbortController();
    const options = { signal: events.signal, passive: true };
    rail.addEventListener('pointermove', move, options);
    rail.addEventListener('pointerleave', leave, options);
    rail.addEventListener('pointercancel', clear, options);
    rail.addEventListener('scroll', clear, options);
    window.addEventListener('blur', clear, options);
    window.addEventListener('resize', clear, options);
    document.addEventListener('visibilitychange', clear, options);
    desktop.addEventListener('change', clear, options);
    // Routes can mount a return action or a transient monitoring destination.
    const changes = new MutationObserver(records => {
      if (tiles.length && records.some(r => [...r.addedNodes, ...r.removedNodes].some(n =>
        n instanceof Element && (n.matches(items) || n.querySelector(items))))) clear();
    });
    changes.observe(rail, { subtree: true, childList: true });
    return () => { changes.disconnect(); events.abort(); clear(); };
  }, [reduced]);
  return ref;
}
