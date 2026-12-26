import { useEffect } from 'react';
import { desktopHost } from './desktop';
import type { ActivityModule } from '../data/activityReview';

export function useActivityUsage(module: ActivityModule) {
  useEffect(() => {
    const record = desktopHost()?.recordActivityUsage;
    if (!record) return;
    let lastInput = performance.now();
    let lastSample = lastInput;
    let active = document.hasFocus() && document.visibilityState === 'visible';
    let timer: number | undefined;
    const sample = (now = performance.now()) => {
      const seconds = active ? Math.floor((Math.min(now, lastInput + 60_000) - lastSample) / 1000) : 0;
      lastSample = now;
      if (seconds > 0 && seconds <= 20) void record(module, seconds).catch(() => {});
    };
    function schedule() {
      if (!active || timer !== undefined || lastSample >= lastInput + 60_000) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        sample();
        schedule();
      }, 15_000);
    }
    function visibility() {
      const next = document.hasFocus() && document.visibilityState === 'visible';
      if (active === next) return;
      window.clearTimeout(timer);
      timer = undefined;
      const now = performance.now();
      sample(now);
      active = next;
      if (active) { lastInput = now; schedule(); }
    }
    function input(event: Event) {
      if (!active || !event.isTrusted) return;
      const now = performance.now();
      if (now - lastInput >= 60_000) sample(now);
      lastInput = now;
      schedule();
    }
    function click(event: MouseEvent) {
      if (!event.isTrusted || !active || !(event.target instanceof Element)) return;
      input(event);
      const control = event.target.closest<HTMLElement>('[data-activity-control],button,[role=button],summary,a[href],input[type=checkbox]');
      if (!control) return;
      const id = control.dataset.activityControl || 'action.other';
      void record?.(module, 0, id).catch(() => {});
    }
    schedule();
    const reconnect = () => { void desktopHost()?.resumeActivityReview?.().catch(() => {}); };
    window.addEventListener('online', reconnect);
    window.addEventListener('focus', visibility);
    window.addEventListener('blur', visibility);
    document.addEventListener('visibilitychange', visibility);
    for (const name of ['pointermove', 'keydown', 'wheel']) document.addEventListener(name, input, { passive: true });
    document.addEventListener('click', click, true);
    return () => {
      sample();
      window.clearTimeout(timer);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('focus', visibility);
      window.removeEventListener('blur', visibility);
      document.removeEventListener('visibilitychange', visibility);
      for (const name of ['pointermove', 'keydown', 'wheel']) document.removeEventListener(name, input);
      document.removeEventListener('click', click, true);
    };
  }, [module]);
}
