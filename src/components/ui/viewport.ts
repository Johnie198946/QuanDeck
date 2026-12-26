/** One observer per prefetch distance, released with the last mounted target. */
export function viewportObserver(rootMargin: string) {
  const listeners = new Map<Element, (visible: boolean) => void>();
  let observer: IntersectionObserver | undefined;
  return (target: Element, notify: (visible: boolean) => void) => {
    if (typeof IntersectionObserver === 'undefined') {
      notify(true);
      return;
    }
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
    }, { rootMargin });
    listeners.set(target, notify);
    observer.observe(target);
    return () => {
      observer?.unobserve(target);
      listeners.delete(target);
      if (!listeners.size) {
        observer?.disconnect();
        observer = undefined;
      }
    };
  };
}
