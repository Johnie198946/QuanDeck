import { useMemo, useSyncExternalStore } from 'react';
import { elapsedClock, onVisibleMinute, visibleClock } from './visibleClock';

const off = () => () => {};

/** A duration changes on the second/minute relative to its original start. */
export function useVisibleClock(period: 1000 | 60000, active = true, origin = 0) {
  const enabled = active && Number.isFinite(origin);
  const subscribe = useMemo(() => {
    if (!enabled) return off;
    if (period === 1000) return elapsedClock(origin);
    return origin ? visibleClock(period, origin) : onVisibleMinute;
  }, [enabled, period, origin]);
  const tick = () => enabled ? Math.floor((Date.now() - origin) / period) : 0;
  const value = useSyncExternalStore(subscribe, tick, tick);
  return enabled ? origin + value * period : 0;
}
