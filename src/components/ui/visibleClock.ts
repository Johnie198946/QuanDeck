// Wall clocks are for display only. Jobs, reminders and persistence keep their
// own deadlines in the main process even when every window is hidden.
export function visibleClock(period: number, origin = 0, nextDeadline?: (now: number) => number) {
  const listeners = new Set<() => void>();
  let timer: number | undefined;
  function sync() {
    window.clearTimeout(timer);
    if (!listeners.size || document.hidden) return;
    const now = Date.now();
    const phase = ((now - origin) % period + period) % period;
    const edge = nextDeadline?.(now) ?? Infinity;
    // A visible window behind another task needn't repaint an elapsed label
    // every second. A focus event immediately reads the actual wall time.
    const delay = period === 1000 && !document.hasFocus() ? 5000 - phase : period - phase;
    timer = window.setTimeout(sync, edge > now ? Math.min(delay, edge - now) : delay);
    listeners.forEach(notify => notify());
  }
  return (notify: () => void) => {
    listeners.add(notify);
    if (listeners.size === 1) {
      document.addEventListener('visibilitychange', sync);
      window.addEventListener('focus', sync);
      if (period === 1000) window.addEventListener('blur', sync);
      sync();
    }
    return () => {
      listeners.delete(notify);
      if (listeners.size) return;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', sync);
      if (period === 1000) window.removeEventListener('blur', sync);
    };
  };
}

export const onVisibleMinute = visibleClock(60_000);
const elapsed = new Map<number, {subscribe:ReturnType<typeof visibleClock>; count:number}>();

/** Multiple panes can show the same operation. Timers with the same boundary
 * can be shared, including when their original starts are seconds apart. */
export function elapsedClock(origin: number) {
  const phase = origin % 1000;
  return (notify: () => void) => {
    let entry = elapsed.get(phase);
    if (!entry) {
      entry = {subscribe:visibleClock(1000, phase), count:0};
      elapsed.set(phase, entry);
    }
    entry.count++;
    const off = entry.subscribe(notify);
    return () => {
      off();
      if (--entry.count === 0) elapsed.delete(phase);
    };
  };
}
