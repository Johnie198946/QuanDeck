/** One observer per prefetch distance, released with the last mounted target. */
export function viewportObserver(rootMargin: string, settleScrollMs = 0) {
  const listeners = new Map<Element, (visible: boolean) => void>();
  const pending = new Map<Element, boolean>();
  let observer: IntersectionObserver | undefined;
  let timer: number | undefined;

  function flush() {
    window.removeEventListener('scroll', schedule, true);
    timer = undefined;
    for (const [target, near] of pending) listeners.get(target)?.(near);
    pending.clear();
  }
  function schedule() {
    window.clearTimeout(timer);
    timer = window.setTimeout(flush, settleScrollMs);
  }
  return (target: Element, notify: (visible: boolean) => void) => {
    if (typeof IntersectionObserver === 'undefined') {
      notify(true);
      return;
    }
    observer ??= new IntersectionObserver(entries => {
      if (!settleScrollMs) {
        for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
        return;
      }
      // Keep only the final state of each row crossed during a scroll. Adding
      // and removing controls at every boundary forces a document style pass.
      for (const entry of entries) {
        if (listeners.has(entry.target)) pending.set(entry.target, entry.isIntersecting);
      }
      if (!pending.size) return;
      if (timer === undefined) window.addEventListener('scroll', schedule, {capture:true, passive:true});
      schedule();
    }, { rootMargin });
    listeners.set(target, notify);
    observer.observe(target);
    return () => {
      observer?.unobserve(target);
      listeners.delete(target);
      pending.delete(target);
      if (!listeners.size) {
        observer?.disconnect();
        observer = undefined;
        if (timer !== undefined) {
          window.clearTimeout(timer);
          flush();
        }
      }
    };
  };
}
