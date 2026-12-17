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
    const sample = () => {
      const now = performance.now();
      const seconds = active ? Math.floor((Math.min(now, lastInput + 60_000) - lastSample) / 1000) : 0;
      lastSample = now;
      if (seconds > 0 && seconds <= 20) void record(module, seconds).catch(() => {});
    };
    function visibility() {
      sample();
      active = document.hasFocus() && document.visibilityState === 'visible';
      if (active) lastInput = performance.now();
    }
    function input(event: Event) {
      if (!event.isTrusted) return;
      if (performance.now() - lastInput > 60_000) sample();
      lastInput = performance.now();
    }
    function click(event: MouseEvent) {
      if (!event.isTrusted || !active || !(event.target instanceof Element)) return;
      input(event);
      const control = event.target.closest<HTMLElement>('[data-activity-control],button,[role=button],summary,a[href],input[type=checkbox]');
      if (!control) return;
      const id = control.dataset.activityControl || 'action.other';
      void record?.(module, 0, id).catch(() => {});
    }
    const timer = window.setInterval(sample, 15_000);
    const reconnect = () => { void desktopHost()?.resumeActivityReview?.().catch(() => {}); };
    window.addEventListener('online', reconnect);
    window.addEventListener('focus', visibility);
    window.addEventListener('blur', visibility);
    document.addEventListener('visibilitychange', visibility);
    for (const name of ['pointermove', 'keydown', 'wheel']) document.addEventListener(name, input, { passive: true });
    document.addEventListener('click', click, true);
    return () => {
      sample();
      window.clearInterval(timer);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('focus', visibility);
      window.removeEventListener('blur', visibility);
      document.removeEventListener('visibilitychange', visibility);
      for (const name of ['pointermove', 'keydown', 'wheel']) document.removeEventListener(name, input);
      document.removeEventListener('click', click, true);
    };
  }, [module]);
}
