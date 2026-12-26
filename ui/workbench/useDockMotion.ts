import { useEffect, useRef } from 'react';
import { useReducedEffects } from '../../src/components/ui/useReducedEffects';
import { dockProximity, dockTransform, stepDock, type DockSpring } from './dockMotion';

type Tile = DockSpring & {
  node: HTMLElement;
  x: number;
  y: number;
  height: number;
  end: boolean;
};

/** Navigation (aria-current) belongs to the router. Hover never changes it. */
export function useDockMotion() {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedEffects();
  useEffect(() => {
    const rail = ref.current;
    if (!rail || reduced) return;
    const desktop = matchMedia('(min-width:601px) and (min-height:529px) and (any-hover:hover)');
    let tiles: Tile[] = [];
    let frame = 0, last = 0, headroom = 0, room = 0;
    function clear() {
      cancelAnimationFrame(frame);
      for (const { node } of tiles) {
        for (const prop of ['scale','reverse','push','space','pull']) node.style.removeProperty('--dock-' + prop);
      }
      tiles = [];
      frame = last = 0;
    }
    function draw(now: number) {
      const elapsed = last ? Math.min(.04, (now - last) / 1000) : 1/60;
      last = now;
      frame = 0;
      let moving = false, growth = 0;
      for (const tile of tiles) {
        if (stepDock(tile, elapsed)) moving = true;
        const { scale, inverse, shift, space } = dockTransform(tile.lift * (tile.node.matches('nav button,.qd-rail-report,.qr-rail-new') ? .24 : 1), tile.height);
        const style = tile.node.style;
        style.setProperty('--dock-scale', String(scale));
        style.setProperty('--dock-reverse', String(inverse));
        style.setProperty('--dock-push', shift + 'px');
        style.setProperty('--dock-space', space + 'px');
        if (!tile.end) growth += space;
      }
      // Share the extra height above and below, without clipping the first item.
      tiles[0]?.node.style.setProperty('--dock-pull', -Math.min(headroom, growth) + 'px');
      if (moving) frame = requestAnimationFrame(draw);
      else {
        last = 0;
        if (!tiles.some(tile => tile.target)) clear();
      }
    }
    function animate() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function move(event: PointerEvent) {
      if (!rail || !desktop.matches || event.pointerType === 'touch' || event.buttons) return;
      // The native drawer and account popover are DOM children of the
      // dock. Their pointer events must not magnify buttons behind them.
      if (event.target instanceof Element && event.target.closest('.qr-desk-drawer,.qd-account-menu')) return leave();
      if (!tiles.length) {
        const bounds = rail.getBoundingClientRect();
        tiles = Array.from(rail.querySelectorAll<HTMLElement>('[data-dock]')).flatMap(node => {
          const rect = node.getBoundingClientRect();
          if (!rect.height) return [];
          return [{ node, x: rect.left + rect.width/2, y: rect.top + rect.height/2,
            height: rect.height, end: node.dataset.dock === 'end', target: 0, lift: 0, velocity: 0 }];
        });
        if (!tiles.length) return;
        headroom = Math.max(0, tiles[0].y - tiles[0].height/2 - bounds.top - 2);
        const bottom = tiles.filter(t => !t.end).at(-1) ?? tiles[0];
        const footer = rail.querySelector('.qd-rail-footer')?.getBoundingClientRect().top ?? bounds.bottom;
        room = Math.min(1, Math.max(0, (Math.min(footer, ...tiles.filter(t => t.end).map(t => t.y - t.height/2))
          - bottom.y - bottom.height/2 - 9) / 38));
      }
      for (const t of tiles) t.target = room * dockProximity(event.clientX - t.x, event.clientY - t.y);
      animate();
    }
    function leave() {
      if (!tiles.length) return;
      for (const t of tiles) t.target = 0;
      animate();
    }
    const events = new AbortController();
    const options = { signal: events.signal, passive: true };
    rail.addEventListener('pointermove', move, options);
    rail.addEventListener('pointerleave', leave, options);
    rail.addEventListener('pointercancel', leave, options);
    window.addEventListener('blur', leave, options);
    window.addEventListener('resize', clear, options);
    desktop.addEventListener('change', clear, options);
    // Routes can mount a return action or a transient monitoring destination.
    const changes = new MutationObserver(records => {
      if (records.some(r => [...r.addedNodes, ...r.removedNodes].some(n =>
        n instanceof Element && (n.matches('[data-dock]') || n.querySelector('[data-dock]'))))) clear();
    });
    changes.observe(rail, { subtree: true, childList: true });
    return () => { changes.disconnect(); events.abort(); clear(); };
  }, [reduced]);
  return ref;
}
