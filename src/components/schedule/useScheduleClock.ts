import { useMemo, useSyncExternalStore } from 'react';
import { dateInZone } from '../../data/timeline';
import type { Snapshot } from '../../data/types';
import { onVisibleMinute, visibleClock } from '../ui/visibleClock';

/** Check for calendar changes without rendering every project on each tick.
 * Include the device day and every relevant project day, even across DST. */
export function useScheduleClock(scope?: string | Snapshot[], deadlines?: number[]) {
  const zones = useMemo(() => typeof scope === 'string' ? [scope] :
    [...new Set(scope?.filter(s=>!s.project.deletedAt).map(s => s.project.timeZone ?? 'Asia/Shanghai'))], [scope]);
  const { subscribe, next } = useMemo(() => {
    const sorted = deadlines?.filter(Number.isFinite).sort((a,b) => a-b) ?? [];
    const next = (time: number) => {
      let lo = 0, hi = sorted.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sorted[mid] <= time) lo = mid + 1;
        else hi = mid;
      }
      return sorted[lo] ?? Infinity;
    };
    // Snoozes can end between wall-clock minutes. Ordinary appointments
    // use the shared minute timer.
    const subscribe = sorted.some(at => at % 60_000) ? visibleClock(60_000, 0, next) : onVisibleMinute;
    return { subscribe, next };
  }, [deadlines]);
  const key = () => {
    const now = Date.now();
    const local = new Date(now);
    return [local.toDateString(), local.getTimezoneOffset(), ...zones.map(zone => dateInZone(now, zone)), next(now)].join('|');
  };
  const stamp = useSyncExternalStore(subscribe, key, key);
  return useMemo(() => Date.now(), [stamp, deadlines]);
}
